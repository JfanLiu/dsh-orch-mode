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
function cardModel() {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let spec
  vm.runInNewContext(source.replace('exports.apply = apply;', 'exports.model = { cardRows, cardView, callArgs, orchExchangeDefinition };'), {
    window: { __ModuleLoader__: { load: s => { spec = s } } },
  })
  return spec.factory(() => ({})).model
}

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
