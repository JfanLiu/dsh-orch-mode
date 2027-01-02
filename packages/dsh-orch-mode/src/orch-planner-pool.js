import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { buildCandidateQueue, classifyFailure, healthRecord } from './orch-failover.js'
import { executorRoute } from './orch-executor.js'
import { withSpeedModeIterable } from './orch-speed.js'
import { throwIfAborted } from './orch-abort.js'

const substantive = chunk => chunk?.type === 'tool-call-delta'
  || (chunk?.type === 'block-start' && chunk.blockType === 'tool-call')
  || (['text-delta', 'reasoning-delta'].includes(chunk?.type) && Boolean(chunk.text))
  || (chunk?.type === 'block-end' && (chunk.block?.type === 'tool-call' || Boolean(chunk.block?.text)))

/** One owner for native/ACP planner candidates. Never join partially committed answers. */
export function createPlannerPool(ctx, host) {
  const internal = new AsyncLocalStorage()
  const service = name => ctx.get?.(name) ?? ctx[name]
  async function* candidateStream(candidate, request, context, project) {
    const route = executorRoute(candidate.id)
    const entry = context.catalog.find(m => m.id === candidate.id)
    if (!entry || !route.provider || !route.model || (entry.external && !(entry.roles ?? []).includes('planner'))) {
      throw Object.assign(new Error('Planner route unavailable in catalog'), { code: 'UNAVAILABLE' })
    }
    const marked = { ...request, __orchPlannerManaged: true }
    if (entry.external) {
      const planner = host.externalPlannerService()
      if (!planner?.streamCandidate) throw Object.assign(new Error('External planner pool streaming unavailable'), { code: 'UNAVAILABLE' })
      yield* project({ ...marked, ...route }, options => planner.streamCandidate(request.sessionId, { ...route, reasoningEffort: candidate.reasoningEffort }, options))
      return
    }
    // ALS must encompass iteration, not merely creation of the async generator.
    const speedMode = Object.hasOwn(candidate, 'speedMode')
      ? candidate.speedMode
      : (context.db?.options?.('planner', route.provider, route.model)?.speedMode ?? null)
    const iterator = await internal.run(true, async () => {
      const llm = service('llm')
      const prepared = await llm.prepareCall({ ...route, ...(candidate.reasoningEffort ? { reasoningEffort: candidate.reasoningEffort } : {}) }, request.signal)
      const target = { ...marked, ...route, ...prepared.config, __orchPlannerManaged: true }
      // A candidate without its own reasoningEffort is prepared without one.
      // Do not let the original request's selected effort leak into the merged
      // dispatch config, or DSH rejects the prepared call as changed.
      if (prepared.config.reasoningEffort === undefined) delete target.reasoningEffort
      return withSpeedModeIterable(route, speedMode, () => project(target, options => prepared.stream(options)))[Symbol.asyncIterator]()
    })
    try {
      while (true) {
        const item = await internal.run(true, () => iterator.next())
        if (item.done) return
        yield item.value
      }
    } finally { await internal.run(true, () => iterator.return?.()) }
  }
  async function* run(request, context, project) {
    context.catalog = await host.plannerCatalog()
    const { db, session, agent, activeId, pool } = context
    const queue = buildCandidateQueue({ activeId, pool, healthMap: db.routeHealth('planner') })
    const attempts = queue.skipped.map(item => ({ id: item.id, skipped: true, reason: item.reason }))
    let lastFailure
    const sync = async (candidate, failure, preselected = false) => {
      throwIfAborted(request.signal)
      await host.syncPlanner(session, agent, candidate, context.catalog)
      if (candidate.id !== activeId) {
        db.setFailover('planner', { from: activeId, to: candidate.id, reason: failure?.message ?? lastFailure?.message ?? 'Active planner unavailable',
          failureKind: failure?.kind ?? lastFailure?.kind ?? 'unavailable', attempts: [...attempts], preselected, at: Date.now() })
      }
    }
    for (let index = 0; index < queue.candidates.length; index++) {
      throwIfAborted(request.signal)
      const candidate = queue.candidates[index]
      let committed = false, finish = false, failed = false, buffer = [], usage
      const fail = async raw => {
        if (request.signal.aborted) return false
        const failure = classifyFailure(raw)
        attempts.push({ id: candidate.id, failureKind: failure.kind, code: failure.code, reason: failure.message })
        lastFailure = failure
        if (!failure.failoverEligible) return false
        db.setRouteHealth('planner', candidate.id, healthRecord(failure, db.routeHealth('planner')[candidate.id]))
        if (committed) {
          // Preselect for the next step only; this stream must retain its original outcome.
          const next = buildCandidateQueue({ pool, healthMap: db.routeHealth('planner') }).candidates.find(e => e.id !== candidate.id)
          if (next) { try { await sync(next, failure, true) } catch { /* do not mask the original failure */ } }
        } else if (usage) {
          // This candidate's chunks never reached the DSH meter. Account for the attempt separately.
          host.recordPlannerAux(session, { requestId: randomUUID(), usage, operation: 'pool-attempt', outcome: 'error' })
        }
        return true
      }
      try {
        for await (const chunk of candidateStream(candidate, request, context, project)) {
          throwIfAborted(request.signal)
          if (chunk.type === 'usage') usage = chunk.usage
          const badFinish = chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.failure)
          if (badFinish) {
            finish = true
            const eligible = await fail(chunk.reason?.failure ?? { message: 'Planner returned an error', failureKind: 'unknown' })
            if (!committed && eligible) { failed = true; break }
            for (const pending of buffer) yield pending
            buffer = []
            yield chunk
            return
          }
          if (substantive(chunk)) committed = true
          if (committed) {
            for (const pending of buffer) yield pending
            buffer = []
            yield chunk
          } else buffer.push(chunk)
          if (chunk.type === 'finish') {
            finish = true
            if (chunk.reason?.kind !== 'aborted') await sync(candidate)
          }
        }
        if (failed) continue
        if (!finish) throw Object.assign(new Error('Planner stream ended without finish'), { code: 'STREAM_CLOSED' })
        for (const pending of buffer) yield pending
        return
      } catch (error) {
        if (request.signal.aborted) throw error
        const eligible = await fail(error)
        if (committed || !eligible) throw error
      }
    }
    db.setFailover('planner', { from: activeId, to: null, failureKind: 'pool_exhausted', attempts, at: Date.now() })
    yield { type: 'finish', reason: { kind: 'error', failure: { code: 'POOL_EXHAUSTED', failureKind: 'pool_exhausted',
      message: `Planner pool exhausted: ${attempts.map(a => `${a.id}: ${a.reason}`).join('; ')}` } } }
  }
  // DSH freezes every model request (`Object.freeze` in dsh-agent-loop, plus
  // `deepFreeze` inside dsh-llm) and the `llm/stream` waterfall's `next()` takes
  // no arguments, so a policy-gated request can never be applied in place: the
  // write throws `Cannot assign to read only property 'tools'`. Re-dispatch the
  // gated options through the same waterfall instead. The ALS guard keeps this
  // middleware out of the inner pass, every other middleware still sees the
  // gated tools/messages, and the caller's frozen request stays untouched.
  async function* reissue(target, next) {
    const llm = service('llm')
    if (!llm || typeof llm.stream !== 'function') { yield* next(); return }
    const iterator = await internal.run(true, async () => llm.stream(target)[Symbol.asyncIterator]())
    try {
      while (true) {
        const item = await internal.run(true, () => iterator.next())
        if (item.done) return
        yield item.value
      }
    } finally { await internal.run(true, () => iterator.return?.()) }
  }

  return (request, next, project = (target, send) => send(target)) => {
    if (internal.getStore() || request?.__orchPlannerManaged) return next()
    const gated = host.applyPlannerPolicy?.(request)
    const target = gated && gated !== request ? gated : request
    const context = host.plannerContext(target)
    if (context) return run(target, context, project)
    const singleSpeed = host.plannerSpeedMode?.(target)
    const dispatch = () => project(target, options => options === request ? next() : reissue(options, next))
    return singleSpeed?.speedMode
      ? withSpeedModeIterable(singleSpeed.route, singleSpeed.speedMode, dispatch)
      : dispatch()
  }
}
