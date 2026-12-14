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
    exports.test = { activityChildId, nativeLinks, chatEnter, DirectInput, OrchWorkCard,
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
  const single=elements(render([{...main,busy:true}]), 'button')
  await single.find(b=>b.props['aria-label']==='orchChatStop · 默认').props.onClick()
  assert.deepEqual(actions.pop(),{action:'stop',executor:main.id,childId:main.childId})
  assert.ok(!elements(render([{...main,unread:true}]),'button').some(b=>b.props['aria-label']==='orchChatStop · 默认'))
  const buttons = elements(render([main, second, third, { id: 'id-4', name: 'new' }]), 'button')
  const named = label => buttons.find(b => b.props['aria-label'] === label)
  assert.ok(!named('orchTeamRemove · 默认'))
  assert.ok(!named('orchTeamRemove · 修改'))
  assert.ok(named('orchTeamRemove · 检查'))
  assert.ok(named('orchTeamModel · 默认'))
  assert.ok(!buttons.some(b=>b.props['aria-haspopup']==='dialog'))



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

test('native links verify ownership and return via workspace, never a new window', async () => {
  const { apply, activityChildId } = client()
  assert.equal(activityChildId({ events: [{ kind: 'finish' }] }), undefined)
  assert.equal(activityChildId({ events: [{ kind: 'route', childId: 'run' }, { kind: 'meter' }] }), 'run')
  assert.equal(activityChildId({ events: [{ kind: 'finish', childId: 'old' }] }), 'old')
  assert.equal(activityChildId({ childId: 'bound', events: [] }), 'bound')
  const slots = new Map(), calls = []
  const address={parentSessionId:'parent',childSessionId:'child-A',mode:'one-shot'}, opened=[]
  const connection = { rpc: { call: async (...args) => { calls.push(args); return ok(address) } } }
  const sessions = { binding() {}, subagentAddress() {} }
  apply({
    get: k => ({ connection, sessions, uiWorkspace:{openSession:a=>opened.push(a)} })[k], effect() {},
    slots: { inject: (_, run) => run(), register: spec => slots.set(spec.name, spec) },
  })
  assert.equal(slots.has('shell.overlay'),false)
  const select=slots.get('conversation.composer').select
  const owner={session:{subagent:{address}}}
  const card = slots.get('conversation.chat.node').inject('parent')
  card.openChat(undefined)
  card.openChat('parent')
  assert.equal(select(owner),null)
  await card.openChat('child-A')
  assert.deepEqual(opened,[address])
  assert.equal(select({...owner,pendingInteraction:{}}),null)
  assert.deepEqual(calls[0].slice(0, 2), ['/api', 'dsh-orch-mode/orch/chat'])
  assert.deepEqual({ ...calls[0][2] }, { sessionId: 'parent', childId: 'child-A', action: 'open' })
  select(owner).back()
  assert.equal(opened[1],'parent')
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
  assert.equal(open.props['aria-haspopup'], undefined)
  open.props.onClick()
  assert.equal(selected, childId)
})
