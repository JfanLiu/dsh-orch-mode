import { classifyFailure } from './orch-failover.js'
import { randomUUID } from 'node:crypto'
import { operatorBox, serviceOf } from './orch-exec-tools.js'
import { ARCHIVE_CAP, compactEvidenceRefs, dedupeReportsAgainstText, formatHandoffAnswer, operatorEvidence, operatorInput, operatorLabel, readable } from './orch-exec-evidence.js'
import { executorId } from './orch-executor.js'
import { throwIfAborted } from './orch-abort.js'
import { DEFAULT_MAX_ITERATIONS, DEFAULT_MAX_TOOL_CALLS } from './orch-budget.js'

const TOOL_NAMES = new Set(['read', 'glob', 'grep', 'read_image', 'write', 'edit', 'bash', 'pwsh',
  'orch_memory', 'read_dsh_session', 'session_search', 'session_event_search', 'session_event_read', 'report_to_planner'])
export const externalOperatorAdmitted = name => TOOL_NAMES.has(name)
const statuses = new Set(['completed', 'proposed', 'limited', 'yielded', 'aborted', 'error'])
const refPattern = /^x:\d{1,12}$/
const routePart = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/
const failedOperator = text => ({ isError: true, stop: true, content: [{ type: 'text', text }] })
const display = (value, fallback) => typeof value === 'string' && value.trim() ? readable(value, 160) : fallback

export function appendExternalExecutors(ctx, builtin, codec = executorId) {
  const service = ctx.get?.('orchExternalExecutors')
  if (typeof service?.list !== 'function' || typeof service.run !== 'function') return builtin
  let entries
  try { entries = service.list() } catch { return builtin }
  if (!Array.isArray(entries)) return builtin
  const merged = builtin.map(row => ({ ...row }))
  const indexById = new Map(merged.map((row, idx) => [row.id, idx]))
  for (const entry of entries.slice(0, 64)) {
    if (typeof entry?.provider !== 'string' || !routePart.test(entry.provider) || entry.provider.includes('/') ||
        typeof entry.model !== 'string' || !routePart.test(entry.model)) continue
    const { provider, model } = entry, id = codec(provider, model)
    const roles = Array.isArray(entry.roles) ? entry.roles.filter(role => role === 'planner' || role === 'executor') : []
    const reasoning = entry.reasoning && Array.isArray(entry.reasoning.efforts)
      ? { efforts: entry.reasoning.efforts.filter(level => typeof level?.id === 'string')
          .map(level => ({ id: level.id, name: typeof level.name === 'string' && level.name.trim() ? level.name : level.id })),
          ...(typeof entry.reasoning.defaultEffort === 'string' ? { defaultEffort: entry.reasoning.defaultEffort } : {}) } : undefined
    const existingIdx = indexById.get(id)
    const next = { id, provider, model, name: display(entry.name, model), providerName: display(entry.providerName, provider), external: true, service,
      roles: roles.length ? roles : ['executor'], ...(existingIdx !== undefined ? { llmNative: true } : {}), ...(reasoning?.efforts.length ? { reasoning } : {}) }
    if (existingIdx !== undefined) merged[existingIdx] = next
    else { indexById.set(id, merged.length); merged.push(next) }
  }
  return merged
}

async function mayReadTranscript(call, request, signal) {
  let args
  try { args = JSON.parse(call.arguments) } catch { return false }
  if (!args || typeof args !== 'object' || Array.isArray(args) || (args.session != null && typeof args.session !== 'string')) return false
  const selected = args.session?.trim() || String(request.agent.session.id)
  const id = selected.startsWith('session-') ? selected : `session-${selected}`
  if (id.length > 256 || !/^session-[A-Za-z0-9_-]+$/.test(id)) return false
  const current = id === request.agent.session.id
  const cwd = request.agent.session.header?.cwd
  if (!current && !cwd) return false
  const store = serviceOf(request.agent.ctx, 'sessionPersistence')
  if (typeof store?.stat !== 'function') return false
  const known = await store.stat(id)
  throwIfAborted(signal)
  return known?.header?.id === id && (current || known.header.cwd === cwd)
}

export async function runExternalExecutor(entry, request, executionKey) {
  const { agent, toolContext, store, provider, model, mode, instruction, context, onLimit, reasoningEffort } = request
  const sessionId = agent.session.id, runId = randomUUID()
  const access = mode === 'consult' || mode === 'propose' ? 'read-only' : request.access
  const limits = Object.freeze({ ...request.limits, maxIterations: request.limits.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    maxToolCalls: Math.min(mode === 'step' ? 1 : 200, request.limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS), timeoutMs: request.limits.timeoutMs ?? 900_000 })
  const controller = new AbortController(), steer = new AbortController(), deadline = AbortSignal.timeout(limits.timeoutMs)
  const signal = AbortSignal.any([request.signal, controller.signal, steer.signal, deadline].filter(Boolean))
  const allowedTools = [...TOOL_NAMES].filter(name => request.allowedTools == null || request.allowedTools.includes(name))
  const box = operatorBox({ agent, toolContext, allowedTools, access, signal })
  let active, count = 0, live = true, toolHit = false
  const refs = new Set(), dispatched = new Set()
  const record = event => store.record({ ...event, role: 'executor', runId, mode, provider, model })
  const operators = Object.freeze({
    schemas: () => live && !signal.aborted && count < limits.maxToolCalls ? box.schemas() : [],
    async execute(call, { signal: callerSignal } = {}) {
      const operationSignal = callerSignal ? AbortSignal.any([signal, callerSignal]) : signal
      throwIfAborted(operationSignal)
      if (!live || active || !TOOL_NAMES.has(call?.name) || !allowedTools.includes(call.name) ||
          typeof call.id !== 'string' || !call.id || call.id.length > 256 || typeof call.arguments !== 'string' || call.arguments.length > 128000) {
        return failedOperator('Operator denied by the active Orch delegation.')
      }
      const denial = box.denial(call.name)
      if (denial) return failedOperator(`Operator not executed (${call.name}): ${denial}.`)
      if (count >= limits.maxToolCalls) {
        toolHit = true
        return failedOperator('The Orch tool budget has been reached.')
      }
      if (dispatched.has(call.id)) return failedOperator('This external operator call was already dispatched.')
      active = Promise.resolve().then(async () => {
        throwIfAborted(operationSignal)
        if (call.name === 'read_dsh_session' && !await mayReadTranscript(call, request, operationSignal)) {
          return failedOperator('This DSH transcript is not available in the caller workspace.')
        }
        throwIfAborted(operationSignal)
        dispatched.add(call.id)
        count++
        const boundBox = operationSignal === signal ? box : operatorBox({ agent, toolContext, allowedTools, access, signal: operationSignal })
        return boundBox.execute({ type: 'tool-call', id: call.id, name: call.name, arguments: call.arguments })
      })
      try { return await active }
      finally { active = undefined }
    },
  })
  const emit = event => {
    if (!live || signal.aborted) return
    if (event?.type === 'thought' && typeof event.text === 'string' && event.text.trim()) {
      return record({ type: 'thought', text: readable(event.text, 600) })
    }
    if (event?.type === 'action' && ['started', 'succeeded', 'failed'].includes(event.phase) &&
        typeof event.callId === 'string' && event.callId.length <= 256) {
      const { phase, callId, tool } = event
      if (!TOOL_NAMES.has(tool)) return
      return record({ type: 'action', phase, callId, tool, label: display(event.label, tool),
        input: typeof event.input === 'string' ? readable(event.input, 800) : null,
        output: typeof event.output === 'string' ? readable(event.output, 1800) : null,
        ref: refs.has(event.ref) ? event.ref : null })
    }
    if (event?.type === 'usage' && Number.isSafeInteger(event.usage?.inputTokens) && event.usage.inputTokens >= 0 &&
        Number.isSafeInteger(event.usage.outputTokens) && event.usage.outputTokens >= 0) {
      const usage = Object.fromEntries(['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens']
        .filter(k => Number.isSafeInteger(event.usage[k]) && event.usage[k] >= 0).map(k => [k, event.usage[k]]))
      return record({ type: 'usage', requestId: randomUUID(), operation: 'model', usage })
    }
  }
  const archive = event => {
    if (!live || signal.aborted || refs.size >= 128 || typeof event?.text !== 'string') return
    const tool = TOOL_NAMES.has(event.tool) ? event.tool : undefined
    const ref = record({ type: 'evidence', source: display(event.source, 'external'), tool,
      callId: typeof event.callId === 'string' ? event.callId.slice(0, 256) : undefined,
      phase: ['started', 'succeeded', 'failed'].includes(event.phase) ? event.phase : undefined, text: readable(event.text, ARCHIVE_CAP) })
    if (typeof ref === 'string' && refPattern.test(ref)) refs.add(ref)
    return ref
  }
  let result, off
  try {
    off = (agent.ctx ?? request.ctx)?.on?.('agent/inbox/inserted', ({ agent: recipient, message }) => {
      if (recipient === agent && message?.source?.kind === 'user') steer.abort()
    })
    throwIfAborted(signal)
    result = await entry.service.run({ sessionId, executionKey, provider, model, ...(reasoningEffort ? { reasoningEffort } : {}), mode, access, instruction, history: request.history, context, limits, onLimit, signal,
      operators, emit, archive, views: { operatorEvidence, operatorInput, operatorLabel, readable },
      ...(typeof request.recoveryHistory === 'function' ? {
        recoveryHistory: () => live && !signal.aborted ? request.recoveryHistory() : '',
      } : {}),
      readExecution: () => live ? store.readExecution() : null,
      saveExecution: value => { if (live && !signal.aborted) store.saveExecution(value) } })
  } catch (error) {
    const failure = classifyFailure(error)
    result = { status: 'error', text: 'The external execution backend stopped. Verify any in-flight operation before retrying.', failureKind: count > 0 ? 'operator_uncertain' : failure.kind, failureCode: failure.code }
  } finally {
    live = false
    off?.()
    controller.abort()
    if (active) await active.catch(() => {})
  }
  const status = request.signal?.aborted ? 'aborted' : steer.signal.aborted ? 'yielded' : deadline.aborted || toolHit ? 'limited'
    : statuses.has(result?.status) ? result.status : 'error'
  const hasResultText = status !== 'aborted' && !steer.signal.aborted && !deadline.aborted && typeof result?.text === 'string' && result.text.trim()
  const handoff = hasResultText
    ? await formatHandoffAnswer(result.text, archived => {
      const ref = record({ type: 'evidence', source: 'answer', text: archived })
      if (typeof ref === 'string' && refPattern.test(ref)) refs.add(ref)
      return ref
    })
    : {
      text: status === 'aborted' ? 'External execution was cancelled. Verify any in-flight operation before retrying.'
        : steer.signal.aborted ? 'New user input arrived. The external executor stopped; the planner should assess the new request before continuing.'
        : deadline.aborted ? 'External execution reached the time limit.'
        : 'The external executor returned no usable result.',
    }
  const text = handoff.text
  const iterations = Number.isSafeInteger(result?.iterations) ? Math.max(0, Math.min(result.iterations, limits.maxIterations)) : 0
  const reports = Array.isArray(result?.reports) ? result.reports.slice(0, 4).flatMap(report => typeof report?.summary === 'string'
    ? [{ summary: readable(report.summary, 1000), ...(typeof report.question === 'string' ? { question: readable(report.question, 300) } : {}), ...(refs.has(report.ref) ? { ref: report.ref } : {}) }] : []) : []
  // Slim the handoff before it returns to the planner: drop report bodies that
  // just restate the final answer, and collapse long consecutive evidence ref
  // runs into a readable range (the failure and answer refs stay listed).
  const finalReports = dedupeReportsAgainstText(reports, text)
  const failureRef = refs.has(result?.failureRef) ? result.failureRef : undefined
  const evidence = compactEvidenceRefs([...refs], [failureRef, handoff.answerRef])
  const limitReason = deadline.aborted ? 'timeout' : toolHit ? 'tools'
    : status === 'limited' && ['timeout', 'tools', 'iterations', 'checkpoint'].includes(result?.limitReason) ? result.limitReason : undefined
  record({ type: 'finish', status, text, iterations, toolCalls: count, refs: evidence.refs })
  return { role: 'executor', runId, mode, provider, model, status, text, iterations, toolCalls: count, ...evidence,
    ...(handoff.answerRef ? { answerRef: handoff.answerRef } : {}),
    ...(finalReports.length ? { reports: finalReports } : {}), ...(result?.retryable === true && status === 'error' ? { retryable: true } : {}),
    ...(typeof result?.failureKind === 'string' ? { failureKind: result.failureKind } : {}),
    ...(failureRef ? { failureRef } : {}),
    ...(['error', 'limited'].includes(status) && typeof result?.failureCode === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(result.failureCode)
      ? { failureCode: result.failureCode } : {}), ...(limitReason ? { limitReason } : {}) }
}
