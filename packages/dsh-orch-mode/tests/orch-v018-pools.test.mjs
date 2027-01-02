import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildCandidateQueue, classifyFailure, createPoolDefaults, healthRecord, normalizePool } from '../src/orch-failover.js'
import { openOrchStore } from '../src/orch-store.js'
import { createOrchHost } from '../src/orch-host.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'

const A = 'llm:p/a', B = 'llm:p/b', C = 'llm:acp/c'
const entry = id => ({ id })
const errorFinish = code => ({ type: 'finish', reason: { kind: 'error', failure: { code, message: code } } })
const stop = { type: 'finish', reason: { kind: 'stop' } }
const text = value => ({ type: 'text-delta', index: 0, text: value })
async function collect(stream) { const result = []; for await (const chunk of stream) result.push(chunk); return result }
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'orch-v018-'))
  const db = openOrchStore(root, 'session-pool')
  let current = { provider: 'p', model: 'a' }, external = { enabled: false }, route
  const selected = [], streamed = [], externalStreams = []
  const session = { id: 'session-pool', header: { agentPreset: 'orchestrator' }, seq: 0, eventAt() {} }
  const agent = { id: session.id, session, status: 'idle', model: {
    current: () => current, select: next => { current = next; selected.push(next) },
  }, inbox: { nextStep: [], nextTurn: [] } }
  const services = {
    sessions: { get: () => session }, agents: { get: () => agent }, agentPresets: { presetForSession: () => 'orchestrator' },
    tools: { schemas: () => [], executable: () => undefined },
    llm: {
      listProviders: () => [{ id: 'p' }], listModels: async () => [{ id: 'a' }, { id: 'b' }],
      resolveModelInfo: async () => ({}), resolveCallConfig: async c => c,
      prepareCall: async config => ({ config, stream: request => {
        streamed.push(request.model)
        // Real waterfall re-entry, with the candidate stream consuming the next branch.
        return route(request, () => nativeStream(request))
      } }),
    },
    orchExternalExecutors: {
      list: () => [{ provider: 'acp', model: 'c', roles: ['planner', 'executor'] }],
      run: async () => ({ status: 'completed', text: 'external ok', iterations: 1 }),
      planner: {
        view: () => external,
        select: async (_id, patch) => { external = patch; return 'ok' },
        syncRoute: async (_id, patch) => { external = patch },
        streamCandidate: (_id, candidate, request) => { externalStreams.push(candidate.model); return acpStream(request) },
      },
    },
  }
  let nativeStream = async function* () { yield text('native'); yield stop }
  let acpStream = async function* () { yield text('acp'); yield stop }
  const ctx = { get: key => services[key], on: () => () => {} }
  agent.ctx = ctx
  const host = createOrchHost({ ctx, root, openStore: (_root, id) => id === session.id ? db : openOrchStore(root, id) }); services.dshOrchMode = host
  route = createPlannerPool(ctx, host)
  const request = () => ({ sessionId: session.id, signal: new AbortController().signal, messages: [], tools: [], toolHistory: { tools: [], updates: [] } })
  const rpc = payload => host.rpc('orch/pools', { sessionId: session.id, ...payload })
  const run = execute => host.run({ args: { mode: 'autonomous', instruction: 'Do the work' },
    toolContext: { agent, signal: new AbortController().signal, callId: 'call-1' }, context: ctx, runExecutor: execute })
  return { root, db, session, agent, services, host, route, request, rpc, run, selected, streamed, externalStreams,
    setNative: fn => { nativeStream = fn }, setAcp: fn => { acpStream = fn }, setExternal: value => { external = value },
    close() { host.dispose(); rmSync(root, { recursive: true, force: true }) } }
}

test('v018 failure taxonomy prioritizes cancellation, uncertainty and policy over generic HTTP errors', () => {
  for (const [input, kind, eligible, action] of [
    [{ status: 'aborted', text: '429' }, 'aborted', false, 'none'],
    [{ status: 'yielded' }, 'yielded', false, 'none'],
    [{ failureKind: 'operator_uncertain', text: 'policy_blocked' }, 'operator_uncertain', false, 'none'],
    [{ code: 'INVALID_REQUEST', message: '400 refusal_guard policy_blocked' }, 'policy_blocked', true, 'blocked'],
    [{ message: '此会话触发上游使用政策限制' }, 'policy_blocked', true, 'blocked'],
    [{ message: 'cybersecurity risk' }, 'policy_blocked', true, 'blocked'],
    [{ code: '401' }, 'auth_or_quota', true, 'disabled'],
    [{ code: '403' }, 'auth_or_quota', true, 'disabled'],
    [{ code: 'QUOTA_EXCEEDED' }, 'auth_or_quota', true, 'cooldown'],
    [{ code: 'InvalidParameter', message: 'max_output_tokens' }, 'invalid_request', true, 'disabled'],
    [{ code: 'model_not_found' }, 'invalid_request', true, 'disabled'],
    [{ code: '429' }, 'rate_limit', true, 'cooldown'],
    [{ code: 'ACP_FIRST_EVENT_TIMEOUT' }, 'transient', true, 'cooldown'],
    [{ statusCode: 503 }, 'transient', true, 'cooldown'],
    [{ retryable: true }, 'transient', true, 'cooldown'],
    [{ failureKind: 'unavailable' }, 'unavailable', true, 'cooldown'],
    [{ status: 'error', text: 'Unexpected tool bug' }, 'unknown', false, 'none'],
  ]) {
    const result = classifyFailure(input)
    assert.deepEqual([result.kind, result.failoverEligible, result.healthAction], [kind, eligible, action])
  }
  const rate = classifyFailure({ code: 'RATE_LIMIT' })
  assert.equal(healthRecord(rate, { strikes: 9 }, 100).until, 720_100)
})

test('v018 pools normalize in order and candidate queues skip unhealthy routes with sticky priority', () => {
  assert.deepEqual(normalizePool([{ id: A, reasoningEffort: null }, { id: A }, null, { id: B, reasoningEffort: 'high' }]), [{ id: A, reasoningEffort: null }, { id: B, reasoningEffort: 'high' }])
  assert.equal(normalizePool(Array.from({ length: 20 }, (_, i) => entry(`llm:p/${i}`))).length, 16)
  const pool = [entry(A), entry(B), entry(C)]
  assert.deepEqual(buildCandidateQueue({ activeId: B, pool }).candidates.map(e => e.id), [B, A, C])
  const queue = buildCandidateQueue({ activeId: B, pool, now: 100, healthMap: { [B]: { status: 'blocked' }, [A]: { status: 'cooldown', until: 101 }, [C]: { status: 'disabled' } } })
  assert.equal(queue.candidates.length, 0); assert.equal(queue.skipped.length, 3)
  assert.deepEqual(buildCandidateQueue({ pool, now: 101, healthMap: { [A]: { status: 'cooldown', until: 101 } } }).candidates.map(e => e.id), [A, B, C])
})

test('v018 global defaults atomic persistence and corrupt/unknown versions fall back safely', () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-file-'))
  try {
    const defaults = createPoolDefaults(root)
    defaults.save('planner', [entry(A)]); defaults.save('executor', [entry(B)])
    assert.deepEqual(createPoolDefaults(root).read(), { version: 1, planner: [entry(A)], executor: [entry(B)] })
    writeFileSync(defaults.file, '{broken'); assert.deepEqual(defaults.read().planner, [])
    writeFileSync(defaults.file, '{"version":99,"planner":[{"id":"bad"}]}'); assert.deepEqual(defaults.read().planner, [])
    assert.throws(() => defaults.save('bogus', []))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('v018 store pool/health/failover/epoch persist independently of replay and reset', () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-store-')), route = { provider: 'p', model: 'a' }
  let db = openOrchStore(root, 's')
  try {
    db.setPool('planner', []); db.setPool('executor', [entry(A)])
    db.setRouteHealth('executor', A, { status: 'blocked' }); db.setFailover('planner', { to: B })
    assert.equal(db.bumpRouteEpoch(route), 1); db.saveGeneric(route, { private: true })
    db.close(); db = openOrchStore(root, 's')
    assert.deepEqual(db.pool('planner'), []); assert.equal(db.routeEpoch(route), 1)
    assert.equal(db.routeHealth('executor')[A].status, 'blocked'); assert.equal(db.failover('planner').to, B)
    db.clearRouteHealth('executor', A); assert.deepEqual(db.routeHealth('executor'), {})
    db.setPool('planner', null); assert.equal(db.pool('planner'), null)
    db.setFailover('planner', null); assert.equal(db.failover('planner'), null)
    assert.deepEqual(db.readGeneric(route), { private: true })
  } finally { db.close(); rmSync(root, { recursive: true, force: true }) }
})

test('v018 pool RPC exposes scopes, session override, reset-health and restorePrimary', async () => {
  const f = fixture()
  try {
    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'global', entries: [entry(B)] })).ok, true)
    let state = f.host.state(f.session, f.agent)
    assert.deepEqual(state.pools.executor, { entries: [entry(B)], scope: 'global' })
    await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: [] })
    assert.equal(f.host.state(f.session, f.agent).pools.executor.scope, 'session')
    await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: null })
    f.db.setRouteHealth('executor', B, { status: 'blocked' })
    assert.equal((await f.rpc({ action: 'reset-health', role: 'executor', id: B, restorePrimary: true })).ok, true)
    assert.equal(f.db.selection(), B); assert.deepEqual(f.db.routeHealth('executor'), {})
    f.db.saveGeneric({ provider: 'p', model: 'b' }, {})
    f.host.select(f.session, f.agent, B, true, f.db.revision())
    assert.equal(f.db.routeEpoch({ provider: 'p', model: 'b' }), 1)
    assert.equal((await f.rpc({ action: 'save', role: 'bogus', scope: 'global', entries: [] })).ok, false)
    assert.equal((await f.rpc({ action: 'save', role: 'planner', scope: 'global', entries: null })).ok, false)
  } finally { f.close() }
})

test('v018 executor transparently transfers evidence, writes one brief, sticks and clears manual health', async () => {
  const f = fixture(), seen = []
  try {
    f.db.setPool('executor', [entry(A), { id: B, reasoningEffort: 'high' }])
    const result = await f.run(async req => {
      seen.push(req)
      if (req.model === 'a') {
        req.store.record({ type: 'evidence', text: 'Confirmed file changed: a.txt' })
        return { status: 'error', text: 'policy_blocked refusal_guard', failureCode: 'INVALID_REQUEST', iterations: 1, toolCalls: 1 }
      }
      assert.match(req.history, /Confirmed file changed/); assert.match(req.instruction, /do not repeat completed changes/)
      assert.equal(req.reasoningEffort, 'high')
      return { status: 'completed', text: 'ok', iterations: 1, toolCalls: 0 }
    })
    assert.equal(result.status, 'completed'); assert.equal(result.failover.to, B); assert.equal(f.db.selection(), B)
    assert.equal(f.db.routeHealth('executor')[A].status, 'blocked')
    assert.equal(f.db.recall({ query: '', limit: 100, width: 1000 }).filter(e => e.kind === 'brief').length, 1)
    const sticky = []
    await f.run(async req => { sticky.push(req.model); return { status: 'completed', text: 'again', iterations: 1 } })
    assert.deepEqual(sticky, ['b'])
    f.host.select(f.session, f.agent, A)
    assert.equal(f.db.routeHealth('executor')[A], undefined)
  } finally { f.close() }
})

test('v018 executor never fails over cancelled, yielded, uncertain or unknown failures', async t => {
  for (const failure of [{ status: 'aborted' }, { status: 'yielded' }, { status: 'error', failureKind: 'operator_uncertain' }, { status: 'error', text: 'tool bug' }]) await t.test(JSON.stringify(failure), async () => {
    const f = fixture(); let calls = 0
    try {
      f.db.setPool('executor', [entry(A), entry(B)])
      const result = await f.run(async () => { calls++; return { text: 'stopped', ...failure } })
      assert.equal(calls, 1); assert.equal(result.status, failure.status); assert.deepEqual(f.db.routeHealth('executor'), {})
    } finally { f.close() }
  })
})

test('v018 executor exhausted queues explain unavailable, disabled and failed routes', async () => {
  const f = fixture()
  try {
    f.db.setPool('executor', [entry(A), entry(B), entry('llm:missing/x')])
    f.db.setRouteHealth('executor', B, { status: 'disabled' })
    const result = await f.run(async () => ({ status: 'error', text: '429', failureCode: 'RATE_LIMIT' }))
    assert.equal(result.failureKind, 'pool_exhausted'); assert.equal(result.attempts.length, 3)
    assert.equal(f.db.routeHealth('executor')[A].status, 'cooldown')
  } finally { f.close() }
})

test('v018 planner native failover suppresses precommit failure and ALS prevents recursion', async () => {
  const f = fixture()
  try {
    f.db.setPool('planner', [entry(A), entry(B)])
    f.setNative(async function* (req) {
      if (req.model === 'a') { yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 0 } }; yield errorFinish('INVALID_REQUEST') }
      else { yield text('B succeeds'); yield stop }
    })
    const chunks = await collect(f.route(f.request(), () => { throw Error('outer next must not run') }))
    assert.deepEqual(chunks, [text('B succeeds'), stop]); assert.deepEqual(f.streamed, ['a', 'b'])
    assert.equal(f.selected.at(-1).model, 'b'); assert.equal(f.db.failover('planner').to, B)
    assert.equal(f.db.routeHealth('planner')[A].status, 'disabled')
    assert.equal(f.db.totals().planner.uncachedInput, 10)
  } finally { f.close() }
})

test('v018 planner mixed ACP/native pools fail over in either direction and ACP to ACP', async t => {
  for (const direction of ['native-acp', 'acp-native', 'acp-acp']) await t.test(direction, async () => {
    const f = fixture()
    try {
      if (direction === 'native-acp') {
        f.db.setPool('planner', [entry(A), entry(C)])
        f.setNative(async function* () { throw Object.assign(Error('overloaded'), { code: '503' }) })
      } else {
        f.setExternal({ enabled: true, model: 'c' }); f.db.setPool('planner', [entry(C), entry(B)])
        f.setAcp(async function* () { yield errorFinish('ACP_AUTH_REQUIRED') })
        if (direction === 'acp-acp') {
          f.services.orchExternalExecutors.list = () => ['c', 'd'].map(model => ({ provider: 'acp', model, roles: ['planner', 'executor'] }))
          f.db.setPool('planner', [entry(C), entry('llm:acp/d')])
          f.services.orchExternalExecutors.planner.streamCandidate = (_id, c) => (async function* () { if (c.model === 'c') yield errorFinish('429'); else { yield text('d'); yield stop } })()
        }
      }
      const chunks = await collect(f.route(f.request(), () => []))
      assert.equal(chunks.at(-1).reason.kind, 'stop')
      assert.equal(f.db.failover('planner').to, direction === 'native-acp' ? C : direction === 'acp-native' ? B : 'llm:acp/d')
    } finally { f.close() }
  })
})

test('v018 planner committed failure is forwarded without concatenation and preselects next step', async () => {
  const f = fixture()
  try {
    f.db.setPool('planner', [entry(A), entry(B)])
    f.setNative(async function* () { yield text('partial'); yield errorFinish('429') })
    const chunks = await collect(f.route(f.request(), () => []))
    assert.deepEqual(chunks, [text('partial'), errorFinish('429')]); assert.deepEqual(f.streamed, ['a'])
    assert.equal(f.selected.at(-1).model, 'b'); assert.equal(f.db.failover('planner').preselected, true)
  } finally { f.close() }
})

test('v018 planner postcommit throws, aborts, auxiliary and empty-pool paths do not replay', async () => {
  const f = fixture()
  try {
    let nextCalls = 0
    await collect(f.route(f.request(), () => { nextCalls++; return [] }))
    f.db.setPool('planner', [entry(A), entry(B)])
    await collect(f.route({ ...f.request(), purpose: 'compaction' }, () => { nextCalls++; return [] }))
    assert.equal(nextCalls, 2)
    f.setNative(async function* () { yield text('partial'); throw Object.assign(Error('network'), { code: 'NETWORK' }) })
    await assert.rejects(collect(f.route(f.request(), () => [])), /network/)
    assert.equal(f.streamed.length, 1)
    f.db.clearRouteHealth('planner'); f.agent.model.select({ provider: 'p', model: 'a' })
    const req = f.request(), controller = new AbortController(); req.signal = controller.signal
    f.setNative(async function* () { controller.abort(); throw Object.assign(Error('abort'), { name: 'AbortError' }) })
    await assert.rejects(collect(f.route(req, () => [])), /abort/)
    assert.deepEqual(f.db.routeHealth('planner'), {})
  } finally { f.close() }
})

test('v018 planner exhaustion emits one structured failure and never emits rejected candidate chunks', async () => {
  const f = fixture()
  try {
    f.db.setPool('planner', [entry(A), entry(B)])
    f.setNative(async function* () { yield { type: 'block-start', index: 0, blockType: 'text' }; yield errorFinish('INVALID_REQUEST') })
    const chunks = await collect(f.route(f.request(), () => []))
    assert.equal(chunks.length, 1); assert.equal(chunks[0].reason.failure.code, 'POOL_EXHAUSTED')
    assert.equal(f.db.failover('planner').attempts.length, 2)
  } finally { f.close() }
})

test('v018 planner candidates without an explicit reasoningEffort do not inherit the selected request effort', async () => {
  const f = fixture()
  try {
    const seen = []
    f.setNative(async function* (request) { seen.push(request); yield text('ok'); yield stop })

    f.db.setPool('planner', [entry(A)])
    const chunks = await collect(f.route({ ...f.request(), reasoningEffort: 'high' }, () => []))
    assert.deepEqual(chunks, [text('ok'), stop])
    assert.equal(seen.length, 1)
    assert.equal(Object.hasOwn(seen[0], 'reasoningEffort'), false)

    f.db.setPool('planner', [{ id: A, reasoningEffort: null }])
    await collect(f.route({ ...f.request(), reasoningEffort: 'high' }, () => []))
    assert.equal(Object.hasOwn(seen[1], 'reasoningEffort'), false)

    f.db.setPool('planner', [{ id: A, reasoningEffort: 'low' }])
    await collect(f.route({ ...f.request(), reasoningEffort: 'high' }, () => []))
    assert.equal(seen[2].reasoningEffort, 'low')
  } finally { f.close() }
})

test('v018 host.run reports raised default budgets and forwards explicit delegation caps', async () => {
  const f = fixture()
  try {
    const result = await f.run(async () => ({ status: 'completed', text: 'ok', iterations: 1, toolCalls: 0 }))
    assert.deepEqual(result.budget, { maxIterations: 100, maxToolCalls: 120, hit: false })

    const requested = []
    const limited = await f.host.run({
      args: { mode: 'autonomous', instruction: 'Do the work', max_iterations: 110, max_tool_calls: 150 },
      toolContext: { agent: f.agent, signal: new AbortController().signal, callId: 'call-budget' },
      context: f.agent.ctx,
      runExecutor: async request => {
        requested.push(request.limits)
        return { status: 'limited', text: 'Executor budget reached.', iterations: 110, toolCalls: 150, limitReason: 'max_iterations' }
      },
    })
    assert.deepEqual(requested, [{ maxIterations: 110, maxToolCalls: 150 }])
    assert.deepEqual(limited.budget, { maxIterations: 110, maxToolCalls: 150, hit: true, reason: 'max_iterations' })
  } finally { f.close() }
})

test('v018 orch_manage list.models mirrors a configured executor pool and stays complete when the pool is empty', async () => {
  const f = fixture()
  try {
    let listed = await f.host.manage(f.agent, { action: 'list' })
    assert.deepEqual(listed.models, [A, B])

    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'global', entries: [entry(B)] })).ok, true)
    listed = await f.host.manage(f.agent, { action: 'list' })
    assert.deepEqual(listed.models, [B])

    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'global', entries: [] })).ok, true)
    listed = await f.host.manage(f.agent, { action: 'list' })
    assert.deepEqual(listed.models, [A, B])
  } finally { f.close() }
})

test('v018 orch_manage create rejects executor models outside a non-empty executor pool', async () => {
  const f = fixture()
  try {
    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: [entry(A)] })).ok, true)
    await assert.rejects(
      () => f.host.manage(f.agent, { action: 'create', group: false, executors: [{ name: 'outsider', model: B }] }),
      error => error.code === 'invalid-input' && /executor pool/i.test(error.message),
    )
    assert.deepEqual(f.host.state(f.session, f.agent).executors.map(member => member.name), ['默认'])

    const created = await f.host.manage(f.agent, { action: 'create', group: false, executors: [{ name: 'inside', model: A }] })
    assert.deepEqual(created.executors.map(member => [member.name, member.model]), [['默认', A], ['inside', A]])
  } finally { f.close() }
})

test('v018 executor selection and dispatch stay inside a non-empty executor pool', async () => {
  const f = fixture()
  try {
    // Simulate a selection saved while the executor pool was unset.
    f.db.select(B, false, undefined, { provider: 'p', model: 'b' })
    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: [entry(A)] })).ok, true)

    const denied = await f.host.rpc('orch/select', { sessionId: f.session.id, model: B })
    assert.equal(denied.ok, false)
    assert.match(denied.error.message, /executor pool/i)
    assert.equal(f.host.state(f.session, f.agent).executor, A)

    const seen = []
    const result = await f.run(async request => {
      seen.push(request.model)
      return { status: 'completed', text: 'ok', iterations: 1 }
    })
    assert.equal(result.status, 'completed')
    assert.deepEqual(seen, ['a'])
    // Preserve the pre-pool saved selection so clearing the pool restores it.
    assert.equal(f.db.selection(), B)

    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: [] })).ok, true)
    assert.equal(f.host.state(f.session, f.agent).executor, B)
  } finally { f.close() }
})

test('v018 existing team members cannot dispatch a model outside a non-empty executor pool', async () => {
  const f = fixture()
  try {
    await f.host.manage(f.agent, {
      action: 'create',
      executors: [{ name: 'runner', model: A }, { name: 'other', model: B }],
    })
    assert.equal((await f.rpc({ action: 'save', role: 'executor', scope: 'session', entries: [entry(A)] })).ok, true)

    // Brief board listing resolves out-of-pool members instead of reporting null.
    const board = await f.host.rpc('orch/board', { sessionId: f.session.id })
    assert.equal(board.ok, true)
    assert.equal(board.value.executors.find(member => member.name === 'other')?.model, 'a')

    // Rejected UI team select must not persist reasoningEffort before failing pool validation.
    const otherId = board.value.executors.find(member => member.name === 'other').id
    const otherDb = openOrchStore(f.root, `${f.session.id}--${otherId}`)
    try {
      otherDb.setOption('executor', 'p', 'b', 'reasoningEffort', 'medium')
      const rejected = await f.host.rpc('orch/team', { sessionId: f.session.id, action: 'select', executor: otherId, model: B, reasoningEffort: null })
      assert.equal(rejected.ok, false)
      assert.match(rejected.error.message, /executor pool/i)
      assert.equal(otherDb.options('executor', 'p', 'b').reasoningEffort, 'medium')
    } finally { otherDb.close() }
    const afterReject = f.host.state(f.session, f.agent).executors.find(member => member.id === otherId)
    assert.equal(afterReject.selection, A)

    const seen = []
    const result = await f.host.run({
      args: { mode: 'autonomous', executor: 'other', instruction: 'Do the work' },
      toolContext: { agent: f.agent, signal: new AbortController().signal, callId: 'call-team' },
      context: f.agent.ctx,
      runExecutor: async request => {
        seen.push(request.model)
        return { status: 'completed', text: 'ok', iterations: 1 }
      },
    })
    assert.equal(result.status, 'completed')
    assert.deepEqual(seen, ['a'])
  } finally { f.close() }
})
