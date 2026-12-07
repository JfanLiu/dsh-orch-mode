import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createPlannerRouteStore, wirePlannerHost } from '../src/planner-host.mjs'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'acp-planner-pool-'))
  const routes = createPlannerRouteStore(join(root, 'planner-routes.json'))
  const calls = [], disposed = [], hooks = new Map()
  let managed = false
  const session = { id: 's', header: {} }, agent = { id: 's', session, status: 'running' }
  const services = { agents: { get: () => agent }, tools: { get: () => ({}) }, agentPresets: { presetForSession: () => 'orchestrator' },
    dshOrchMode: { managesPlanner: () => managed } }
  const runner = { stream: request => { calls.push(request); return ['acp'] }, disposeSession: async id => { disposed.push(id) } }
  const host = wirePlannerHost({ get: key => services[key], on: (key, fn) => { hooks.set(key, fn); return () => hooks.delete(key) } },
    { runner, routes, catalog: () => [{ model: 'a' }, { model: 'b' }] })
  const request = { sessionId: 's', signal: new AbortController().signal, messages: ['message'], tools: ['tool'], system: 'system', toolHistory: { tools: [], updates: [] } }
  return { root, routes, calls, disposed, hooks, host, request, setManaged: value => { managed = value }, close() { host.dispose(); rmSync(root, { recursive: true, force: true }) } }
}

test('v018 ACP keeps legacy unconfigured routing but defers to the pool owner regardless of listener order', () => {
  const f = fixture()
  try {
    f.routes.set('s', { enabled: true, model: 'a' })
    assert.deepEqual(f.host.route(f.request, () => ['native']), ['acp'])
    assert.deepEqual(f.host.route({ ...f.request, __orchPlannerManaged: true }, () => ['native']), ['native'])
    f.setManaged(true)
    assert.deepEqual(f.host.route(f.request, () => ['pool']), ['pool'])
    assert.equal(f.calls.length, 1)
    f.setManaged(false)
    f.routes.set('s', { enabled: false })
    assert.deepEqual(f.host.route(f.request, () => ['native']), ['native'])
  } finally { f.close() }
})

test('v018 ACP direct candidates and syncRoute bypass UI busy lock without mutating tools', async () => {
  const f = fixture()
  try {
    assert.equal(await f.host.select('s', { enabled: true, model: 'b' }), 'busy')
    assert.deepEqual(f.host.streamCandidate('s', { model: 'b', reasoningEffort: 'high' }, f.request), ['acp'])
    assert.deepEqual(f.calls[0], { role: 'planner', sessionId: 's', messages: f.request.messages, tools: f.request.tools, system: 'system', signal: f.request.signal, model: 'b', reasoningEffort: 'high' })
    await f.host.syncRoute('s', { enabled: true, model: 'b', reasoningEffort: 'high' })
    assert.equal(f.routes.get('s').model, 'b'); assert.equal(f.disposed.length, 0)
    assert.equal(createPlannerRouteStore(f.routes.file).get('s').reasoningEffort, 'high')
    await f.host.syncRoute('s', { enabled: false })
    assert.equal(f.routes.get('s').enabled, false); assert.deepEqual(f.disposed, ['s'])
  } finally { f.close() }
})

test('v018 ACP eligibility still excludes auxiliary, subagent and missing tool-history requests', () => {
  const f = fixture()
  try {
    f.routes.set('s', { enabled: true, model: 'a' })
    assert.equal(f.host.isEligible({ ...f.request, purpose: 'compaction' }), false)
    assert.equal(f.host.isEligible({ ...f.request, toolHistory: undefined }), false)
    assert.equal(f.host.isEligible(f.request), true)
  } finally { f.close() }
})
