import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { createOrchHost } from '../src/orch-host.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'
import { openOrchStore } from '../src/orch-store.js'
import { buildUsageSeries, createPlannerMeter, ORCH_PRESET } from '../src/orch-memory.js'
import {
  installSpeedTransportHook,
  isOfficialGptRoute,
  normalizeSpeedMode,
  serviceTierForSpeedMode,
  withSpeedModeIterable,
} from '../src/orch-speed.js'
import { normalizePool } from '../src/orch-failover.js'
import { executorId } from '../src/orch-executor.js'

const OPENAI = executorId('openai', 'gpt-5.6-sol')
const CODEX = executorId('openai-codex', 'gpt-5.4')
const PROXY = executorId('apirouter', 'gpt-5.4')

function makeSession(id = 'sess-v018-su', events = []) {
  return {
    id,
    header: { agentPreset: ORCH_PRESET },
    get seq() { return events.length },
    eventAt: i => events[i],
  }
}

function makeFixture({ models = [
  { id: OPENAI, provider: 'openai', providerName: 'OpenAI', model: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', reasoning: { efforts: [{ id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }] } },
  { id: CODEX, provider: 'openai-codex', providerName: 'Codex', model: 'gpt-5.4', name: 'GPT-5.4 Codex', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
  { id: PROXY, provider: 'apirouter', providerName: 'API Router', model: 'gpt-5.4', name: 'Proxy GPT', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
], planner = { provider: 'openai', model: 'gpt-5.6-sol' }, events = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'orch-v018-su-'))
  const session = makeSession('sess-su', events)
  let currentPlanner = { ...planner }
  const agent = {
    id: session.id,
    session,
    status: 'idle',
    model: {
      current: () => ({ ...currentPlanner }),
      select: next => { currentPlanner = { ...next } },
    },
  }
  const byProvider = new Map()
  for (const m of models) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, { id: m.provider, name: m.providerName, models: [] })
    byProvider.get(m.provider).models.push({ id: m.model, name: m.name, reasoning: m.reasoning })
  }
  const llm = {
    listProviders: () => [...byProvider.values()].map(p => ({ id: p.id, name: p.name })),
    listModels: async providerId => byProvider.get(providerId)?.models ?? [],
    resolveModelInfo: async (provider, model) => {
      const hit = models.find(m => m.provider === provider && m.model === model)
      return { provider, model, reasoning: hit?.reasoning ?? { efforts: [] }, context: { contextWindow: 200_000 } }
    },
    resolveCallConfig: async cfg => cfg,
    prepareCall: async cfg => ({
      config: cfg,
      stream: async function* () {
        yield { type: 'text-delta', text: 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  const services = {
    llm,
    sessions: new Map([[session.id, session]]),
    agents: new Map([[session.id, agent]]),
    agentPresets: { presetForSession: () => ORCH_PRESET },
  }
  const ctx = { get: key => services[key] }
  const host = createOrchHost({ ctx, root })
  return {
    root, session, agent, host, ctx, services,
    cleanup() { host.dispose(); rmSync(root, { recursive: true, force: true }) },
  }
}

test('v018 speed helpers normalize fast/ultrafast and detect official OpenAI/Codex routes', () => {
  assert.equal(normalizeSpeedMode('fast'), 'fast')
  assert.equal(normalizeSpeedMode('ultrafast'), 'ultrafast')
  assert.equal(normalizeSpeedMode('ultralfast'), 'ultrafast')
  assert.equal(normalizeSpeedMode('standard'), null)
  assert.equal(normalizeSpeedMode(null), null)
  assert.equal(normalizeSpeedMode('turbo'), undefined)

  assert.equal(serviceTierForSpeedMode('fast'), 'priority')
  assert.equal(serviceTierForSpeedMode('ultrafast'), 'ultrafast')
  assert.equal(serviceTierForSpeedMode(null), undefined)

  assert.equal(isOfficialGptRoute('openai', 'gpt-5.6-sol'), true)
  assert.equal(isOfficialGptRoute('openai-codex', 'gpt-5.4'), true)
  assert.equal(isOfficialGptRoute('apirouter', 'gpt-5.4'), false)
  assert.equal(isOfficialGptRoute('openai', ''), false)

  assert.deepEqual(
    normalizePool([{ id: OPENAI, speedMode: 'ultralfast' }, { id: CODEX, speedMode: 'fast', reasoningEffort: 'high' }]),
    [{ id: OPENAI, speedMode: 'ultrafast' }, { id: CODEX, reasoningEffort: 'high', speedMode: 'fast' }],
  )
})

test('v018 speed transport hook injects service_tier into official HTTP fetch & Codex WebSocket only within scope and restores cleanly', async () => {
  const fetchCalls = []
  const wsFrames = []
  class FakeWebSocket {
    constructor(url) { this.url = url }
    send(data) { wsFrames.push({ url: this.url, data }) }
  }
  const origFetch = async (input, init) => {
    fetchCalls.push({ url: typeof input === 'string' ? input : input.url, method: init?.method ?? 'GET', body: init?.body })
    return { ok: true }
  }
  const target = { fetch: origFetch, WebSocket: FakeWebSocket }
  const disposeA = installSpeedTransportHook(target)
  const disposeB = installSpeedTransportHook(target) // ref-counted idempotency

  // Pre-created socket simulates Codex cached WebSocket reuse across turns.
  const codexSocket = new target.WebSocket('wss://chatgpt.com/backend-api/codex/responses')
  const otherSocket = new target.WebSocket('wss://example.com/ws')

  // Outside scope: untouched
  await target.fetch('https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'gpt-5.6-sol' }) })
  codexSocket.send(JSON.stringify({ type: 'response.create', model: 'gpt-5.4' }))
  assert.equal(JSON.parse(fetchCalls.at(-1).body).service_tier, undefined)
  assert.equal(JSON.parse(wsFrames.at(-1).data).service_tier, undefined)

  // Inside fast scope: official HTTP & Codex WS get service_tier='priority'; non-official URLs untouched
  const collected = []
  for await (const chunk of withSpeedModeIterable({ provider: 'openai-codex', model: 'gpt-5.4' }, 'fast', async function* () {
    await target.fetch('https://chatgpt.com/backend-api/codex/responses', { method: 'POST', body: JSON.stringify({ model: 'gpt-5.4' }) })
    await target.fetch('https://proxy.example.com/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'gpt-5.4' }) })
    codexSocket.send(JSON.stringify({ type: 'response.create', model: 'gpt-5.4' }))
    otherSocket.send(JSON.stringify({ type: 'response.create', model: 'gpt-5.4' }))
    yield 'done'
  })) collected.push(chunk)

  assert.deepEqual(collected, ['done'])
  assert.equal(JSON.parse(fetchCalls[1].body).service_tier, 'priority')
  assert.equal(JSON.parse(fetchCalls[2].body).service_tier, undefined)
  assert.equal(JSON.parse(wsFrames[1].data).service_tier, 'priority')
  assert.equal(JSON.parse(wsFrames[2].data).service_tier, undefined)

  // Inside ultrafast scope on openai: service_tier='ultrafast'
  for await (const _ of withSpeedModeIterable({ provider: 'openai', model: 'gpt-5.6-sol' }, 'ultrafast', async function* () {
    await target.fetch('https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'gpt-5.6-sol' }) })
    // Existing explicit service_tier is preserved
    await target.fetch('https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify({ model: 'gpt-5.6-sol', service_tier: 'flex' }) })
    yield 1
  })) {}
  assert.equal(JSON.parse(fetchCalls[3].body).service_tier, 'ultrafast')
  assert.equal(JSON.parse(fetchCalls[4].body).service_tier, 'flex')

  // First dispose keeps hook active while second ref remains; final dispose restores originals
  disposeA()
  assert.notEqual(target.fetch, origFetch)
  disposeB()
  assert.equal(target.fetch, origFetch)
  assert.equal(FakeWebSocket.prototype.send.name, 'send')
})

test('v018 orch/configure supports planner & executor speedMode on official GPT and rejects non-official routes', async () => {
  const f = makeFixture()
  try {
    // Initial state exposes speedModes on official GPT routes
    const s0 = await f.host.rpc('orch/state', { sessionId: f.session.id })
    assert.equal(s0.ok, true)
    assert.deepEqual(s0.value.controls.planner.speedModes, ['fast', 'ultrafast'])
    assert.equal(s0.value.controls.planner.speedMode, null)
    assert.deepEqual(s0.value.controls.executor.speedModes, ['fast', 'ultrafast'])

    // Configure planner to ultrafast and executor to fast
    const pRes = await f.host.rpc('orch/configure', { sessionId: f.session.id, role: 'planner', provider: 'openai', model: 'gpt-5.6-sol', speedMode: 'ultrafast' })
    assert.equal(pRes.ok, true)
    assert.equal(pRes.value.controls.planner.speedMode, 'ultrafast')

    const eRes = await f.host.rpc('orch/configure', { sessionId: f.session.id, role: 'executor', provider: 'openai', model: 'gpt-5.6-sol', speedMode: 'fast' })
    assert.equal(eRes.ok, true)
    assert.equal(eRes.value.controls.executor.speedMode, 'fast')

    // Single-model planner speedMode is detected by plannerSpeedMode & wrapped by planner pool middleware
    const middleware = createPlannerPool(f.ctx, f.host)
    let sawScope = null
    const { activeSpeedContext } = await import('../src/orch-speed.js')
    const stream = middleware({ sessionId: f.session.id, provider: 'openai', model: 'gpt-5.6-sol', signal: new AbortController().signal }, async function* () {
      sawScope = activeSpeedContext()
      yield { type: 'finish', reason: { kind: 'stop' } }
    })
    for await (const _ of stream) {}
    assert.equal(sawScope?.serviceTier, 'ultrafast')

    // Executor run receives speedMode
    let seenExecRequest = null
    const runResult = await f.host.run({
      args: { mode: 'consult', instruction: 'check speed' },
      toolContext: { agent: f.agent, signal: new AbortController().signal },
      context: f.ctx,
      runExecutor: async req => {
        seenExecRequest = req
        return { status: 'completed', text: 'ok', iterations: 1, toolCalls: 0, refs: [] }
      },
    })
    assert.equal(runResult.status, 'completed')
    assert.equal(seenExecRequest?.speedMode, 'fast')

    // Switch executor to non-official proxy route -> speedModes empty and configure rejected
    const sel = await f.host.rpc('orch/select', { sessionId: f.session.id, model: PROXY })
    assert.equal(sel.ok, true)
    assert.deepEqual(sel.value.controls.executor.speedModes, [])
    const bad = await f.host.rpc('orch/configure', { sessionId: f.session.id, role: 'executor', provider: 'apirouter', model: 'gpt-5.4', speedMode: 'fast' })
    assert.equal(bad.ok, false)
    assert.equal(bad.error.code, 'invalid-input')
  } finally {
    f.cleanup()
  }
})

test('v018 real-time token usageSeries merges planner & executor timestamps, supersedes attempts, and downsamples cleanly', async () => {
  const events = [
    { seq: 0, time: 1_000, type: 'assistant/attempt', data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 20 } } },
    { seq: 1, time: 1_050, type: 'assistant/message', data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200 } } },
    { seq: 2, time: 3_000, type: 'assistant/message', data: { turn: 2, step: 1, usage: { inputTokens: 400, outputTokens: 100 } } },
  ]
  const f = makeFixture({ events })
  try {
    // Record executor usage at t=2000 and t=4000 via store
    const db = openOrchStore(f.root, f.session.id)
    db.recordUsage('executor', { requestId: 'exec-1', at: 2_000, usage: { inputTokens: 300, outputTokens: 100, cacheReadTokens: 600 } })
    db.recordUsage('executor', { requestId: 'exec-2', at: 4_000, usage: { inputTokens: 200, outputTokens: 50 } })
    db.close()

    const s = await f.host.rpc('orch/state', { sessionId: f.session.id })
    assert.equal(s.ok, true)
    const series = s.value.usageSeries
    assert.equal(series.length, 4)
    // t=1050: planner superseded attempt -> 100+50+200 = 350
    assert.deepEqual(series[0], { at: 1_050, planner: 350, executor: 0, total: 350 })
    // t=2000: executor +1000
    assert.deepEqual(series[1], { at: 2_000, planner: 350, executor: 1000, total: 1350 })
    // t=3000: planner +500 -> 850
    assert.deepEqual(series[2], { at: 3_000, planner: 850, executor: 1000, total: 1850 })
    // t=4000: executor +250 -> 1250
    assert.deepEqual(series[3], { at: 4_000, planner: 850, executor: 1250, total: 2100 })

    // Downsampling preserves endpoints and respects maxPoints
    const many = Array.from({ length: 250 }, (_, i) => ({ role: i % 2 ? 'executor' : 'planner', at: 1000 + i * 10, tokens: 100 }))
    const capped = buildUsageSeries([], many, 50)
    assert.equal(capped.length, 50)
    assert.equal(capped[0].at, 1000)
    assert.equal(capped.at(-1).total, 25_000)
  } finally {
    f.cleanup()
  }
})

test('usageSeries aggregates executor samples across all named team members to match usage totals', async () => {
  const events = [
    { seq: 0, time: 1_000, type: 'assistant/message', data: { turn: 1, step: 1, usage: { inputTokens: 200, outputTokens: 50 } } },
  ]
  const f = makeFixture({ events })
  try {
    const mainDb = openOrchStore(f.root, f.session.id)
    mainDb.saveTeam({
      members: [
        { id: 'main', name: 'Alpha', createdAt: 100 },
        { id: 'slot-2', name: 'Beta', createdAt: 200 },
      ],
    })
    mainDb.recordUsage('executor', { requestId: 'main-exec-1', at: 2_000, usage: { inputTokens: 300, outputTokens: 100 } })
    mainDb.close()
    const { slotKey } = await import('../src/orch-team.js')
    const betaDb = openOrchStore(f.root, slotKey(f.session.id, 'slot-2'))
    betaDb.recordUsage('executor', { requestId: 'beta-exec-1', at: 3_000, usage: { inputTokens: 1500, outputTokens: 500 } })
    betaDb.close()

    const s = await f.host.rpc('orch/state', { sessionId: f.session.id })
    assert.equal(s.ok, true)
    const series = s.value.usageSeries
    assert.equal(series.length, 3)
    // t=1000 planner +250, t=2000 main executor +400, t=3000 beta executor +2000 -> total executor 2400
    assert.deepEqual(series.at(-1), { at: 3_000, planner: 250, executor: 2400, total: 2650 })
    const execTotal = s.value.usage.executor.uncachedInput + s.value.usage.executor.output
    assert.equal(series.at(-1).executor, execTotal)
  } finally {
    f.cleanup()
  }
})

test('v018 client.js loads cleanly into DSH module loader without syntax or registration errors', () => {
  const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let loaded = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) { loaded = spec },
      },
    },
    console,
    Intl,
    URL,
    Date,
    Set,
    Map,
    WeakMap,
    Symbol,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    JSON,
    Promise,
    Error,
    RegExp,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  vm.runInNewContext(src, sandbox, { filename: 'lib/client.js' })
  assert.equal(loaded?.id, 'dsh-orch-mode')
  const mod = loaded.factory(id => {
    if (id === 'react') return { useState: () => [null, () => {}], useEffect: () => {}, useMemo: fn => fn(), useRef: v => ({ current: v }), useSyncExternalStore: () => ({}) }
    if (id === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null, Fragment: Symbol('Fragment') }
    return {}
  })
  assert.equal(typeof mod.apply, 'function')
  assert.equal(mod.name, 'dsh-orch-mode')
})
