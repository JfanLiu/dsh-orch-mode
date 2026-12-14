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
  const ui = { useEffect() {}, useMemo: fn=>fn(), useState: initial=>[initial,()=>{}], useSyncExternalStore: (_, read) => read(), useRef: current => ({ current }) }
  const jsx = (type, props) => typeof type === 'function' ? type(props) : { type, ...props }
  loader.factory(id => id === 'react' ? ui : { jsx, jsxs: jsx }).apply({
    get: id => ({ sessions, connection })[id], effect() {},
    locale: { bind: ns => key => `${ns}:${key}` },
    slots: { inject: (_, run) => run(), register: (spec, Component) => slots.set(spec.name, { ...spec, Component }) },
  })
  const view = slots.get('conversation.view'), chats = []
  const props = view.inject('parent'), { board } = props.store
  const render = (overrides = {}) => view.Component({ ...props, t: k => k, useProjection: preset.getSnapshot,
    openChat: (...args) => chats.push(args), ...overrides })
  return { render, view, slots, chats, preset, session, generation, visibility, board, calls, timers, store: props.store,
    async fire() { assert.equal(timers.size, 1); await timers.keys().next().value() } }
}
function find(node, className) {
  if (!node?.type) return []
  return [...(node.className === className ? [node] : []), ...[node.children].flat(2).flatMap(child => find(child, className))]
}

test('native executor view owns the roster, shows tags on their member, opens the selected child', async () => {
  let rows = [main]
  const c = mount(() => ok(rows))
  assert.equal(c.view.id, 'dsh-orch-mode-board')
  assert.equal(c.view.label(), 'dsh-orch-mode:orchBoard')
  const lineage = c.slots.get('conversation.session.header.actions')
  assert.equal(lineage.Component(lineage.inject('parent')), null)
  assert.equal(c.slots.has('conversation.session.panel.section'), false)
  assert.equal(c.render({ available: false }).children[0], 'orchBoardHint')
  assert.equal(c.render().children[0], 'orchBoardLoading')
  const off = c.board.subscribe(() => {})
  await tick()
  assert.equal(find(c.render(), 'dshOrchBoardCard').length, 1)
  rows = [main, worker]
  await c.fire()
  const view = c.render(), [idle, card] = find(view, 'dshOrchBoardCard')
  assert.equal(find(view, 'dshOrchBoardDialog').length, 0)
  assert.equal(idle.disabled, true)
  assert.equal(find(idle, 'dshOrchTag').length, 0)
  assert.equal(card['data-executor'], 'worker')
  assert.equal(card.disabled, false)
  assert.equal(find(card, 'dshOrchIdentity')[0].children[1].children[0], worker.name)
  assert.equal(find(card, 'dshOrchAvatar')[0].children[0], worker.name)
  assert.equal(view['data-layout'], 'cards')
  const toggle = find(view, 'dshOrchLayoutToggle')
  assert.equal(toggle.length, 1)
  assert.equal(toggle[0]['aria-label'], 'orchRowsView')
  assert.doesNotThrow(() => toggle[0].onClick())
  assert.deepEqual(find(card, 'dshOrchTag').map(tag => [tag.children, tag['data-tone']]), [['前端', 'purple'], ['待复核', 'amber']])
  assert.equal(find(card, 'dshOrchStatus')[0].children[0], 'orchStatusCompleted')
  assert.equal(find(card, 'dshOrchFlag').length, 2)
  card.onClick()
  assert.deepEqual(c.chats, [['chat-B', '审查']])
  c.preset.set('other')
  assert.equal(c.render().children[0], 'orchBoardHint')
  off()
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
  assert.equal(find(c.render(), 'dshOrchBoardCard').length, 0)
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

test('idle planner: collapsed picker and board distinguish working, awaiting review, consumed and offline',async()=>{
  const running={...main,busy:true,childId:'chat-A'}
  let rows=[running]
  const c=mount(()=>{if(!rows)throw Error('offline');return ok(rows)})
  const off=c.board.subscribe(()=>{});await tick()
  const slot=c.slots.get('conversation.input.right')
  const t=k=>({orchWorkingCount:'工作中 {n}',orchReviewCount:'待验收 {n}'})[k]??k
  const seat=()=>slot.Component({...slot.inject('parent'),t,useProjection:c.preset.getSnapshot})
  const badge=()=>find(seat(),'dshOrchWorkSummary')[0]
  assert.equal(c.session.getSnapshot().running,false)
  assert.equal(find(seat(),'dshOrchSeatTrigger')[0]['aria-expanded'],false)
  assert.equal(badge().children[0],'orchWorkingSolo')
  assert.equal(badge().role,'status')
  assert.equal(find(c.render(),'dshOrchWorkSummary')[0]['data-phase'],'running')
  rows=[running,worker];await c.fire()
  assert.equal(badge().children[0],'工作中 1 · 待验收 1')
  rows=[worker];await c.fire();assert.equal(badge().children[0],'orchReviewSolo')
  rows=null;await c.fire();assert.equal(badge()['data-phase'],'offline')
  rows=[{...worker,unread:false}];await c.fire();assert.equal(badge(),undefined)
  c.preset.set('standard');assert.equal(seat(),null)
  off()
})

test('collapsed roster stops only the active child, never an offline or outdated snapshot',async()=>{
  const busy={...main,busy:true,childId:'chat-A'}
  let offline=false
  const c=mount(endpoint=>{
    if(endpoint.endsWith('/board') && offline) throw Error('offline')
    return ok([busy])
  })
  const close=c.store.subscribe(()=>{}),off=c.board.subscribe(()=>{})
  await tick()
  const payload={action:'stop',executor:'main',childId:'chat-A'}
  assert.equal(await c.store.team({...payload,childId:'chat-B'}),'stale')
  offline=true;await c.fire()
  assert.equal(await c.store.team(payload),'stale')
  offline=false;await c.fire()
  assert.equal(await c.store.team(payload),'ok')
  assert.deepEqual(c.calls.filter(x=>x.endpoint.endsWith('/chat')).map(x=>x.payload),[{action:'stop',sessionId:'parent',childId:'chat-A'}])
  off();close()
})

test('history loads separately, detects repeated dispatch even when the final labels stay identical',async()=>{
  let version=1
  const c=mount(()=>({ok:true,value:{enabled:true,executors:[{...worker,task:'检查表单'}],version,items:[]}}))
  const off=c.board.subscribe(()=>{})
  await tick()
  assert.equal(c.board.getSnapshot().version,1)
  assert.equal(c.board.getSnapshot().members[0].task,'检查表单')
  assert.equal(c.calls.length,1)
  version=3
  await c.fire()
  assert.equal(c.board.getSnapshot().version,3)
  await c.board.timeline('worker',15)
  assert.deepEqual(c.calls.at(-1).payload,{action:'timeline',sessionId:'parent',executor:'worker',before:15})
  off()
})
