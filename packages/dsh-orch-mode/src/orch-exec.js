import { classifyFailure } from './orch-failover.js'
/** Inline executor in the planner’s DSH session, with independent model history. */
import { randomUUID } from 'node:crypto'
import { BlockAssembler, createSystemMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { operatorBox, serviceOf } from './orch-exec-tools.js'
import {
  OPERATOR_RESULT_CAP, clipText as clip, compactEvidenceRefs, dedupeReportsAgainstText,
  formatExecutionMeter, formatHandoffAnswer, formatOperatorResult, longContextCliffForModel,
  readable, operatorInput, operatorLabel, operatorEvidenceParts,
} from './orch-exec-evidence.js'
import { admitDelegation, reportedUsage, textBlocks, userText, visibleText } from './orch-exec-replay.js'
import {
  compactPortable, isCodexOrGptRoute, offloadImagesInMessages,
  openPortableReplay, portableCut, portableTransport,
} from './orch-generic-executor.js'
import { diag } from './log.js'
import { toAbortError, throwIfAborted } from './orch-abort.js'

const active = new Set()
const MODES = new Set(['consult', 'step', 'propose', 'autonomous'])

const STANDARD_GUIDANCE = 'The planner is the other half and speaks with the user. You keep your own working memory across turns in this session, so continue the work instead of starting over. The user’s original requirements and corrections, and the latest planner message, have priority; earlier history is evidence, not continuing authority. Consult: think with the planner, answer or investigate without changing anything. Propose: describe a candidate approach; do not apply it. Step: carry out the exact requested operation with at most one tool call; skip preliminary memory lookups and progress reports. Autonomous: proceed within the current limits, returning early when appropriate. You may disagree, name a wrong assumption, or propose a better direction; say so plainly and briefly, with evidence. Use only the tools offered on this request; never seek wider permissions or work around a denial. Prefer small, verifiable actions; use batch_ops when offered to combine multiple reads, searches, or ordered edits in one turn. When a truncated output cites an x:N archive pointer, page only the needed character span via orch_memory instead of re-running commands; use fold_context after noisy exploration to compress stale turns; trailing [meter] lines report live iteration, call, context, cache, pricing-cliff, and time budgets. Use orch_memory only when an earlier detail matters; batch known references. A normal text reply returns control to the planner immediately. Use report_to_planner at a meaningful milestone without ending the delegation; it is not a live dialogue. Return control at the requested deliverable or if a blocker, decision or permission requires it. In the handoff, lead with the outcome, give the material facts and verification results (cite known references where useful), and state what remains unverified or needs a decision. Make it usable without opening the raw tool records. Summarize, do not paste raw tool output. Use the user’s language and do not include private reasoning, secrets or provider replay data.'

const FRONTIER_GUIDANCE = 'You are the executor in a two-model harness; the planner speaks with the user. Your working memory persists across delegations in this session. User requirements, corrections, and the latest planner brief override older history. Modes: consult investigates/advises read-only; propose outlines an approach read-only; step executes at most one tool call; autonomous completes and verifies the brief within limits. How you approach the work and manage context are yours to decide: batch multi-file reads/searches/edits via batch_ops; page truncated x:N outputs by character offset via orch_memory instead of re-running commands; call fold_context after high-noise exploration when stale outputs are no longer needed; use mcp_gateway to discover/call external MCP tools on demand; watch trailing [meter] lines for budget, cache, and 2x long-context pricing thresholds. Never bypass permissions or include secrets/private reasoning. Reply without tool calls to return a concise outcome, verified facts, and any blocker or decision needed, in the user’s language.'

const STANDARD_SYSTEM = createSystemMessage(`You are the executor in a two-model collaboration. Choose the approach, do the work and verify it within the brief; ask the planner when a decision or blocker warrants it. ${STANDARD_GUIDANCE}`)
const FRONTIER_SYSTEM = createSystemMessage(FRONTIER_GUIDANCE)

/**
 * Freehand ("The Bitter Lesson") tier split: frontier flagship models perform best
 * under a minimal ~150-word runtime contract, while smaller/mid-tier models gain
 * +5-7% from explicit step-by-step guardrails.
 */
export function classifyExecutorTier(provider, model) {
  const m = String(model ?? '').trim().toLowerCase()
  if (!m) return 'standard'
  if (/(?:^|[-_./])(?:flash|mini|nano|lite|haiku|sol|sonnet|small|8b|7b|14b|32b)(?:$|[-_./\d])/.test(m)) {
    return 'standard'
  }
  if (
    /(?:^|\/)(?:gpt-5\.[34]|gpt-6|codex)/.test(m)
    || /(?:^|\/)o[134](?:$|[-_])/.test(m)
    || /claude[-_a-z0-9.]*opus/.test(m)
    || /gemini[-_a-z0-9.]*(?:pro|carbon|ultra)/.test(m)
    || /deepseek[-_](?:reasoner|r1|v4(?!.*flash))/.test(m)
  ) {
    return 'frontier'
  }
  return 'standard'
}

export function executorSystemMessage(provider, model) {
  return classifyExecutorTier(provider, model) === 'frontier' ? FRONTIER_SYSTEM : STANDARD_SYSTEM
}

export const FOLD_HEADER = '[Folded executor context — original tool outputs remain accessible via orch_memory]'
export const MIN_FOLD_SAVED_CHARS = 6_000

/**
 * Atomically fold older completed exploration/debugging turns before `currentAssistantIdx`
 * while preserving the active delegation brief and keeping `keepRecentTurns` prior
 * assistant+tool turn groups verbatim (never splitting tool-call/result pairs).
 */
export function applyContextFold(messages, {
  summary,
  keepRecentTurns = 1,
  minSavedChars = MIN_FOLD_SAVED_CHARS,
} = {}, currentAssistantIdx = messages.length) {
  if (!Array.isArray(messages) || currentAssistantIdx <= 0) {
    return { folded: false, reason: 'no earlier turns to fold' }
  }
  const keep = Math.max(0, Math.min(8, Number.isSafeInteger(keepRecentTurns) ? keepRecentTurns : 1))
  const assistantStarts = []
  for (let i = 0; i < currentAssistantIdx; i++) {
    if (messages[i]?.role === 'assistant') assistantStarts.push(i)
  }
  if (assistantStarts.length <= keep) {
    return { folded: false, reason: `only ${assistantStarts.length} completed turn(s) exist (keep_recent_turns=${keep})` }
  }
  const foldEnd = keep === 0 ? currentAssistantIdx : assistantStarts[assistantStarts.length - keep]
  if (foldEnd <= 0 || messages[foldEnd]?.role === 'tool') {
    return { folded: false, reason: 'no clean message boundary available before recent turns' }
  }

  const isCarrierUser = m => m?.role === 'user' && (
    visibleText(m.content).startsWith(FOLD_HEADER)
    || visibleText(m.content).startsWith('Earlier executor history')
  )
  const slice = messages.slice(0, foldEnd)
  const activeBrief = slice.findLast(m => m?.role === 'user' && !isCarrierUser(m))
  const priorFoldTexts = slice
    .filter(isCarrierUser)
    .map(m => visibleText(m.content).replace(FOLD_HEADER, '').trim())
    .filter(Boolean)

  const mergedSummary = priorFoldTexts.length
    ? `${priorFoldTexts.at(-1).slice(0, 3000)}\n\n[Updated fold]\n${summary}`
    : summary
  const carrier = userText(`${FOLD_HEADER}\n${mergedSummary}`)
  const replacement = activeBrief ? [activeBrief, carrier] : [carrier]

  const oldChars = Buffer.byteLength(JSON.stringify(slice))
  const newChars = Buffer.byteLength(JSON.stringify(replacement))
  const savedChars = oldChars - newChars
  if (savedChars < minSavedChars) {
    return {
      folded: false,
      savedChars,
      reason: `reclaimable size (${Math.max(0, savedChars)} bytes) is below the ${minSavedChars}-byte cache-preservation threshold`,
    }
  }

  messages.splice(0, foldEnd, ...replacement)
  return {
    folded: true,
    replacedMessages: foldEnd,
    insertedMessages: replacement.length,
    delta: replacement.length - foldEnd,
    savedChars,
  }
}

const count = (n, fallback, lo, hi) => {
  if (n === undefined) return fallback
  if (!Number.isSafeInteger(n) || n < lo) throw new TypeError(`Expected an integer of at least ${lo}.`)
  return Math.min(n, hi)
}
const human = m => m?.source?.kind === 'user'
const resultMessage = (callId, text, isError = true, extraBlocks = []) => createToolResultMessage({
  callId,
  isError,
  content: [...textBlocks(text), ...(Array.isArray(extraBlocks) ? extraBlocks : [])],
})
const neverStarted = 'Not dispatched: the delegation did not start this operation.'
const uncertain = 'Dispatch was journaled without a confirmed result. It may have taken effect. Inspect the workspace before considering any repeat.'

class Handoff extends Error {
  constructor(status, text, retryable = false, failure = {}) { super(text); this.status = status; this.retryable = retryable; this.failure = failure }
}

const MODEL_RETRY_DELAYS_MS = [3000, 6000, 12000]
const MAX_IDENTICAL_OPERATOR_FAILURES = 3
const MAX_PARALLEL_READ_BATCH = 8
const PARALLEL_SAFE_READ = new Set(['read', 'read_image', 'glob', 'grep', 'orch_memory', 'job_list'])

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}

function operatorCallSignature(call) {
  try {
    const parsed = JSON.parse(call.arguments)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return `${call.name}\n${canonicalJson(parsed)}`
    }
  } catch {}
  return `${call.name}\n${String(call.arguments ?? '').trim()}`
}

function groupToolCallBatches(calls, admittedNames, remainingBudget) {
  const capped = calls.slice(0, Math.max(0, remainingBudget))
  const batches = []
  let i = 0
  while (i < capped.length) {
    const call = capped[i]
    if (PARALLEL_SAFE_READ.has(call.name) && admittedNames.has(call.name)) {
      const batch = []
      while (
        i < capped.length
        && batch.length < MAX_PARALLEL_READ_BATCH
        && PARALLEL_SAFE_READ.has(capped[i].name)
        && admittedNames.has(capped[i].name)
      ) {
        batch.push({ index: i, call: capped[i] })
        i++
      }
      batches.push(batch)
    } else {
      batches.push([{ index: i, call }])
      i++
    }
  }
  return batches
}
const TRANSIENT_CODES = new Set([
  'TRANSPORT', 'NETWORK', 'TIMEOUT', 'ECONNRESET', 'ETIMEDOUT',
  'OVERLOADED', 'RATE_LIMIT', 'SERVICE_UNAVAILABLE', 'SERVER',
  'STREAM_CLOSED', 'EMPTY_RESPONSE',
])
const TRANSIENT_MESSAGE = /\b(?:server_error|overloaded|try again later|service unavailable|bad gateway|gateway timeout|stream (?:was )?interrupted|stream ended|premature close|temporarily unavailable|too many requests|rate.?limit|internal server error)\b/i

function providerCode(error) { return /^[A-Z0-9_:-]{1,64}$/i.test(error?.code ?? '') ? ` (${error.code})` : '' }
function providerDetail(error) {
  const raw = typeof error?.message === 'string' ? error.message.replace(/\s+/g, ' ').trim() : ''
  if (!raw) return ''
  const cleaned = readable(raw, 280).replace(/\.+$/, '')
  return cleaned ? `: ${cleaned}` : ''
}
function transient(error) {
  if (TRANSIENT_CODES.has(error?.code)) return true
  if ((!error?.code || error.code === 'PI_AI_ERROR' || error.code === 'UNKNOWN') && typeof error?.message === 'string') {
    return TRANSIENT_MESSAGE.test(error.message)
  }
  return false
}
function sleepAbortable(ms, signal) {
  if (signal?.aborted) return Promise.reject(toAbortError(signal.reason))
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(toAbortError(signal.reason))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function operatorFailureText(call, body, label) {
  if (call.name === 'read_dsh_session') {
    const first = body.slice(0, 1024).split('\n', 1)[0]
    const invalid = /^(?:Error: )?stored session [^\r\n]+ failed validation: (?:Error: )?session event at seq (\d{1,12}) lacks an identified message\b/.exec(first)
    if (invalid) return `The stored DSH session failed validation: event ${invalid[1]} has no message ID. The normal transcript reader cannot continue.`
  }
  return `${label} was refused or failed. Check the failed operation's reference only if you need the exact error.`
}

export async function runOrchExecution({ ctx, agent, signal: callerSignal, model, mode = 'consult', instruction, limits = {},
  context, history, store, onEvent, toolContext, allowedTools = null, access = 'workspace', onLimit = 'report', steer, reasoningEffort, speedMode = null, provider, routeEpoch = 0 }) {
  const sessionId = agent?.session?.id
  if (!sessionId || agent.id !== sessionId || !ctx || (toolContext && toolContext.agent !== agent)) throw new TypeError('Expected the exact planner Agent, Session and ToolRunContext.')
  if (!MODES.has(mode) || !['read-only', 'workspace'].includes(access) || typeof provider !== 'string' || !provider.trim()) throw new TypeError('Unsupported executor route, mode or access.')
  if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 128_000 || typeof model !== 'string' || !model.trim()) throw new TypeError('A model and bounded, nonempty delegation are required.')
  if (allowedTools != null && (!Array.isArray(allowedTools) || !allowedTools.every(n => typeof n === 'string'))) throw new TypeError('allowedTools must be a list of DSH tool names when given.')
  if (!['readExecution', 'saveExecution', 'record'].every(k => typeof store?.[k] === 'function')) throw new TypeError('A session-bound durable execution store is required.')
  const maxIterations = count(limits.maxIterations, 60, 1, 120)
  const maxToolCalls = Math.min(mode === 'step' ? 1 : 200, count(limits.maxToolCalls, 80, 0, 200))
  let maxTokens = count(limits.maxTokens, undefined, 1, 524_288)
  const duration = count(limits.timeoutMs, 900_000, 1, 900_000)
  access = mode === 'consult' || mode === 'propose' ? 'read-only' : access
  const runId = randomUUID(), meta = { role: 'executor', runId, mode, provider, model }
  let iterations = 0, toolCalls = 0, identicalFailures = 0, lastFailedSignature = null
  const refs = [], reports = []
  const archive = async details => {
    const receipt = await store.record({ ...meta, type: 'evidence', ...details })
    const ref = typeof receipt === 'string' ? receipt : receipt?.ref
    if (typeof ref === 'string' && /^x:[\w.:-]{1,150}$/.test(ref)) { refs.push(ref); return ref }
  }
  const archiveAnswer = archived => archive({ source: 'answer', text: archived })
  const emit = async event => {
    const record = { ...meta, ...event }
    await store.record(record)
    try { await onEvent?.(structuredClone(record)) } catch {}
  }
  const finish = async (status, text, details = {}) => {
    const handoff = await formatHandoffAnswer(text, archiveAnswer)
    // Slim the handoff before it returns to the planner: drop report bodies that
    // just restate the final answer, and collapse long consecutive evidence
    // ref runs into a readable range (key refs stay listed individually).
    const finalReports = dedupeReportsAgainstText(reports, handoff.text)
    const evidence = compactEvidenceRefs(refs, [details?.failureRef, handoff.answerRef])
    const result = {
      ...meta, status, text: handoff.text, iterations, toolCalls,
      ...evidence,
      ...(handoff.answerRef ? { answerRef: handoff.answerRef } : {}),
      ...details, ...(finalReports.length ? { reports: finalReports } : {}),
    }
    await emit({ type: 'finish', status, text: result.text, iterations, toolCalls, refs: result.refs })
    return result
  }
  if (active.has(sessionId)) return finish('yielded', 'Another inline execution is active in this Session; it was not duplicated.')
  const steering = new AbortController(), timeout = AbortSignal.timeout(duration)
  const signal = AbortSignal.any([callerSignal, toolContext?.signal, timeout, steering.signal].filter(Boolean))
  active.add(sessionId)
  const pendingHuman = () => [...(agent.inbox?.nextStep ?? []), ...(agent.inbox?.nextTurn ?? [])].filter(human)
  const before = new Set(pendingHuman())
  const boundary = () => {
    if (pendingHuman().some(message => !before.has(message))) steering.abort()
    throwIfAborted(signal)
  }
  const interrupted = () => signal.reason === steering.signal.reason && steering.signal.aborted
    ? ['yielded', 'New human input is waiting. Return to the planner, read it, and reassess before continuing.']
    : signal.reason === timeout.reason && timeout.aborted ? ['limited', 'Execution reached its time limit; no further operation was started.', { limitReason: 'timeout' }]
    : ['aborted', 'Execution was cancelled. Verify any in-flight changes before resuming.']
  let unsubscribe, operators
  try {
    const owner = agent.ctx ?? ctx
    unsubscribe = owner.on?.('agent/inbox/inserted', ({ agent: recipient, message }) => { if (recipient === agent && human(message)) steering.abort() })
    await emit({ type: 'start', text: `Inline ${mode} delegation (${access}).` })
    boundary()
    const llm = serviceOf(ctx, 'llm')
    if (!llm?.resolveModelInfo || !llm.prepareCall) throw new Handoff('error', 'This DSH installation does not expose the execution route.')
    const transport = await portableTransport(llm, provider, model, signal, reasoningEffort, maxTokens, speedMode)
    maxTokens = transport.maxTokens
    const { stream } = transport
    const { bank, save } = await openPortableReplay(store, sessionId, provider, model)
    boundary()
    await admitDelegation(bank, context, instruction, mode, access, history)
    boundary()
    await save()
    const systemPrompt = executorSystemMessage(provider, model)
    const pricingCliffTokens = longContextCliffForModel(provider, model, transport.context)
    operators = operatorBox({
      agent, toolContext, allowedTools, access, mode, signal,
      remainingBudget: () => 1 + Math.max(0, maxToolCalls - toolCalls),
      executorSupportsImages: transport.supportsImages,
    })
    const request = { provider, model, sessionId: `orchestrator:executor:${sessionId}:${encodeURIComponent(provider)}/${model}:e${routeEpoch}`, signal }
    const useTokenCompaction = isCodexOrGptRoute(provider, model)
    let forceCompact = false, overflowRecoveryUsed = false, imageOffloadRecoveryUsed = false
    const startedAt = Date.now(), checkpointMs = count(limits.checkpointMs, 0, 0, 900_000)
    const wrapUp = async (limitReason = 'iterations') => {
      const limit = { limitReason }
      if (onLimit !== 'report') return await finish('limited', 'Execution reached its limit. Completed operator results are retained; the planner may inspect them or delegate again.', limit)
      const assembler = new BlockAssembler(), requestId = randomUUID()
      let outcome = 'error', terminal
      try {
        boundary()
        for await (const chunk of stream({ ...request, purpose: 'orch-execution', tools: [], ...(maxTokens === undefined ? {} : { maxTokens }),
          messages: [systemPrompt, ...bank.messages, userText('Your operation budget or checkpoint arrived. Give a self-contained handoff: what you completed, which checks actually ran and their results, what remains unverified, and the next useful step or decision. Do not call tools or paste raw output.')] })) {
          assembler.push(chunk)
          if (chunk.type === 'finish') terminal = chunk.reason
        }
        boundary()
        const text = visibleText(assembler.blocks())
        if (terminal?.kind === 'stop' && text.trim()) { outcome = 'completed'; return await finish('limited', text, limit) }
      } catch {} finally {
        await emit({ type: 'usage', operation: 'wrap-up', requestId, outcome: signal.aborted ? 'aborted' : outcome, usage: reportedUsage(assembler.usage) })
      }
      boundary()
      return await finish('limited', 'Execution reached its limit. Completed operator results are retained; the planner may inspect them or delegate again.', limit)
    }
    while (iterations < maxIterations) {
      const update = typeof steer === 'function' ? steer() : undefined
      if (typeof update === 'string' && update.trim()) { bank.messages.push(userText(`Planner update while you work: ${update.trim()}`)); await save() }
      if (checkpointMs > 0 && toolCalls > 0 && Date.now() - startedAt >= checkpointMs) return await wrapUp('checkpoint')
      boundary()
      const tools = toolCalls < maxToolCalls ? operators.schemas() : []
      const forced = forceCompact
      const cut = portableCut(bank.messages, transport, tools, forced, useTokenCompaction ? bank.tokenAnchor : null)
      if (forced && !cut) throw new Handoff('limited', 'The request exceeds the model context and no complete older history can be compacted.')
      forceCompact = false
      if (cut) {
        const compacted = await compactPortable(stream, request, bank.messages.slice(0, cut))
        await emit({ type: 'usage', operation: 'compact', requestId: randomUUID(), outcome: signal.aborted ? 'aborted' : compacted.carrier ? 'completed' : 'error', usage: compacted.usage })
        boundary()
        if (!compacted.carrier && forced) throw new Handoff('limited', 'The context is full and summarizing the older history did not succeed. The original history is intact.')
        if (compacted.carrier) {
          bank.messages.splice(0, cut, compacted.carrier)
          delete bank.tokenAnchor
          await save()
          await emit({ type: 'compacted', text: `Summarized ${cut} earlier execution messages.`, replacedMessages: cut })
          boundary()
        }
      }
      let assembler, terminal, invalid = false, outcome = 'error', failure = null
      iterations++
      for (let attempt = 0; ; attempt++) {
        assembler = new BlockAssembler()
        const requestId = randomUUID()
        terminal = undefined
        invalid = false
        outcome = 'error'
        failure = null
        let thrownError = null
        try {
          for await (const chunk of stream({ ...request, purpose: 'orch-execution', messages: [systemPrompt, ...bank.messages], tools, ...(maxTokens === undefined ? {} : { maxTokens }) })) {
            if (terminal && chunk.type !== 'usage') invalid = true
            assembler.push(chunk)
            if (chunk.type === 'finish') terminal = chunk.reason
            else if (signal.aborted && chunk.type !== 'usage') break
          }
          if (!invalid) {
            if (terminal?.kind === 'stop' || terminal?.kind === 'tool-calls') outcome = 'completed'
            else if (terminal?.kind === 'max-tokens') outcome = 'limited'
            else if (terminal?.kind === 'aborted') outcome = 'aborted'
          }
          failure = terminal?.failure ?? null
        } catch (err) {
          thrownError = err
          failure = err
        } finally {
          await emit({ type: 'usage', operation: 'model', requestId, outcome: signal.aborted ? 'aborted' : outcome, usage: reportedUsage(assembler.usage) })
        }
        boundary()
        if (!invalid && (failure?.code === 'CONTEXT_WINDOW_EXCEEDED' || failure?.code === 'IMAGE_OFFLOAD_REQUIRED')) break
        if (outcome !== 'error') break
        const canRetry = !invalid && (thrownError ? transient(thrownError) : (!terminal || transient(terminal.failure)))
        diag(`orch-exec model request failed (run=${runId} iter=${iterations} attempt=${attempt + 1}/${MODEL_RETRY_DELAYS_MS.length + 1} route=${provider}/${model} code=${failure?.code ?? 'none'} retryable=${canRetry}): ${readable(failure?.message ?? (invalid ? 'invalid post-finish chunk' : 'no terminal chunk'), 280)}`)
        if (canRetry && attempt < MODEL_RETRY_DELAYS_MS.length) {
          if (checkpointMs > 0 && toolCalls > 0 && Date.now() - startedAt >= checkpointMs) return await wrapUp('checkpoint')
          await sleepAbortable(MODEL_RETRY_DELAYS_MS[attempt], signal)
          boundary()
          continue
        }
        if (thrownError && !transient(thrownError)) throw thrownError
        break
      }
      if (!invalid && failure?.code === 'IMAGE_OFFLOAD_REQUIRED') {
        if (!imageOffloadRecoveryUsed) {
          const offloaded = offloadImagesInMessages(bank.messages, 0)
          if (offloaded.changed) {
            imageOffloadRecoveryUsed = true
            await save()
            iterations--
            continue
          }
        }
        throw new Handoff('limited', 'The execution route reached its image budget and could not continue with attached images.')
      }
      if (!invalid && failure?.code === 'CONTEXT_WINDOW_EXCEEDED') {
        if (!overflowRecoveryUsed && !cut) {
          overflowRecoveryUsed = forceCompact = true
          iterations--
          continue
        }
        throw new Handoff('limited', 'The execution model’s context is full. Completed work and readable evidence are retained.')
      }
      if (outcome === 'error') {
        const retryable = !invalid && (!terminal || transient(failure))
        throw new Handoff('error', `The execution model did not complete the model request${providerCode(failure)}${providerDetail(failure)}. No partial operator call was executed.${retryable ? ' The planner may retry with the same execution memory.' : ''}`, retryable, { failureKind: classifyFailure(failure ?? { retryable }).kind, failureCode: failure?.code ?? 'MODEL_ERROR' })
      }
      if (outcome === 'aborted') throw new Handoff('aborted', 'The provider cancelled the execution request; no partial operator call ran.')
      overflowRecoveryUsed = false
      imageOffloadRecoveryUsed = false
      const stepUsage = reportedUsage(assembler.usage)
      const stepTokens = stepUsage
        ? stepUsage.inputTokens + (stepUsage.cacheReadTokens ?? 0) + (stepUsage.cacheWriteTokens ?? 0) + stepUsage.outputTokens
        : 0
      const reply = assembler.message({ provider, model, ...(assembler.replayState === undefined ? {} : { replayState: assembler.replayState }) })
      const thoughts = reply.content.filter(b => b.type === 'reasoning').map(b => b.text).join('\n').trim()
      if (thoughts) await emit({ type: 'thought', text: readable(thoughts, 600) })
      const calls = reply.content.filter(b => b.type === 'tool-call'), text = visibleText(reply.content)
      if ((calls.length > 0) !== (terminal.kind === 'tool-calls') || calls.some(c => !c.id || typeof c.arguments !== 'string' || typeof c.name !== 'string') ||
        new Set(calls.map(c => c.id)).size !== calls.length || calls.some(c => bank.messages.some(m => m.role === 'tool' && m.toolCallId === c.id))) {
        throw new Handoff('error', 'The model returned an invalid or repeated operator call; it was not executed.')
      }
      if (!calls.length && !text.trim()) {
        boundary()
        return await finish('limited', outcome === 'limited'
          ? 'The model reached its output limit without a readable answer.'
          : 'The model returned no readable answer.')
      }
      bank.messages.push(reply)
      if (useTokenCompaction && stepTokens > 0) {
        bank.tokenAnchor = { messageCount: bank.messages.length, tokens: stepTokens }
      }
      let firstResult = bank.messages.length
      for (const call of calls) bank.messages.push(resultMessage(call.id, neverStarted))
      await save()
      if (!calls.length) {
        boundary()
        if (outcome === 'limited') return await finish('limited', text)
        return await finish(mode === 'propose' ? 'proposed' : 'completed', text)
      }
      if (text.trim()) {
        const msg = await formatHandoffAnswer(text, archiveAnswer)
        await emit({ type: 'message', text: msg.text, ...(msg.answerRef ? { ref: msg.answerRef } : {}) })
      }
      const deferred = []
      const admittedNames = new Set(tools.map(t => t.name))
      const batches = groupToolCallBatches(calls, admittedNames, maxToolCalls - toolCalls)
      let lastSettledMsgIndex = -1
      let lastSettledIsError = false
      let pendingFold = null
      for (const batch of batches) {
        boundary()
        if (toolCalls >= maxToolCalls) break
        if (!admittedNames.has(batch[0].call.name)) {
          throw new Handoff('limited', 'The model requested an operator outside this delegation. It was not dispatched.')
        }
        const entries = batch.map(({ index, call }) => ({
          index, call, callId: randomUUID(), label: operatorLabel(call),
        }))
        for (const entry of entries) {
          await emit({
            type: 'action', phase: 'started', callId: entry.callId, tool: entry.call.name,
            label: entry.label, input: operatorInput(entry.call), text: `Requested ${entry.label}.`,
          })
          bank.messages[firstResult + entry.index] = resultMessage(entry.call.id, uncertain)
        }
        boundary()
        await save()
        boundary()
        toolCalls += entries.length
        const settled = entries.length === 1
          ? [await operators.execute({ ...entries[0].call, id: entries[0].callId }).then(
              value => ({ status: 'fulfilled', value }),
              reason => ({ status: 'rejected', reason }),
            )]
          : await Promise.allSettled(entries.map(entry => operators.execute({ ...entry.call, id: entry.callId })))
        let earlyExit = null
        let unconfirmedLabel = null
        for (let k = 0; k < entries.length; k++) {
          const entry = entries[k]
          const slot = settled[k]
          if (slot.status === 'rejected') {
            if (!unconfirmedLabel) unconfirmedLabel = entry.label
            continue
          }
          const answer = slot.value
          if (Number.isSafeInteger(answer.executedCalls) && answer.executedCalls > 1) {
            toolCalls = Math.min(maxToolCalls, toolCalls + answer.executedCalls - 1)
          }
          const report = answer.report
          const body = visibleText(answer.content) || '[No text result.]'
          const readableBody = report ? [report.summary, report.question].filter(Boolean).join('\n\n') : body
          const phase = answer.isError ? 'failed' : 'succeeded'
          const evidence = operatorEvidenceParts(entry.call, readableBody)
          const ref = await archive({ source: 'operator', callId: entry.callId, tool: entry.call.name, phase, text: evidence.text })
          const rawImages = Array.isArray(answer.content)
            ? answer.content.filter(b => b?.type === 'image' && b.attachment)
            : []
          const imageBlocks = transport.supportsImages === false ? [] : rawImages
          const bodyWithImageNote = (rawImages.length > 0 && transport.supportsImages === false)
            ? `${body}\n[image block omitted: active executor route does not declare image input]`
            : body
          const formattedBody = formatOperatorResult(bodyWithImageNote, evidence.redacted ? undefined : ref, {
            cap: OPERATOR_RESULT_CAP,
            evidenceHeaderLength: evidence.headerLength,
          })
          const msgIdx = firstResult + entry.index
          bank.messages[msgIdx] = resultMessage(entry.call.id, formattedBody, answer.isError, imageBlocks)
          lastSettledMsgIndex = msgIdx
          lastSettledIsError = Boolean(answer.isError)
          if (answer.foldRequest) {
            pendingFold = { ...answer.foldRequest, entryIndex: entry.index, callId: entry.call.id }
          }
          for (const m of answer.additionalContexts ?? []) if (m.role === 'user' && Array.isArray(m.content)) deferred.push(createUserMessage({
            content: textBlocks(clip(visibleText(m.content), 16_000)), source: { kind: 'tool', callId: entry.call.id },
          }))
          if (report) {
            reports.push({ summary: readable(report.summary, 1000), ...(report.question ? { question: readable(report.question, 300) } : {}), ...(ref ? { ref } : {}) })
            if (reports.length > 4) reports.shift()
          }
          await emit({ type: 'action', phase, callId: entry.callId, tool: entry.call.name, label: entry.label, output: readable(readableBody, 1500), ...(ref ? { ref } : {}), text: `${entry.label}: ${phase}.` })
          if (answer.isError) {
            const sig = operatorCallSignature(entry.call)
            if (sig === lastFailedSignature) identicalFailures += 1
            else { lastFailedSignature = sig; identicalFailures = 1 }
          } else {
            identicalFailures = 0
            lastFailedSignature = null
          }
          if (!earlyExit) {
            if (answer.stop) {
              earlyExit = answer.isError
                ? ['limited', operatorFailureText(entry.call, body, entry.label), ref ? { failureRef: ref } : {}]
                : ['completed', `${entry.label} concluded the operation.`, {}]
            } else if (identicalFailures >= MAX_IDENTICAL_OPERATOR_FAILURES) {
              earlyExit = [
                'limited',
                `${entry.label} failed ${identicalFailures} times in a row with identical arguments. Check the failed operation's reference only if you need the exact error.`,
                ref ? { failureRef: ref } : {},
              ]
            }
          }
        }
        await save()
        if (unconfirmedLabel) {
          throw new Handoff('error', `DSH did not confirm the outcome of ${unconfirmedLabel}; inspect it before retrying.`, false, { failureKind: 'operator_uncertain', failureCode: 'OPERATOR_UNCERTAIN' })
        }
        boundary()
        if (earlyExit) {
          bank.messages.push(...deferred)
          if (deferred.length) await save()
          return await finish(earlyExit[0], earlyExit[1], earlyExit[2])
        }
      }
      let mutatedEnd = false
      if (pendingFold) {
        const foldOutcome = applyContextFold(bank.messages, pendingFold, firstResult - 1)
        if (foldOutcome.folded) {
          firstResult += foldOutcome.delta
          if (lastSettledMsgIndex >= 0) lastSettledMsgIndex += foldOutcome.delta
          delete bank.tokenAnchor
          const foldIdx = firstResult + pendingFold.entryIndex
          const kb = (foldOutcome.savedChars / 1024).toFixed(1)
          bank.messages[foldIdx] = resultMessage(
            pendingFold.callId,
            `Folded ${foldOutcome.replacedMessages} earlier messages (reclaimed ~${kb} KB); active brief preserved and full raw outputs remain in orch_memory.`,
            false,
          )
          await emit({ type: 'compacted', text: `Model folded ${foldOutcome.replacedMessages} earlier messages (~${kb} KB).`, replacedMessages: foldOutcome.replacedMessages })
        } else {
          const foldIdx = firstResult + pendingFold.entryIndex
          bank.messages[foldIdx] = resultMessage(
            pendingFold.callId,
            `Context fold skipped (${foldOutcome.reason}); message prefix kept intact to preserve prompt cache.`,
            false,
          )
        }
        mutatedEnd = true
      }
      if (mode !== 'step' && lastSettledMsgIndex >= 0 && iterations < maxIterations && toolCalls < maxToolCalls) {
        const meter = formatExecutionMeter({
          iteration: iterations,
          maxIterations,
          toolCalls,
          maxToolCalls,
          contextTokens: stepTokens,
          contextWindow: transport.context,
          cacheReadTokens: stepUsage?.cacheReadTokens ?? 0,
          uncachedInputTokens: stepUsage?.inputTokens ?? 0,
          cacheWriteTokens: stepUsage?.cacheWriteTokens ?? 0,
          pricingCliffTokens,
          elapsedMs: Date.now() - startedAt,
          timeoutMs: duration,
          activeJobs: operators.activeJobCount(),
        })
        const targetMsg = bank.messages[lastSettledMsgIndex]
        const prev = visibleText(targetMsg.content)
        const keptImages = targetMsg.content.filter(b => b?.type === 'image')
        bank.messages[lastSettledMsgIndex] = resultMessage(
          targetMsg.toolCallId,
          `${prev}\n\n${meter}`,
          lastSettledIsError,
          keptImages,
        )
        mutatedEnd = true
      }
      if (deferred.length) {
        bank.messages.push(...deferred)
        mutatedEnd = true
      }
      if (mutatedEnd) await save()
    }
    return await wrapUp()
  } catch (error) {
    if (signal.aborted) return await finish(...interrupted())
    if (error instanceof Handoff) return { ...await finish(error.status, error.message, error.failure), ...(error.retryable ? { retryable: true } : {}) }
    if (error?.code === 'ORCH_REPLAY_IDENTITY_CHANGED') return await finish('error', error.message)
    diag(`orch-exec unexpected error (run=${runId} iter=${iterations} route=${provider}/${model} code=${error?.code ?? 'none'}): ${readable(error?.message ?? String(error), 280)}`)
    const retryable = transient(error)
    return { ...await finish('error', `Could not safely continue execution${providerCode(error)}${providerDetail(error)}.${retryable ? ' The planner may retry with the same execution memory.' : ' Inspect the route or the last recorded operation before trying again.'}`, { failureKind: classifyFailure(error).kind, failureCode: error?.code ?? 'EXECUTION_ERROR' }), ...(retryable ? { retryable: true } : {}) }
  } finally {
    try { await operators?.cleanupJobs?.() } catch {}
    try { unsubscribe?.() } finally { active.delete(sessionId) }
  }
}
