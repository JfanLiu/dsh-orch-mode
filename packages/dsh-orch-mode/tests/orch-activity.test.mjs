import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import vm from 'node:vm'
import { openOrchStore } from '../src/orch-store.js'
import { createOrchHost } from '../src/orch-host.js'
import { registerOrchTransport } from '../src/index.js'

function temp(t, release) {
  const dir = mkdtempSync(join(tmpdir(), 'orch-activity-'))
  t.after(() => { release?.(); rmSync(dir, { recursive: true, force: true }) })
  return dir
}

// Load only the data transformations from the actual distributed module, not a
// second implementation of the reducer or a mock conversation renderer.
function cardModel(ui) {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let spec
  vm.runInNewContext(source.replace('exports.apply = apply;', 'exports.model = { OrchWorkCard, cardExcerpt, cardRows, cardView, callArgs, orchExchangeDefinition, cacheCoverage, orchUsageReading };'), {
    window: { __ModuleLoader__: { load: s => { spec = s } } },
  })
  const jsx = (type, props, key) => ({ type, props, key })
  return spec.factory(id => id === 'react' ? ui ?? {} : { jsx, jsxs: jsx }).model
}

test('B2 uses only public assignment metadata; tabs expose the actual dispatch, activity and final handoff', () => {
  let opened = null, log = { events: [], finish: { status:'completed', executorName:'Original', text:'First paragraph.\n\nFull evidence.', model:'provider/gemini-4-neon', calls:13 } }
  const { OrchWorkCard, callArgs, cardExcerpt } = cardModel({
    useState: v => v === null ? [opened, next => { opened = next }] : [v?.events ? log : v, () => {}],
    useMemo: fn => fn(), useRef: current => ({ current }), useEffect() {},
  })
  const data = { ...callArgs(JSON.stringify({ task:'  Validate P5  ', executor:'Older', instruction:'Assignment only', reasoning:'private' })),
    value: { status:'running', text:'DISPATCH_ONLY', task:'internal-call-id' } }
  const render = () => OrchWorkCard({ data, t:k=>k, store:{}, callId:'d1' })
  function nodes(node, check) {
    if (Array.isArray(node)) return Array.from(node).flatMap(x=>nodes(x, check))
    if (!node?.props) return []
    return [...(check(node) ? [node] : []), ...nodes(node.props.children, check)]
  }
  const byClass = name => nodes(render(), x=>x.props.className===name)[0]
  const tabs = () => nodes(render(), x=>x.props.role==='tab')
  const panel = () => nodes(render(), x=>x.props.role==='tabpanel' && !x.props.hidden)[0]
  assert.equal(data.task, 'Validate P5')
  assert.equal(data.reasoning, undefined)
  assert.equal(callArgs({ task: 'invalid\nprivate' }).task, '')
  assert.equal(callArgs({ task: 'x'.repeat(49) }).task, '')
  assert.equal(cardExcerpt('😀'.repeat(230)), '😀'.repeat(220)+'…')
  const collapsed = JSON.stringify(render())
  assert.match(collapsed, /Validate P5/);assert.match(collapsed, /Original/);assert.match(collapsed, /provider\/gemini-4-neon/)
  assert.doesNotMatch(collapsed, /Assignment only|DISPATCH_ONLY|internal-call-id|Full evidence/)
  byClass('dshOrchHead').props.onClick()
  assert.equal(tabs().length, 3);assert.equal(tabs()[0].props['aria-selected'], true)
  assert.match(JSON.stringify(panel()), /First paragraph/);assert.doesNotMatch(JSON.stringify(panel()), /Full evidence|DISPATCH_ONLY/)
  byClass('dshOrchRead dshOrchCardMore').props.onClick();assert.match(JSON.stringify(panel()), /Full evidence/)
  tabs()[2].props.onClick();assert.match(JSON.stringify(panel()), /Assignment only/)
  tabs()[0].props.onClick();assert.match(JSON.stringify(panel()), /Full evidence/)
  byClass('dshOrchHead').props.onClick();data.task='';assert.equal(byClass('dshOrchCardTask'), undefined)
  log = { events:[{ kind:'action', phase:'started', callId:'x', at:10 }] }
  byClass('dshOrchHead').props.onClick();assert.equal(tabs()[1].props['aria-selected'], true)
  log.events.push({kind:'action', phase:'failed', callId:'x', at:12, output:'failure detail'})
  log.finish = { status:'error', text:'public error' }
  assert.match(JSON.stringify(byClass('dshOrchWarning')), /failure detail/)
  assert.equal(tabs()[1].props['aria-selected'], true)
  log.finish = { status:'completed', text:'Recovered' };assert.equal(tabs().length, 0)
})

test('cache coverage distinguishes absent reports, explicit zero, duplicate usage and estimated context', async t => {
  const db = openOrchStore(temp(t), 'cache')
  try {
    const card = db.activity.begin('test', 'a')
    const usage = (requestId, usage) => {
      const event = { type: 'usage', operation: 'model', requestId, usage }
      card.record(event)
      db.record(event)
    }
    usage('1', undefined)
    card.record({ type: 'meter', contextWindow: 8192, contextTokens: 555 })
    usage('2', { inputTokens: 10, outputTokens: 20 })
    usage('3', { inputTokens: 50, outputTokens: 10, cacheReadTokens: 0 })
    usage('3', { inputTokens: 50, outputTokens: 10, cacheReadTokens: 0 })
    usage('4', { inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 10 })
    card.record({ type: 'meter', contextWindow: 8192, contextTokens: 999 })
    card.finish({ status: 'completed' })
    const meters = (await db.activity.read({ callId: 'test' })).events.filter(e => e.kind === 'meter')
    assert.equal(meters.length, 6)
    assert.equal(meters[1].contextEstimated, true)
    assert.equal(meters[2].cacheRatio, undefined)
    assert.equal(meters[3].cacheRatio, 0)
    const last = meters.at(-1)
    assert.equal(last.contextTokens, 50)
    assert.equal(last.contextEstimated, false)
    assert.equal(last.cacheRatio, 0.3)
    assert.equal(last.cacheSamples, 2)
    assert.equal(last.usageCalls, 4)
    const { orchUsageReading, cacheCoverage } = cardModel()
    const u = db.totals().executor
    const t = () => '{value} ({samples}/{calls})'
    assert.equal(cacheCoverage(orchUsageReading(u, 'en').cache, u.cacheSamples, u.calls, t), '30% (2/4)')
    assert.equal(cacheCoverage('—', 0, 4, t), '— (0/4)')
    assert.equal(cacheCoverage('0%', 4, 4, t), '0%')
  } finally { db.close() }
})

test('switch without live selection falls back to next delegation and retains the child/cursor', async t => {
  const session = { id: 's', header: { agentPreset: 'orchestrator' }, events: () => [], seq: 1 }
  const agent = { session, model: { current: () => ({ provider: 'local', model: 'a' }) } }
  const services = { sessions: new Map([['s', session]]), agents: new Map([['s', agent]]),
    llm: { listProviders: () => [{ id: 'local' }], listModels: async () => [{ id: 'a' }, { id: 'b' }] } }
  const host = createOrchHost({ ctx: { get: k => services[k] }, root: temp(t, () => host.dispose()) })
  const run = (callId, runExecutor) => host.run({ args: { mode: 'consult', instruction: 'continue' },
    toolContext: { callId, agent, signal: new AbortController().signal }, runExecutor })
  const result = { role: 'executor', status: 'completed', text: 'ok', toolCalls: 0, iterations: 1 }
  await run('a', async ({ store, bindExecutor }) => {
    store.setChild('child')
    store.setHuman(22)
    const unbind = bindExecutor({ model: { select() { throw Error('closing') } } })
    const payload = { role: 'executor', sessionId: 's', model: 'llm:local/b' }
    const switched = await host.rpc('orch/select', payload)
    assert.equal(switched.value.executorSwitch, 'delegation')
    assert.equal(switched.value.planner.model, 'a')
    assert.equal((await host.rpc('orch/select', { ...payload, confirmReset: true })).error.code, 'orch-busy')
    unbind()
    return result
  })
  await run('b', ({ model, store }) => {
    assert.equal(model, 'b')
    assert.equal(store.getChild(), 'child')
    assert.equal(store.getHuman(), 22)
    return result
  })
})

test('F3: private records are excluded and all action pairs survive paging, reset and reopen', async t => {
  let db
  const dir = temp(t, () => db?.close())
  const callId = 'work-1'
  db = openOrchStore(dir, 's1')
  const card = db.activity.begin(callId, 'model')
  card.record({ type: 'thought', text: 'PRIVATE' })
  card.record({ type: 'reasoning-delta', text: 'PRIVATE' })
  card.record({ type: 'usage', requestId: 'r1', operation: 'model', usage: { inputTokens: 12, outputTokens: 2, cacheReadTokens: 48 } })
  card.record({ type: 'meter', contextWindow: 120 })
  for (let i = 0; i < 81; ++i) {
    const common = { type: 'action', callId: String(i), label: 'compile', tool: 'bash', reasoning: 'PRIVATE' }
    card.record({ ...common, phase: 'started', input: 'echo password=secretWord' })
    card.record({ ...common, phase: i === 12 ? 'failed' : 'succeeded', output: `log ${i}` })
  }
  card.record({ type: 'compacted', replacedMessages: 22 })
  card.finish({ status: 'completed' })
  db.setChildSessionId('child')
  db.setHumanCursor(0)
  db.close()
  db = openOrchStore(dir, 's1')
  assert.equal(db.childSessionId(), 'child')
  assert.equal(db.humanCursor(), 0)
  db.select('route', true, db.revision(), { provider: 'dsh', model: 'm' })
  assert.equal(db.childSessionId(), null)
  assert.equal(db.humanCursor(), null)
  const events = []
  for (;;) {
    const page = await db.activity.read({ callId, after: events.at(-1)?.seq ?? 0 })
    assert.ok(page.events.length <= 64)
    events.push(...page.events)
    if (!page.more) break
  }
  assert.equal(events.length, 167)
  assert.equal(events.at(-1).calls, 81)
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE|secretWord/)
  const { rows, meter } = cardModel().cardRows(events)
  assert.equal(rows.length, 82)
  const { cardView } = cardModel()
  const opened = { mode: 'live', value: true }
  assert.deepEqual(Array.from(cardView(rows, true).shown, r => r.output), ['log 78', 'log 79', 'log 80'])
  assert.equal(cardView(rows, true, 'running', opened).shown.length, 82)
  assert.equal(cardView(rows, false, 'completed', opened).open, false)
  assert.equal(cardView(rows, false, 'completed', { mode: 'done', value: true }).open, true)
  assert.equal(cardView(rows, false, 'error', opened).open, true)
  assert.equal(rows[12].phase, 'failed')
  assert.match(rows[12].input, /redacted/)
  assert.equal(rows[12].output, 'log 12')
  assert.equal(meter.cacheRatio, 0.8)
  assert.equal(meter.contextTokens, 60)
  assert.equal(meter.contextWindow, 120)
  assert.equal(meter.tokens, 62)
  assert.deepEqual((await db.activity.read({ callId, summary: true })).events, [events.at(-1)])
})

test('F3: subscribe before start, cursor wakeup, abort, close and scope-checked output pages', async t => {
  const db = openOrchStore(temp(t), 's')
  const { activity } = db, callId = 'work'
  const seen = activity.read({ callId, follow: true })
  const card = activity.begin(callId, 'model')
  const first = await seen
  assert.equal(first.events[0].kind, 'start')
  const after = first.events[0].seq
  const pending = activity.read({ callId, after, follow: true })
  const body = 'one two three '.repeat(3000) + '😀'
  const ref = db.record({ type: 'evidence', source: 'operator', text: body, runId: callId })
  card.record({ type: 'action', callId: 'tool', phase: 'failed', label: 'build', output: 'error', ref })
  const next = await pending
  assert.equal(next.events.length, 1)
  const detail = next.events[0].seq
  const p = await activity.read({ callId, detail })
  assert.equal(p.text + (await activity.read({ callId, detail, offset: p.next })).text, body)
  await assert.rejects(activity.read({ callId: 'other', detail }), /Invalid/)
  await assert.rejects(activity.read({ callId, after: -1 }), /Invalid/)
  const controller = new AbortController()
  const cancel = activity.read({ callId, after: detail, follow: true }, controller.signal)
  controller.abort()
  await assert.rejects(cancel, { name: 'AbortError' })
  const stopped = activity.read({ callId, after: detail, follow: true })
  card.finish({ status: 'error', text: 'failed' })
  assert.equal((await stopped).active, false)
  const waiting = activity.read({ callId: 'next', follow: true })
  db.close()
  await assert.rejects(waiting, /closed/)
})

test('F3: host bridges executor store records through exact DSH owner route and rejects unrelated sessions', async t => {
  const session = { id: 's', header: { agentPreset: 'orchestrator' }, events: () => [], seq: 1 }
  const agent = { session, model: { current: () => ({ provider: 'local', model: 'm' }) } }
  const services = { sessions: new Map([['s', session]]), agents: new Map([['s', agent]]),
    llm: { listProviders: () => [{ id: 'local' }], listModels: async () => [{ id: 'm' }] } }
  let host
  host = createOrchHost({ ctx: { get: k => services[k] }, root: temp(t, () => host?.dispose()) })
  const routes = new Map()
  const dispose = registerOrchTransport({ fetch: { register(route) {
    routes.set(route.path, route); return () => routes.delete(route.path)
  } } }, host.rpc)
  const method = 'dsh-orch-mode/orch/activity', path = '/api/' + method
  const route = routes.get(path)
  assert.deepEqual(route.methods, ['POST'])
  const req = (sessionId, m = method) => route.fetch(new Request('https://test.invalid' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: 'r', method: m, payload: { sessionId, callId: 'c' } }),
  }))
  assert.equal((await req('s', 'other')).status, 400)
  assert.equal((await (await req('other')).json()).result.ok, false)
  const result = await host.run({ args: { mode: 'consult', instruction: 'old form' }, toolContext: { callId: 'c', agent, signal: new AbortController().signal },
    runExecutor({ store }) {
      assert.equal(store.getHuman(), -1)
      store.record({ type: 'thought', text: 'PRIVATE' })
      store.record({ type: 'action', phase: 'started', callId: 'a', tool: 'bash', input: 'ls' })
      store.record({ type: 'action', phase: 'succeeded', callId: 'a', tool: 'bash', output: 'file' })
      return { role: 'executor', status: 'completed', text: 'ok', toolCalls: 1 }
    } })
  assert.equal(result.process.length, 1)
  const response = await (await req('s')).json()
  assert.equal(response.rpcId, 'r')
  assert.doesNotMatch(JSON.stringify(response), /PRIVATE/)
  assert.deepEqual(response.result.value.events.map(e => e.kind), ['start', 'route', 'action', 'action', 'finish'])
  await dispose()
  assert.equal(routes.size, 0)
})

test('F3: stable exchange identity, old arguments, new message arguments and fallback', () => {
  const { callArgs, orchExchangeDefinition, cardRows } = cardModel()
  assert.equal(orchExchangeDefinition.kind, 'dsh-orch-mode-exchange')
  assert.equal(orchExchangeDefinition.match({ type: 'tool/call', data: { name: 'orch_work', callId: 'c' } }).id, 'c')
  assert.equal(callArgs('{"instruction":"old"}').instruction, 'old')
  assert.equal(callArgs('{"message":"new"}').instruction, 'new')
  assert.equal(cardRows([], [{ action: 'ls', status: 'failed' }]).rows[0].phase, 'failed')
})
