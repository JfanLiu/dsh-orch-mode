import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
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
