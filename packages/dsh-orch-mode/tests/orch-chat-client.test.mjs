import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

// Execute the shipped loader in isolation. There is no DSH service, browser,
// external dependency or chat data involved in these tests.
function client() {
  const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let spec
  const timers = new Set()
  const ui = {
    useRef: current => ({ current }), useState: v => [v, () => {}],
    useLayoutEffect() {}, useEffect() {}, useSyncExternalStore: (_, get) => get(),
  }
  const jsx = (type, props, key) => {
    if (type === 'input') assert.ok(props.children == null, 'React #137: input must not receive children, even []')
    return { type, props, key }
  }
  vm.runInNewContext(src.replace('exports.apply = apply;', `exports.apply = apply;
    exports.test = { activityChildId, createChatLayer, chatEnter, ExecutorChat, OrchWorkCard,
      createOrchSession, TeamRoster, TeamEditor, showTeam, teamPayload, teamEfforts };`), {
    window: { __ModuleLoader__: { load(s) { spec = s } } },
    setTimeout(fn) { timers.add(fn); return fn }, clearTimeout(fn) { timers.delete(fn) },
    AbortController,
  })
  const mod = spec.factory(id => id === 'react' ? ui : { jsx, jsxs: jsx })
  return { ...mod.test, apply: mod.apply, timers, ui }
}
test('add and rename render void inputs without React #137', () => {
  const { TeamEditor } = client()
  for (const action of ['add','rename']) {
    const view = TeamEditor({ action, member: action === 'rename' ? { name: 'Blue' } : undefined, models: [], t: key => key })
    assert.equal(view.props.children.filter(c => c?.type === 'input').length, action === 'add' ? 2 : 1)
  }
})
const ok = value => ({ ok: true, value })
const answer = (seq, text = `m${seq}`) => ({ seq, role: 'assistant', text })
const history = (messages, data = {}) => ok({ messages, busy: false, ...data })
const tick = () => new Promise(resolve => setImmediate(resolve))

const main = { id: 'main', name: '默认', childId: 'child-main', model: 'Model', selection: 'llm:test:m' }
const second = { ...main, id: 'id-2', name: '检查', childId: 'child-2', duty: '检查提交' }
const third = { ...main, id: 'id-3', name: '修改', childId: 'child-3', busy: true }

test('default roster is hidden; only explicit add, never activation; team actions and confirmations use per-member identity', async () => {
  const { showTeam, TeamRoster, TeamEditor } = client()
  assert.equal(showTeam([]), false)
  assert.equal(showTeam([main]), false)
  assert.equal(showTeam([{ ...main, name: 'Custom' }]), true)
  assert.equal(showTeam([main, second]), true)
  const actions = [], chats = []
  const render = executors => TeamRoster({ state: { executors, models: [], controls: {} }, t: k => k,
    openChat: (...args) => chats.push(args), store: { team: payload => { actions.push({ ...payload }); return 'ok' } } })
  const simple = elements(render([main]), 'button')
  assert.equal(simple.length, 1)
  assert.match(simple[0].props.children[0], /orchTeamAdd/)
  const buttons = elements(render([main, second, third, { id: 'id-4', name: 'new' }]), 'button')
  const named = label => buttons.find(b => b.props['aria-label'] === label)
  assert.ok(!named('orchTeamRemove · 默认'))
  assert.ok(!named('orchTeamRemove · 修改'))
  assert.ok(named('orchTeamRemove · 检查'))
  assert.ok(named('orchTeamModel · 默认'))
  const links = buttons.filter(b => b.props['aria-haspopup'] === 'dialog')
  assert.equal(links[3].props.disabled, true)
  links[1].props.onClick()
  assert.deepEqual(chats, [['child-2', '检查']])
  named('orchTeamRemove · 检查').props.onClick()
  assert.equal(actions.length, 0)
  const confirmation = TeamEditor({ action: 'remove', member: second, t: k => k, models: [], onSave: p => actions.push({ ...p }) })
  elements(confirmation, 'button').at(-1).props.onClick()
  await named('orchChatStop · 修改').props.onClick()
  assert.deepEqual(actions, [{ action: 'remove', executor: second.id }, { action: 'stop', executor: third.id, childId: third.childId }])
})

test('roster persistence is bound to the parent; model, effort, rename, add and stop are explicit single-target operations', async () => {
  const { createOrchSession, teamPayload, teamEfforts } = client()
  const state = { enabled: true, executors: [main, second, third], models: [], childId: main.childId }
  const calls = []
  const rpc = async (endpoint, p) => {
    calls.push([endpoint, { ...p }])
    if (endpoint === 'orch/chat') return ok({ busy: false })
    if (endpoint === 'orch/team') {
      if (p.action === 'add') state.executors = [...state.executors, { name: p.name, id: 'fresh' }]
      if (p.action === 'remove') state.executors = state.executors.filter(m => m.id !== p.executor)
      if (p.action === 'select') state.executors = state.executors.map(m => m.id === p.executor ? { ...m, selection: p.model } : m)
      if (p.action === 'rename') state.executors = state.executors.map(m => m.id === p.executor ? { ...m, name: p.name } : m)
    }
    return ok(state)
  }
  const subscribe = () => () => {}
  const session = { getSnapshot: () => ({}), subscribe, projections: { faceOf: () => ({ subscribe, getSnapshot: () => 'orchestrator' }) } }
  const store = createOrchSession(rpc, { sessionId: 'p', session })
  const off = store.subscribe(() => {})
  await tick()
  assert.equal(store.getSnapshot().executors.length, 3)
  assert.equal(await store.team(teamPayload('remove', main)), 'busy')
  assert.equal(await store.team(teamPayload('remove', third)), 'busy')
  assert.equal(await store.team(teamPayload('stop', { ...third, childId: 'mismatch' })), 'stale')
  assert.equal(await store.team(teamPayload('add', null, { name: '  添加 ', duty: '测试', model: 'llm:test:m' })), 'ok')
  assert.equal(await store.team(teamPayload('rename', second, { name: '核实' })), 'ok')
  assert.equal(await store.team(teamPayload('select', second, { model: 'llm:test:m2', effort: 'high' })), 'ok')
  assert.equal(store.getSnapshot().executors[0].selection, main.selection)
  assert.equal(await store.team(teamPayload('stop', third)), 'ok')
  await tick()
  assert.equal(await store.team(teamPayload('remove', second)), 'ok')
  assert.deepEqual(calls.filter(([k]) => k !== 'orch/state'), [
    ['orch/team', { action: 'add', sessionId: 'p', name: '添加', duty: '测试', model: 'llm:test:m' }],
    ['orch/team', { action: 'rename', sessionId: 'p', executor: second.id, name: '核实' }],
    ['orch/team', { action: 'select', sessionId: 'p', executor: second.id, model: 'llm:test:m2', reasoningEffort: 'high' }],
    ['orch/chat', { action: 'stop', sessionId: 'p', childId: third.childId }],
    ['orch/team', { action: 'remove', sessionId: 'p', executor: second.id }],
  ])
  assert.equal(teamPayload('select', second, { model: 'm', effort: '' }).reasoningEffort, null)
  assert.deepEqual(Array.from(teamEfforts({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }), e => e.id), ['low', 'high'])
  off()
})
function elements(element, type) {
  if (!element?.props) return []
  return [...(element.type === type ? [element] : []), ...[element.props.children].flat(2).flatMap(item => elements(item, type))]
}

test('cards use only the run binding; opening uses the actual chat endpoint and closing detaches the view', async () => {
  const { apply, activityChildId } = client()
  assert.equal(activityChildId({ events: [{ kind: 'finish' }] }), undefined)
  assert.equal(activityChildId({ events: [{ kind: 'route', childId: 'run' }, { kind: 'meter' }] }), 'run')
  assert.equal(activityChildId({ events: [{ kind: 'finish', childId: 'old' }] }), 'old')
  assert.equal(activityChildId({ childId: 'bound', events: [] }), 'bound')
  const slots = new Map(), calls = []
  const connection = { rpc: { call: async (...args) => { calls.push(args); return history([]) } } }
  const sessions = { binding() {}, subagentAddress() {} }
  apply({
    get: k => ({ connection, sessions })[k], effect() {},
    slots: { inject: (_, run) => run(), register: spec => slots.set(spec.name, spec) },
  })
  const { chat } = slots.get('shell.overlay').inject()
  const card = slots.get('conversation.chat.node').inject('parent')
  card.openChat(undefined)
  card.openChat('parent')
  assert.equal(chat.getSnapshot(), null)
  card.openChat('child-A')
  const off = chat.getSnapshot().timeline.subscribe(() => {})
  await tick()
  assert.deepEqual(calls[0].slice(0, 2), ['/api', 'dsh-orch-mode/orch/chat'])
  assert.deepEqual({ ...calls[0][2] }, { sessionId: 'parent', childId: 'child-A', action: 'history' })
  off(); chat.close()
  assert.equal(chat.getSnapshot(), null)
  assert.equal(calls.length, 1, 'returning is not a stop request')
})

test('a collapsed card opens the recorded child, never the selected child on older activity without a binding', () => {
  const { ui, OrchWorkCard } = client()
  let childId, selected
  ui.useState = initial => [initial?.events ? { events: [], childId } : initial, () => {}]
  ui.useMemo = fn => fn()
  ui.useEffect = () => {}
  const card = () => OrchWorkCard({
    data: { value: { status: 'completed' } }, t: key => key, callId: 'work_6',
    store: { getSnapshot: () => ({ childId: 'wrong-current-selection' }) }, openChat: id => { selected = id },
  })
  assert.equal(elements(card(), 'button').length, 1)
  childId = 'older-child'
  const [expand, open] = elements(card(), 'button')
  assert.equal(expand.props['aria-expanded'], false)
  assert.equal(open.props['aria-haspopup'], 'dialog')
  open.props.onClick()
  assert.equal(selected, childId)
})

test('new and old history pages deduplicate by seq, keep their oldest cursor and recover a disconnected gap', async () => {
  const { createChatLayer } = client()
  const pages = [history([answer(8), answer(9)], { before: 8 }),
    history([answer(3), answer(8)], { before: 3 }),
    history([answer(9, 'corrected'), answer(10)], { before: 9 }),
    history([answer(100)], { before: 100 })]
  const req = []
  const layer = createChatLayer(async (_, payload) => { req.push(payload); return pages.shift() })
  layer.open('p', 'child')
  const { timeline } = layer.getSnapshot()
  const off = timeline.subscribe(() => {})
  await tick()
  await timeline.earlier()
  assert.equal(req[1].before, 8)
  await timeline.refresh()
  assert.deepEqual(Array.from(timeline.getSnapshot().messages, m => m.text), ['m3', 'm8', 'corrected', 'm10'])
  assert.equal(timeline.getSnapshot().before, 3)
  await timeline.refresh()
  assert.equal(timeline.getSnapshot().before, 100)
  off()
})

test('single-flight send/stop, preserving multiline input and polling only while busy; cancelled stale reads cannot overwrite a send', async () => {
  const { createChatLayer, timers, chatEnter } = client()
  assert.equal(chatEnter({ key: 'Enter' }), true)
  for (const e of [{ shiftKey: true }, { nativeEvent: { isComposing: true } }, { keyCode: 229 }]) {
    assert.equal(chatEnter({ key: 'Enter', ...e }), false)
  }
  const sent = [], delayed = Promise.withResolvers()
  let busy = false
  const layer = createChatLayer(async (_, payload, signal) => {
    sent.push({ ...payload, signal })
    if (sent.length === 2) return delayed.promise
    if (payload.action === 'history') return history([answer(1)], { busy, live: busy ? 'progress' : undefined })
    busy = payload.action === 'send'
    return ok({ busy })
  })
  layer.open('planner', 'target')
  const { timeline } = layer.getSnapshot()
  const off = timeline.subscribe(() => {})
  await tick()
  const stale = timeline.refresh()
  const draft = '中文\n   indented\n' + 'a'.repeat(32000)
  assert.equal(await timeline.act('send', ' '), false)
  assert.equal(await timeline.act('send', 'a'.repeat(64001)), false)
  const first = timeline.act('send', draft)
  assert.equal(await timeline.act('send', draft), false)
  assert.equal(await first, true)
  assert.ok(sent[1].signal.aborted)
  delayed.resolve(history([], { busy: false }))
  await stale
  assert.equal(timeline.getSnapshot().live, 'progress')
  assert.equal(timers.size, 1)
  assert.equal(await timeline.act('send', 'while running'), false)
  assert.equal(await timeline.act('stop'), true)
  await tick()
  assert.equal(timers.size, 0)
  assert.equal(timeline.getSnapshot().busy, false)
  assert.equal(sent[2].text, draft)
  assert.ok(sent.every(item => item.sessionId === 'planner' && item.childId === 'target'))
  assert.deepEqual(sent.map(item => item.action), ['history', 'history', 'send', 'history', 'stop', 'history'])
  off()
})

test('archived transcript renders public text, has a return route but offers no composer or mutations', async () => {
  const { createChatLayer, ExecutorChat } = client()
  const layer = createChatLayer(async () => history([answer(1, '<div>\nhello')], { archived: true }))
  layer.open('p', 'old')
  const { timeline } = layer.getSnapshot()
  const off = timeline.subscribe(() => {})
  await tick()
  const dialog = ExecutorChat({ timeline, t: k => k, close: layer.close })
  assert.equal(dialog.type, 'dialog')
  assert.equal(elements(dialog, 'textarea').length, 0)
  assert.equal(elements(dialog, 'article')[0].props.children[1].props.children[0], '<div>\nhello')
  assert.equal(await timeline.act('send', 'no'), false)
  assert.equal(await timeline.act('stop'), false)
  elements(dialog, 'button')[0].props.onClick()
  assert.equal(layer.getSnapshot(), null)
  off()
})

test('an ambiguous write is never retried; reconnect retries history only and unmount releases all listeners', async () => {
  const { createChatLayer, timers } = client()
  let notify, online = true
  const generation = { getSnapshot: () => online, subscribe(fn) { notify = fn; return () => { notify = null } } }
  const calls = []
  const layer = createChatLayer(async (_, { action }) => {
    calls.push(action)
    if (action === 'send') throw Error('transport')
    return history([], { busy: calls.length > 1 })
  }, generation)
  layer.open('p', 'child')
  const { timeline } = layer.getSnapshot()
  const off = timeline.subscribe(() => {})
  await tick()
  assert.equal(await timeline.act('send', 'hello'), false)
  await tick()
  assert.equal(timeline.getSnapshot().actionError, 'transport')
  online = false; await notify()
  assert.equal(timers.size, 0)
  assert.equal(await timeline.act('stop'), false)
  online = true; await notify()
  assert.deepEqual(calls, ['history', 'send', 'history', 'history'])
  assert.equal(timers.size, 1)
  off()
  assert.equal(notify, null)
  assert.equal(timers.size, 0)
})
