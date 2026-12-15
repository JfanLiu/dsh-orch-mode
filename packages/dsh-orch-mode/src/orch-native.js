// Both roles use DSH's Agent driver. Only the child ID, never the parent's transcript,
// crosses the lifetime of the ephemeral execution handle.
import { randomUUID } from 'node:crypto'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { registerMemTool } from './orch-mem.js'
import { buildWindowsPwshCommand, detectWindowsRuntime } from './orch-exec-tools.js'
import { scrub } from './orch-store.js'
import { registerExecutorSkill } from './orch-skills.js'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { runWithSpeedMode } from './orch-speed.js'

const text = message => (message?.content ?? []).filter(x => x.type === 'text').map(x => x.text).join('\n')
const rolePrompt = `You are the persistent executor. Planner messages are prefixed Planner:. When a user directly messages you, converse normally, respect their latest instructions and keep that conversation private unless asked to share it. Use the shell to investigate, implement and verify within the brief and permissions. Work normally without routine memory maintenance. Use mem only to recall missing information or save a short checkpoint when prompted. Delegated task notes are visible to the planner; never copy private chat into them. Return a concise result, evidence and any question that needs a decision. No transcript dumps. A reply yields to the planner; their next message resumes this session.`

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
  const refs = [], pending = new Map()
  let handle, unbind, iterations = 0, toolCalls = 0, answer = '', reason, limited = false
  const stop = () => handle?.agent.cancel({kind:'user'})
  const setup = async (scope, child) => {
    if (child.session.header.parentSession !== parent.id) throw new Error('Executor session parent mismatch')
    scope.tools.restrict({allow:[]})
    const shell = shellFor(request)
    if (shell) scope.tools.register(shell)
    registerMemTool(scope,host,'executor',{direct:!!request.direct})
    const skill = registerExecutorSkill(scope, request)
    scope.systemPrompt.section({ name:'orch-executor', order:640, text:rolePrompt, interpolate:false })
    scope.tools.guard(exec => {
      if (exec.agent !== child) return
      if (signal.aborted || limited || ![shell?.name, 'mem', skill?.name].includes(exec.name)) return 'Outside this executor session.'
    })
    scope.on('session/event', (session, event) => {
      if (session.id !== id) return
      const d = event.data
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
        if (!request.direct && d.name && (d.name === shell?.name || d.name === skill?.name)) {
          let args
          try { args = JSON.parse(d.arguments) } catch { args = {} }
          const action = {type:'action',callId:d.callId,tool:d.name,label:scrub(String(args?.description || args?.command || d.name)).slice(0,150),input:scrub(String(args?.command || d.arguments))}
          const startRef = store.record({type:'task-start',tool:d.name})
          pending.set(d.callId,{action,startRef})
          store.record({...action,phase:'started'})
        } else pending.set(d.callId,{})
        toolCalls++
        // Delegation budgets do not apply to a user's direct conversation.
        if (!request.direct && !limited && (toolCalls > (limits.maxToolCalls ?? 80) || iterations >= (limits.maxIterations ?? 60))) {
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
    unbind = request.bindExecutor?.(child)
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
      ...(limited ? {limitReason:toolCalls > (limits.maxToolCalls ?? 80) ? 'max_tool_calls' : 'max_iterations'} : {}),
      text:limited ? 'Executor budget reached.' : completed ? scrub(answer) : `Executor stopped: ${reason?.error?.message || reason?.kind || 'missing handoff'}`,
      ...(!completed && !limited ? {failureKind:toolCalls ? 'operator_uncertain' : 'unavailable',failureCode:reason?.error?.code || 'EXECUTOR_STOPPED'} : {})}
    if (!request.direct) store.record({type:'finish',...result})
    return result
  } finally {
    signal.removeEventListener('abort',stop)
    try { unbind?.() } finally {
      try { await handle?.dispose() } finally {
        host.executorSessions.delete(id)
        host.taskSessions?.delete(id)
        for (const {startRef} of pending.values()) if (startRef) store.record({type:'task-stop',startRef})
      }
    }
  }
}
