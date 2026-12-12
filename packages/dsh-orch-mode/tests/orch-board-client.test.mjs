import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))
const ok = executors => ({ ok: true, value: { enabled: true, executors } })
const main = { id: 'main', name: '默认', status: 'idle' }
const worker = { id: 'worker', name: '审查', childId: 'chat-B', model: 'nova', status: 'completed',
  tags: [{ text: '前端', color: 'purple' }, { text: '待复核', color: 'amber' }], unread: true, intervened: true }

function signal(value) {
  const listeners = new Set()
  return { getSnapshot: () => value, listeners,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    set(next) { value = next; for (const fn of listeners) fn() } }
}
function mount(respond) {
  const timers = new Map(), slots = new Map(), calls = []
  const preset = signal('orchestrator'), generation = signal(1), visibility = signal('visible')
  const session = { ...signal({ running: false }), projections: { faceOf: k => k === 'agentPreset' ? preset : signal(null) } }
  const binding = { session, sessionId: 'parent' }
  const sessions = { binding: () => binding, subagentAddress() {} }
  const connection = { generation, rpc: { call: (_, endpoint, payload, abort) => {
    calls.push({ endpoint, payload: { ...payload }, abort })
    return respond(endpoint)
  } } }
  const document = { get visibilityState() { return visibility.getSnapshot() },
    addEventListener: (_, fn) => visibility.listeners.add(fn), removeEventListener: (_, fn) => visibility.listeners.delete(fn) }
  let loader
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: spec => { loader = spec } } }, document, AbortController,
    setTimeout(fn, ms) { timers.set(fn, ms); return fn }, clearTimeout(fn) { timers.delete(fn) } })
  const ui = { useSyncExternalStore: (_, read) => read(), useRef: current => ({ current }) }
  const jsx = (type, props) => typeof type === 'function' ? type(props) : { type, ...props }
  loader.factory(id => id === 'react' ? ui : { jsx, jsxs: jsx }).apply({
    get: id => ({ sessions, connection })[id], effect() {},
    slots: { inject: (_, run) => run(), register: (spec, Component) => slots.set(spec.name, { ...spec, Component }) },
  })
  const header = slots.get('conversation.session.header.actions')
  const props = header.inject('parent'), { board } = props.store
  const render = () => header.Component({ ...props, t: k => k })
  const { chat } = slots.get('shell.overlay').inject()
  return { render, chat, preset, session, generation, visibility, board, calls, timers, store: props.store,
    async fire() { assert.equal(timers.size, 1); await timers.keys().next().value() } }
}
function find(node, className) {
  if (!node?.type) return []
  return [...(node.className === className ? [node] : []), ...[node.children].flat(2).flatMap(child => find(child, className))]
}

test('header hides unused primary, displays attached tags and separate system status, opens the selected chat', async () => {
  let rows = [main]
  const c = mount(() => ok(rows))
  const off = c.board.subscribe(() => {})
  await tick()
  assert.equal(c.render(), null)
  rows = [{ ...main, tags: worker.tags }]
  await c.fire()
  assert.equal(find(c.render(), 'dshOrchChip').length, 1)
  rows = [main, worker]
  await c.fire()
  const view = c.render(), [idle, chip] = find(view, 'dshOrchChip')
  assert.equal(idle.disabled, true)
  assert.equal(chip['data-executor'], 'worker')
  assert.deepEqual(find(chip, 'dshOrchTag').map(tag => [tag.children, tag['data-tone']]), [['前端', 'purple'], ['待复核', 'amber']])
  assert.equal(find(chip, 'dshOrchStatus')[0].children[0], 'orchStatusCompleted')
  assert.equal(find(chip, 'dshOrchFlag').length, 2)
  const dialog = find(view, 'dshOrchBoardDialog')[0]
  dialog.ref.current = { showModal() { this.open = true }, close() { this.open = false } }
  find(view, 'dshOrchBoardToggle')[0].onClick()
  assert.equal(dialog.ref.current.open, true)
  find(dialog, 'dshOrchBoardCard')[1].onClick()
  assert.equal(dialog.ref.current.open, false)
  const stop = c.chat.getSnapshot().timeline.subscribe(() => {})
  await tick()
  assert.deepEqual(c.calls.at(-1).payload, { sessionId: 'parent', childId: 'chat-B', action: 'history' })
  stop(); c.chat.close(); off()
})

test('shared polling is board-only, single-flight, abortable and scoped to visible Orchestrator sessions', async () => {
  const pending = []
  const c = mount(() => new Promise(resolve => pending.push(resolve)))
  c.preset.set('other')
  const off = c.board.subscribe(() => {}), off2 = c.board.subscribe(() => {})
  assert.equal(c.calls.length, 0)
  c.preset.set('orchestrator')
  c.session.set({ running: true })
  assert.equal(c.calls.length, 1)
  assert.equal(c.timers.size, 0)
  c.visibility.set('hidden')
  assert.equal(c.calls[0].abort.aborted, true)
  c.visibility.set('visible')
  pending[1](ok([worker])); await tick()
  pending[0](ok([main])); await tick()
  assert.equal(c.board.getSnapshot().members[0].id, 'worker')
  assert.equal([...c.timers.values()][0], 1500)
  c.generation.set(null)
  assert.equal(c.timers.size, 0)
  c.generation.set(2)
  off(); assert.equal(c.calls[2].abort.aborted, false)
  off2(); assert.equal(c.calls[2].abort.aborted, true)
  pending[2](ok([worker])); await tick()
  assert.equal(c.render(), null)
  assert.equal(c.timers.size, 0)
  for (const s of [c.visibility, c.preset, c.session, c.generation]) assert.equal(s.listeners.size, 0)
  for (const { endpoint, payload } of c.calls) {
    assert.equal(endpoint, 'dsh-orch-mode/orch/board')
    assert.deepEqual(payload, { sessionId: 'parent' })
  }
})

test('transient failures preserve the last board and never poison the menu; updates retain per-model details', async () => {
  let result = ok([{ ...worker, busy: true, status: 'error' }])
  const c = mount(endpoint => {
    if (endpoint.endsWith('/state')) return ok([{ ...worker, usage: { output: 15 } }])
    if (!result) throw Error('offline')
    return result
  })
  const close = c.store.subscribe(() => {}), off = c.board.subscribe(() => {})
  await tick()
  assert.equal(c.store.getSnapshot().executors[0].status, 'running')
  result = null
  await c.fire()
  assert.equal(c.board.getSnapshot().stale, true)
  assert.equal(c.store.getSnapshot().error, false)
  result = ok([null, { ...worker, status: 'interrupted', tags: [null, { text: 3 }, { text: 'x', color: 'invalid' }] }])
  await c.fire()
  assert.equal(c.board.getSnapshot().stale, false)
  assert.equal(find(c.render(), 'dshOrchTag')[0]['data-tone'], 'gray')
  const [latest] = c.store.getSnapshot().executors
  assert.equal(latest.usage.output, 15)
  assert.equal(latest.status, 'interrupted')
  assert.equal(c.calls.filter(call => call.endpoint.endsWith('/state')).length, 1)
  off(); close()
})
