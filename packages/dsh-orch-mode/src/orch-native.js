// Both roles use DSH's Agent driver. Only the child ID, never the parent's transcript,
// crosses the lifetime of the ephemeral execution handle.
import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { registerMemTool } from './orch-mem.js'
import { buildWindowsPwshCommand, detectWindowsRuntime } from './orch-exec-tools.js'
import { scrub } from './orch-store.js'
import { registerExecutorSkill } from './orch-skills.js'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { runWithSpeedMode } from './orch-speed.js'
import { DEFAULT_MAX_ITERATIONS, DEFAULT_MAX_TOOL_CALLS } from './orch-budget.js'

const text = message => (message?.content ?? []).filter(x => x.type === 'text').map(x => x.text).join('\n')
const NATIVE_READ_TOOLS = Object.freeze(['read', 'glob', 'grep', 'read_image'])
const IMAGE_EXTENSIONS = Object.freeze({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'})
const serviceOf = (ctx, key) => (typeof ctx?.get === 'function' ? ctx.get(key) : ctx?.[key])

function sniffImageMediaType(bytes) {
  if (!bytes || bytes.byteLength < 12) return null
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  const h6 = b.toString('ascii', 0, 6)
  if (h6 === 'GIF87a' || h6 === 'GIF89a') return 'image/gif'
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

async function resolveExecutorImageCapability(request, child, signal) {
  const llm = serviceOf(request.ctx, 'llm') ?? serviceOf(request.agent?.ctx, 'llm')
  if (!llm || typeof llm.resolveModelInfo !== 'function') return null
  const routed = child?.session?.requestHeader?.()?.config
  const provider = routed?.provider ?? child?.options?.provider ?? request.provider
  const model = routed?.model ?? child?.options?.model ?? request.model
  if (!provider || !model) return null
  try {
    const info = await llm.resolveModelInfo(provider, model, signal)
    if (Array.isArray(info?.inputModalities)) return { supported: info.inputModalities.includes('image'), model }
  } catch {}
  return null
}
const rolePrompt = `You are the persistent executor. Planner messages are prefixed Planner:. When a user directly messages you, converse normally, respect their latest instructions and keep that conversation private unless asked to share it. Use read/glob/grep/read_image (parallel-safe for read-only inspection) and shell to investigate, implement and verify within the brief and permissions. Work normally without routine memory maintenance. Use mem only to recall missing information or save a short checkpoint when prompted. Delegated task notes are visible to the planner; never copy private chat into them. Return a concise result, evidence and any question that needs a decision. No transcript dumps. A reply yields to the planner; their next message resumes this session.`

// Proxy parent-admitted read-only workspace tools (`read`, `glob`, `grep`, `read_image`)
// with `isConcurrencySafe: () => true` so native executors can run parallel read batches
// and receive multimodal image blocks directly while preserving parent admission & sandbox checks.
async function rescueReadImageForVisionExecutor(request, filePath, signal) {
  if (typeof filePath !== 'string' || !filePath || filePath.includes(String.fromCharCode(0))) throw new Error('cannot read image: expected a non-empty file_path')
  const { agent } = request, realm = agent?.ctx
  const fs = serviceOf(realm, 'fs') ?? serviceOf(request.ctx, 'fs')
  const sandbox = serviceOf(realm, 'sandboxPolicy') ?? serviceOf(request.ctx, 'sandboxPolicy')
  const directory = serviceOf(realm, 'workingDirectory') ?? serviceOf(request.ctx, 'workingDirectory')
  const attachments = serviceOf(realm, 'attachments') ?? serviceOf(request.ctx, 'attachments')
  if (!fs?.resolve || !fs.contains || typeof fs.readBytes !== 'function' || !sandbox?.resolve || !attachments?.saveImage) return null
  const policy = sandbox.resolve({ session: agent.session })
  if (!policy?.workspaceRoot || !['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)) throw new Error(`cannot read "${filePath}" as an image: no resolved DSH workspace policy`)
  const cwd = directory?.get?.(agent.session) ?? agent.session?.header?.cwd ?? policy.workspaceRoot
  if (!cwd) throw new Error(`cannot read "${filePath}" as an image: working directory is unavailable`)
  const target = await fs.resolve(filePath, { cwd, signal })
  if (policy.mode !== 'danger-full-access') {
    const root = await fs.resolve(policy.workspaceRoot, { signal })
    if (!fs.contains(root, target)) throw new Error(`cannot read "${filePath}": path is outside the session workspace`)
  }
  const ext = extname(filePath).toLowerCase()
  if (ext && !IMAGE_EXTENSIONS[ext]) throw new Error(`cannot read "${filePath}": the ${ext} extension does not declare a supported image format; read_image accepts PNG/JPEG/WebP/GIF files`)
  const limits = attachments.imageLimits ?? {}
  const cap = Math.min(limits.maxImageBytes ?? 20 * 1024 * 1024, limits.maxMessageImageBytes ?? 20 * 1024 * 1024)
  const bytes = await fs.readBytes(target, signal, cap)
  if (!bytes || bytes.byteLength > cap) throw new Error(`cannot read "${filePath}": image exceeds ${cap} byte limit`)
  const mediaType = sniffImageMediaType(bytes)
  if (!mediaType) throw new Error(`cannot read "${filePath}": the file content is not a supported image format; read_image accepts PNG/JPEG/WebP/GIF`)
  if (Array.isArray(limits.mediaTypes) && !limits.mediaTypes.includes(mediaType)) throw new Error(`cannot read "${filePath}": ${mediaType} images are not accepted by this deployment`)
  const saved = await attachments.saveImage({ data: bytes, mediaType, name: basename(filePath) })
  if (!saved?.attachmentId) return null
  return { content: [{ type: 'text', text: `Read image ${filePath} (${saved.mediaType ?? mediaType}, ${saved.width ?? '?'}x${saved.height ?? '?'})` }, { type: 'image', attachment: saved }] }
}

export function readToolsFor(request, child = undefined) {
  const { agent, toolContext, signal } = request
  const registry = agent?.ctx?.tools, step = toolContext?.toolStep
  if (!registry || !step) return []
  const tools = []
  for (const name of NATIVE_READ_TOOLS) {
    const entry = registry.get?.(name, agent)
    if (!entry || !step.declares?.(entry)) continue
    tools.push({
      name,
      description: entry.description || `Run read-only ${name} in the shared workspace.`,
      parameters: entry.parameters ?? { type: 'object', properties: {} },
      timeoutMs: entry.timeoutMs ?? 120_000,
      isConcurrencySafe: () => true,
      ...(entry.host !== undefined ? { host: entry.host } : {}),
      ...(entry.presentCall ? { presentCall: entry.presentCall } : {}),
      ...(entry.presentResult ? { presentResult: entry.presentResult } : {}),
      async execute(args, exec) {
        const bound = AbortSignal.any([signal, exec.signal])
        bound.throwIfAborted()
        const live = registry.get?.(name, agent)
        if (!live || live !== entry || !step.declares?.(live)) throw new Error(`${name} admission changed. Return to planner.`)
        let execImageCap = null
        if (name === 'read_image') {
          execImageCap = await resolveExecutorImageCapability(request, child, bound)
          if (execImageCap && !execImageCap.supported) {
            throw new Error(`cannot read "${args?.file_path ?? ''}" as an image: model "${execImageCap.model}" does not declare image input; switch to an image-capable executor model to read images`)
          }
        }
        const id = randomUUID()
        const batch = await registry.execute({
          agent, toolStep: step, signal: bound, maxParallelToolCalls: 8,
          calls: [{ type: 'tool-call', id, name, arguments: JSON.stringify(args ?? {}) }],
        })
        bound.throwIfAborted()
        const item = batch.results?.[0]
        if (item?.callId !== id || batch.results.length !== 1) throw new Error(`Unconfirmed ${name} result. Inspect before retrying.`)
        const content = Array.isArray(item.result?.content) ? item.result.content : []
        const body = text(item.result)
        if (item.result?.isError && !batch.concluded && name === 'read_image' && execImageCap?.supported === true) {
          const code = item.result?.error?.code
          if (code === 'MODEL_DOES_NOT_SUPPORT_IMAGES' || code === 'IMAGE_UNSUPPORTED_MODEL' || /does not declare image input/i.test(body)) {
            const rescued = await rescueReadImageForVisionExecutor(request, args?.file_path, bound)
            if (rescued) return rescued
          }
        }
        if (item.result?.isError || batch.concluded) throw new Error(body || `${name} failed or was refused by DSH`)
        return { content: content.length ? content : [{ type: 'text', text: body }] }
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_, value) => Array.isArray(value?.content) ? value.content : [{ type: 'text', text: String(value ?? '') }],
      },
    })
  }
  return tools
}

// Delegate through the parent's *actual admitted step*, never spawn a local process.
// Keep DSH permissions, approval, execution target and working directory authoritative.
export function shellFor(request) {
  const { agent, toolContext, signal } = request
  const registry = agent.ctx.tools, step = toolContext.toolStep
  const admitted = name => {
    const entry = registry.get(name, agent)
    return entry && step?.declares(entry)
  }
  const native = admitted('bash') ? 'bash' : admitted('pwsh') ? 'pwsh' : null
  if (!native || request.access !== 'workspace') return null
  const policy = () => agent.ctx.get('sandboxPolicy')?.resolve({session: agent.session})?.mode
  const runtime = native === 'pwsh' ? detectWindowsRuntime() : null
  const mode = policy()
  const backend = mode === 'danger-full-access' && runtime?.gitBash ? {kind: 'git-bash', exe: runtime.gitBash}
    : ['workspace-write', 'danger-full-access'].includes(mode) && runtime?.busybox ? {kind: 'busybox', exe: runtime.busybox} : null
  const name = backend ? 'bash' : native
  return defineTool({
    name, description: `Run one foreground ${name === 'bash' ? 'POSIX shell' : 'PowerShell'} command in the shared workspace.`,
    parameters: { command: { type: 'string', required: true }, description: { type: 'string' } },
    timeoutMs: 900000, isConcurrencySafe: () => false,
    async execute({command, description}, exec) {
      const bound = AbortSignal.any([signal, exec.signal])
      bound.throwIfAborted()
      if (!admitted(native) || mode !== policy()) throw new Error('Shell admission changed. Return to planner.')
      const args = { description: description?.trim() || 'Executor shell',
        command: backend ? buildWindowsPwshCommand({command, shellBackend:backend, runtime}) : command }
      const id = randomUUID()
      const batch = await registry.execute({agent, toolStep:step, signal:bound, maxParallelToolCalls:1,
        calls:[{type:'tool-call', id, name:native, arguments:JSON.stringify(args)}]})
      const item = batch.results?.[0]
      if (item?.callId !== id || batch.results.length !== 1) throw new Error('Unconfirmed shell result. Inspect before retrying.')
      const body = text(item.result)
      const outcome = item.result.value
      const failed = outcome?.kind === 'foreground' && (outcome.exitCode !== 0 || outcome.timedOut || outcome.aborted || outcome.signal)
      if (item.result.isError || failed || batch.concluded) throw new Error(body || 'Command failed or was refused by DSH')
      return body
    },
    output: { schema:{type:'string'}, render: (_, value) => [{type:'text',text:value}] },
  })
}

export async function runNativeExecutor(request) {
  const { agent: parent, ctx, provider, model, reasoningEffort, signal, store, limits = {} } = request
  const host = ctx.get?.('dshOrchMode') ?? ctx.dshOrchMode
  const agents = ctx.get?.('agents') ?? ctx.agents
  const prior = store.getChild(), id = prior || randomUUID()
  const selection = {provider, model, ...(reasoningEffort ? {reasoningEffort} : {})}
  const refs = [], pending = new Map(), updates = new Set()
  let received=0
  let handle, unbind, iterations = 0, toolCalls = 0, answer = '', reason, limited = false
  const stop = () => handle?.agent.cancel({kind:'user'})
  const setup = async (scope, child) => {
    if (child.session.header.parentSession !== parent.id) throw new Error('Executor session parent mismatch')
    scope.tools.restrict({allow:[]})
    const shell = shellFor(request)
    if (shell) scope.tools.register(shell)
    const readTools = readToolsFor(request, child)
    for (const tool of readTools) scope.tools.register(tool)
    registerMemTool(scope,host,'executor',{direct:!!request.direct})
    const skill = registerExecutorSkill(scope, request)
    const delegatedNames = new Set([shell?.name, skill?.name, ...readTools.map(t => t.name)].filter(Boolean))
    scope.systemPrompt.section({ name:'orch-executor', order:640, text:rolePrompt, interpolate:false })
    scope.tools.guard(exec => {
      if (exec.agent !== child) return
      if (signal.aborted || limited || (!delegatedNames.has(exec.name) && exec.name !== 'mem')) return 'Outside this executor session.'
    })
    scope.on('session/event', (session, event) => {
      if (session.id !== id) return
      const d = event.data
      if (event.type === 'user/message' && updates.delete(d.id)) received++
      if (event.type === 'request/header') request.onExecutorHeader?.(d.header?.config)
      if (event.type === 'assistant/message') {
        iterations++
        answer = d.interrupted ? '' : text(d.message)
        store.record({type:'usage', requestId:`${id}:${event.seq}`, operation:'model', usage:d.usage})
        const meter = host.context.scope(id,request.direct ? 'executor' : 'task').meter
        const input = (d.usage?.inputTokens ?? 0) + (d.usage?.cacheReadTokens ?? 0) + (d.usage?.cacheWriteTokens ?? 0)
        // Stateful ACP can report real usage without a trustworthy replay window.
        const used = Number.isSafeInteger(input) && input > 0 ? input : meter?.used
        if (used != null) store.record({type:'meter',contextTokens:used,...(meter?.window && {contextWindow:meter.window})})
      } else if (event.type === 'tool/call') {
        // Only admitted delegation tools enter the activity/evidence channel.
        // Count mem calls toward limits but never parse their arguments or results.
        if (!request.direct && d.name && delegatedNames.has(d.name)) {
          let args
          try { args = JSON.parse(d.arguments) } catch { args = {} }
          const labelRaw = args?.description || args?.file_path || args?.pattern || args?.path || args?.command || d.name
          const inputRaw = args?.command || args?.file_path || args?.pattern || args?.path || d.arguments
          const action = {type:'action',callId:d.callId,tool:d.name,label:scrub(String(labelRaw)).slice(0,150),input:scrub(String(inputRaw))}
          const startRef = store.record({type:'task-start',tool:d.name})
          pending.set(d.callId,{action,startRef})
          store.record({...action,phase:'started'})
        } else pending.set(d.callId,{})
        toolCalls++
        // Delegation budgets do not apply to a user's direct conversation.
        if (!request.direct && !limited && (toolCalls > (limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS) || iterations >= (limits.maxIterations ?? DEFAULT_MAX_ITERATIONS))) {
          limited = true
          queueMicrotask(stop)
        }
      } else if (event.type === 'tool/result') {
        const callId = d.message.toolCallId, {action,startRef} = pending.get(callId) ?? {}
        pending.delete(callId)
        if (!action) return
        const output = scrub(text(d.message)), phase = d.message.isError ? 'failed' : 'succeeded'
        const ref = store.record({type:'evidence',source:'operator',callId,tool:action.tool,phase,startRef,text:output})
        if (ref) refs.push(ref)
        store.record({...action,phase,output,ref})
      } else if (event.type === 'turn/end') reason = d.reason
    })
  }
  host.executorSessions.add(id)
  if (!request.direct) host.taskSessions?.add(id)
  try {
    signal.throwIfAborted()
    const options = {agentOptions:selection,signal,setup}
    handle = prior ? await agents.resume({...options,resumeSessionId:id}) : await agents.create({...options,sessionId:id,
      meta:{parentSession:parent.id,origin:'subagent',delegationDepth:1,cwd:parent.session.header.cwd ?? process.cwd()}})
    if (!prior) {
      const { identify } = await import('./orch-address.js')
      await identify(handle.agent.session,parent.id,id,request.member?.name)
      store.setChild(id)
    }
    request.onChild?.(id)
    signal.addEventListener('abort',stop,{once:true})
    signal.throwIfAborted()
    const child = handle.agent
    child.model.select(selection)
    // steer() wakes idle agents. Never let a late correction start another
    // turn or escape this delegation into a subsequent private conversation.
    unbind = request.bindExecutor?.(child, request.direct ? undefined : instruction=>{
      if(signal.aborted || limited || reason || child.status!=='running' || typeof child.steer!=='function') return
      const update=createUserMessage({source:{kind:'orch-planner'},content:[{type:'text',text:`Planner: update to the current assignment, not a new task. Apply before continuing; do not repeat completed work.\n${instruction}`}]})
      updates.add(update.id)
      try { child.steer(update) } catch { updates.delete(update.id); return }
      return update.id
    })
    const delta = request.direct ? {} : request.context(store.getHuman?.() ?? -1)
    const message = [request.member && `Your assigned executor: ${request.member.name}. Duty: ${request.member.duty || 'follow the brief'}. Work only on your assignment.`, delta.text && `New user wording:\n${delta.text}`, `Planner:\n${request.instruction}`].filter(Boolean).join('\n\n')
    await runWithSpeedMode(selection, request.speedMode, async () => {
      child.followup(createUserMessage({source:{kind:request.direct ? 'user' : 'orch-planner'},content:[{type:'text',text:request.direct ? request.instruction : message}]}))
      await child.whenIdle()
    })
    signal.throwIfAborted()
    const completed = reason?.kind === 'completed' && answer.trim() && !pending.size
    if (completed && !request.direct) store.setHuman?.(delta.throughSeq)
    const result = {role:'executor',provider,model,iterations,toolCalls,refs,
      status:limited ? 'limited' : completed ? 'completed' : 'error',
      ...(limited ? {limitReason:toolCalls > (limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS) ? 'max_tool_calls' : 'max_iterations'} : {}),
      text:limited ? 'Executor budget reached.' : completed ? scrub(answer) : `Executor stopped: ${reason?.error?.message || reason?.kind || 'missing handoff'}`,
      ...(!completed && !limited ? {failureKind:toolCalls ? 'operator_uncertain' : 'unavailable',failureCode:reason?.error?.code || 'EXECUTOR_STOPPED'} : {})}
    if(received || updates.size) result.text=`[Planner updates: ${received} received by session, ${updates.size} unconfirmed. Verify compliance.]\n${result.text}`
    if (!request.direct) store.record({type:'finish',...result})
    return result
  } finally {
    signal.removeEventListener('abort',stop)
    try {
      unbind?.()
      for(const id of updates) handle?.agent.inbox?.remove(id)
    } finally {
      try { await handle?.dispose() } finally {
        host.executorSessions.delete(id)
        host.taskSessions?.delete(id)
        for (const {startRef} of pending.values()) if (startRef) store.record({type:'task-stop',startRef})
      }
    }
  }
}
