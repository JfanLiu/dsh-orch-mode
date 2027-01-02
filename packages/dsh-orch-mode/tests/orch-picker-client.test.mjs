import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
test('three menus isolate planner selection, child chat, stop and session settings', async () => {
  let loader, cursor = 0
  const hooks = [], calls = []
  const ui = {
    useEffect() {}, useRef: current => ({current}), useMemo: fn => fn(), useSyncExternalStore: (_,get) => get(),
    useState(initial) {
      const i=cursor++
      if (!(i in hooks)) hooks[i]=initial
      return [hooks[i],v=>{ hooks[i]=typeof v==='function'?v(hooks[i]):v }]
    },
  }
  const jsx = (type,props) => type.name==='TeamRoster' ? type(props) : {...props,type}
  vm.runInNewContext(source.replace('exports.apply = apply;', 'exports.Seat = OrchModelCapsule; exports.apply = apply;'), {
    window:{__ModuleLoader__:{load(s){loader=s}}},
  })
  const { Seat }=loader.factory(id=>id==='react'?ui:{jsx,jsxs:jsx})
  const state={enabled:true, models:models.map(m=>({...m,roles:['executor']})), controls:{planner:controls}, planner:controls,
    executors:[{id:'main',name:'A',model:'Orion',childId:'one'},{id:'worker',name:'B',model:'Plain',childId:'two',busy:true}]}
  const store={getSnapshot:()=>state, selectPlanner:p=>calls.push({...p}) && 'ok', team:p=>calls.push({...p}) && 'ok'}
  function nodes(n){return n?.type?[n,...[n.children].flat(4).flatMap(nodes)]:[]}
  function render(){
    cursor=0
    return nodes(Seat({composer:{forSession:()=>store}, t:k=>k, sessionId:'parent', openChat:(...args)=>calls.push(args)}))
  }
  const trigger=id=>render().find(n=>n.type==='button' && n['data-menu']===id).onClick()
  assert.equal(render().filter(n=>n.className==='dshOrchSeatTrigger').length,3)
  trigger('planner')
  assert.ok(!render().some(n=>n.className==='dshOrchMember'))
  render().find(n=>n.type==='input').onChange({target:{value:'cloud two'}})
  const opts=render().filter(n=>n.className==='dshOrchSeatOption')
  assert.equal(opts.length,1)
  await opts[0].onClick()
  assert.equal(calls.pop().provider,'b')
  trigger('executor')
  assert.equal(render().filter(n=>n.className==='dshOrchMember').length,2)
  await render().find(n=>n['data-action']==='stop').onClick()
  assert.deepEqual(calls.pop(),{action:'stop',childId:'two',executor:'worker'})
  render().filter(n=>n['data-action']==='chat')[1].onClick()
  assert.deepEqual(calls.pop(),['two','B'])
  assert.ok(!render().some(n=>n.className==='dshOrchSeatPopover'))
  trigger('settings')
  assert.equal(render().filter(n=>n.type.name==='OrchPoolEditor').length,2)
  assert.ok(render().some(n=>n.className==='dshOrchSeatStats'))
  assert.ok(!render().some(n=>n.className==='dshOrchMember'))
})

const models = [
  { id: 'llm:a/orion', provider: 'a', providerName: 'Cloud One', name: 'Orion', model: 'orion' },
  { id: 'llm:b/orion', provider: 'b', providerName: 'Cloud Two', name: 'Orion', model: 'orion' },
  { id: 'llm:c/plain', provider: 'c', providerName: 'Offline', name: 'Plain', model: 'plain' },
]
const groups = [{ id: 'b', models: [{ id: 'orion', reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }] } }] }]
const controls = { provider: 'a', model: 'orion', efforts: ['low'], effortNames: { low: 'Low' } }

// Run the shipping loader with persistent hooks keyed by component, without a DOM or service.
function mount(member) {
  const saved = [], state = new Map()
  let loader, scope, cursor
  const ui = {
    useState(initial) {
      const key = `${scope}:${cursor++}`
      if (!state.has(key)) state.set(key, initial)
      return [state.get(key), next => state.set(key, next)]
    },
    useEffect() {}, useRef: current => ({ current }),
  }
  const jsx = (type, props, key) => {
    if (type === 'input') assert.equal(props.children, undefined)
    if (typeof type !== 'function') return { type, ...props }
    const parent = [scope, cursor]
    scope = key; cursor = 0
    const tree = type(props)
    ;[scope, cursor] = parent
    return tree
  }
  vm.runInNewContext(source.replace('exports.apply = apply;', 'exports.Editor = TeamEditor; exports.apply = apply;'), {
    window: { __ModuleLoader__: { load(s) { loader = s } } },
  })
  const { Editor } = loader.factory(id => id === 'react' ? ui : { jsx, jsxs: jsx })
  function render() {
    scope = 'editor'; cursor = 0
    return Editor({ member, models, groups, controls, primary: models[0].id, t: k => k,
      action: member ? 'select' : 'add', onSave: payload => saved.push({ ...payload }) })
  }
  function nodes(node) {
    return node?.type ? [node, ...[node.children].flat(3).flatMap(nodes)] : []
  }
  const controlsOf = kind => nodes(nodes(render()).find(n => n['data-picker'] === kind))
  const options = kind => controlsOf(kind).filter(n => n.className === 'dshOrchSeatOption')
  const toggle = kind => controlsOf(kind).find(n => n.className === 'dshOrchSeatRow').onClick()
  const type = (label, value) => nodes(render()).find(n => n['aria-label'] === label).onChange({ target: { value } })
  const confirm = () => {
    const save = nodes(render()).filter(n => n.className === 'dshOrchButton').at(-1)
    assert.ok(!save.disabled); save.onClick()
  }
  assert.equal(nodes(render()).some(n => n.type === 'select'), false)
  return { saved, controlsOf, options, toggle, type, confirm }
}

test('add: search by provider, choose same-name model and its own effort, submit only on confirm', () => {
  const c = mount()
  c.type('orchTeamName', ' Review ')
  c.toggle('model')
  assert.equal(c.options('model')[0]['aria-pressed'], true)
  c.type('modelSearch', 'cloud TWO')
  assert.equal(c.options('model').length, 1)
  assert.equal(c.options('model')[0].children[1].children[0], 'Cloud Two')
  c.options('model')[0].onClick()
  c.toggle('effort')
  assert.deepEqual(c.options('effort').map(n => n.children[0].children[0]), ['orchInherit', 'High', 'Max'])
  c.options('effort')[2].onClick()
  assert.equal(c.saved.length, 0)
  c.confirm()
  assert.deepEqual(c.saved, [{ action: 'add', name: 'Review', model: 'llm:b/orion', reasoningEffort: 'max' }])
})

test('inherited model can use its supported effort without pinning an explicit route', () => {
  const c = mount()
  c.type('orchTeamName', 'Default')
  c.toggle('effort'); c.options('effort')[1].onClick(); c.confirm()
  assert.deepEqual(c.saved, [{ action: 'add', name: 'Default', reasoningEffort: 'low' }])
})

test('switching model clears prior effort; keyboard search respects IME and does not submit', () => {
  const c = mount({ id: 'worker', selection: 'llm:a/orion', options: { reasoningEffort: 'low' } })
  c.toggle('model'); c.type('modelSearch', 'plain')
  const key = composing => c.controlsOf('model')[0].onKeyDown({ key: 'Enter', nativeEvent: { isComposing: composing }, target: { tagName: 'INPUT' }, preventDefault() {} })
  key(true); assert.equal(c.options('model').length, 1)
  key(false); assert.equal(c.options('model').length, 0)
  assert.equal(c.controlsOf('effort').length, 0)
  assert.equal(c.saved.length, 0); c.confirm()
  assert.deepEqual(c.saved, [{ action: 'select', executor: 'worker', model: 'llm:c/plain' }])
})

test('current effort is highlighted; Escape cancels expansion, explicit provider default sends null', () => {
  const c = mount({ id: 'worker', selection: 'llm:b/orion', options: { reasoningEffort: 'high' } })
  c.toggle('effort'); assert.equal(c.options('effort')[1]['data-selected'], '')
  let stopped = false
  c.controlsOf('effort')[0].onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() { stopped = true } })
  assert.ok(stopped); assert.equal(c.options('effort').length, 0)
  c.toggle('effort'); c.options('effort')[0].onClick(); c.confirm()
  assert.deepEqual(c.saved, [{ action: 'select', executor: 'worker', model: 'llm:b/orion', reasoningEffort: null }])
})

test('non-empty executor pool filters executor and team pickers while keeping full pool editor catalog', () => {
  let loader, cursor = 0
  const hooks = []
  const ui = {
    useEffect() {}, useRef: current => ({ current }), useMemo: fn => fn(), useSyncExternalStore: (_, get) => get(),
    useState(initial) {
      const i = cursor++
      if (!(i in hooks)) hooks[i] = initial
      return [hooks[i], v => { hooks[i] = typeof v === 'function' ? v(hooks[i]) : v }]
    },
  }
  const jsx = (type, props) => type.name === 'TeamRoster' ? type(props) : { ...props, type }
  vm.runInNewContext(source.replace('exports.apply = apply;', 'exports.Seat = OrchModelCapsule; exports.apply = apply;'), {
    window: { __ModuleLoader__: { load(s) { loader = s } } },
  })
  const { Seat } = loader.factory(id => id === 'react' ? ui : { jsx, jsxs: jsx })
  const state = {
    enabled: true,
    executor: 'llm:c/plain',
    models: models.map(m => ({ ...m, roles: ['executor'] })),
    pools: { planner: { entries: [], scope: 'global' }, executor: { entries: [{ id: 'llm:c/plain' }, { id: 'llm:a/orion' }], scope: 'session' } },
    controls: { planner: controls, executor: controls },
    planner: controls,
    executors: [{ id: 'main', name: 'A', model: 'plain', selection: 'llm:c/plain', childId: 'one' }],
  }
  const store = { getSnapshot: () => state }
  function nodes(n) { return n?.type ? [n, ...[n.children].flat(4).flatMap(nodes)] : [] }
  function render() {
    cursor = 0
    return nodes(Seat({ composer: { forSession: () => store }, t: k => k, sessionId: 'parent' }))
  }
  // Open executor menu and expand executor-model picker -> only pool models in pool order.
  render().find(n => n.type === 'button' && n['data-menu'] === 'executor').onClick()
  render().find(n => n.className === 'dshOrchSeatRow').onClick()
  const executorPickerIds = render().filter(n => n.className === 'dshOrchSeatOption').map(n => n.title)
  assert.deepEqual(executorPickerIds, ['Plain · Offline', 'Orion · Cloud One'])

  // Opening add-member TeamEditor passes only pool models in pool order.
  render().find(n => n.className === 'dshOrchSeatRow dshOrchAddMember').onClick()
  const teamEditor = render().find(n => n.type?.name === 'TeamEditor')
  assert.deepEqual(teamEditor.models.map(m => m.id), ['llm:c/plain', 'llm:a/orion'])

  // Opening settings -> executor OrchPoolEditor keeps full catalog so users can add models back.
  render().find(n => n.type === 'button' && n['data-menu'] === 'settings').onClick()
  const poolEditor = render().filter(n => n.type?.name === 'OrchPoolEditor').find(n => n.role === 'executor')
  assert.deepEqual(poolEditor.availableItems.map(m => m.id), ['llm:a/orion', 'llm:b/orion', 'llm:c/plain'])
})
