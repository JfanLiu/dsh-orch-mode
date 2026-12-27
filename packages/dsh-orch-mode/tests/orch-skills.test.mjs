import test from 'node:test'
import assert from 'node:assert/strict'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { registerPlannerSkills, registerExecutorSkill } from '../src/orch-skills.js'

const item = (name, modelInvocable = true, userInvocable = true) => ({
  name, description: 'Personal paper review', invocation: { modelInvocable, userInvocable }, provider: 'test',
  content: `private body for ${name}`, resourceBase: { kind: 'directory', path: '/private/base' },
})
function fixture(config, host) {
  const docs = [item('review'), item('user-only', false), item('model-only', true, false), item('excluded'),
    { ...item('remote'), resourceBase: { kind: 'directory', host: 'server', path: '/remote' } }]
  const calls = [], hooks = [], tools = [], restrictions = []
  const ctx = {
    get: () => ({ allowHostSwitch: false }),
    workingDirectory: { host: () => host, ensure: async () => '/project' },
    tools: { register: t => tools.push(t), restrict: r => restrictions.push(r), get: name => tools.find(t => t.name === name) },
    skills: {
      async snapshot(options) { calls.push(['snapshot', options]); return { skills: docs, complete: true } },
      async list(options) { calls.push(['list', options]); return docs },
      async get(name, options) { calls.push([name, options]); return docs.find(d => d.name === name) },
    },
    on(event, fn) { assert.equal(event, 'agent/pre-step'); hooks.push(fn) },
  }
  const agent = { session: { surface: { nodes: [] }, seq: 0 }, ctx }
  const signal = new AbortController().signal
  registerPlannerSkills(ctx, {}, config)
  async function preStep(text, kind = 'user') {
    const messages = [createUserMessage({ source: { kind }, content: [{ type: 'text', text }] })]
    const step = { agent, messages, signal }
    return (await hooks.reduceRight((next, fn) => () => fn(step, next), async () => ({ kind: 'continue', messages }))()).messages
  }
  return { preStep, calls, docs, ctx, tools, restrictions, tool: tools[0], exec: { agent, signal } }
}

test('on-demand injects nothing, preserves stock explicit user gestures and rejects forged ones', async () => {
  const f = fixture({ excludedSkills: ['excluded'] })
  assert.equal(f.tools.length, 1)
  assert.equal((await f.preStep('write a paper')).length, 1)
  assert.equal((await f.preStep('/user-only', 'orch-planner')).length, 1)
  assert.deepEqual(f.calls, [])
  const result = await f.preStep('/user-only /excluded /model-only /unknown')
  assert.deepEqual(result.map(m => m.source.kind), ['user', 'skill-invocation'])
  assert.match(result[1].content[0].text, /private body for user-only/)
  assert.ok(f.calls.every(([name]) => !['excluded', 'snapshot', 'list'].includes(name)))
})

test('query is bounded metadata only; names use native permissions, scope, cancellation and rendering', async () => {
  const { tool, calls, docs, exec } = fixture({ excludedSkills: ['excluded'] })
  docs.push(...Array.from({ length: 40 }, (_, i) => item(`paper-${i}`)))
  const matches = await tool.execute({ query: 'PAPER review' }, exec)
  assert.equal(matches.matches.length, 8)
  assert.equal(matches.more, true)
  assert.doesNotMatch(JSON.stringify(matches), /user-only|excluded|private|content|invocation/)
  assert.deepEqual(calls, [['list', { cwd: '/project', scope: exec.agent, signal: exec.signal }]])
  for (const args of [{}, { name: 'review', query: 'paper' }, { query: ' ' }, { query: '*'.repeat(161) },
    { name: '../x' }, { name: 'user-only' }, { name: 'excluded' }]) await assert.rejects(tool.execute(args, exec))
  const args = { name: 'review' }
  const value = await tool.execute(args, exec)
  assert.match(tool.output.render(args, value)[0].text, /<skill_content name="review">.*private body for review/s)
  assert.equal(tool.presentCall(args).kind, 'read')
  await assert.rejects(tool.execute({ query: 'paper' }, { ...exec, signal: AbortSignal.abort() }), /aborted/)
})

test('remote target without host switching excludes local paths from both search and load', async () => {
  const { tool, exec, calls } = fixture({}, { id: 'server', cwd: '/srv' })
  const { matches } = await tool.execute({ query: 'paper' }, exec)
  assert.deepEqual(matches.map(m => m.name), ['remote'])
  assert.equal(calls[0][1].host, 'server')
  await assert.rejects(tool.execute({ name: 'review' }, exec))
  assert.deepEqual((await tool.execute({ name: 'remote' }, exec)).resourceBase, { kind: 'directory', path: '/remote' })
})

test('DSH 0.4 execHostPolicy.canSwitchHosts pins remote host lookup and passes hostIsOnlyMachine', async () => {
  const f = fixture({}, { id: 'server', cwd: '/srv' })
  f.ctx.get = key => key === 'execHostPolicy' ? { canSwitchHosts: () => false } : undefined
  const { matches } = await f.tool.execute({ query: 'paper' }, f.exec)
  assert.deepEqual(matches.map(m => m.name), ['remote'])
  assert.equal(f.calls[0][1].hostIsOnlyMachine, true)
  assert.equal(f.calls[0][1].switchable, false)
})

test('native keeps the SDK catalog and exact-name schema, off masks inherited skills and disables gestures', async () => {
  const f = fixture({ skillMode: 'native' })
  const result = await f.preStep('hello')
  assert.deepEqual(result.map(m => m.source.kind), ['user', 'skill-catalog'])
  assert.ok(result[1].source.entries.some(e => e.name === 'review'))
  assert.equal(f.tool.parameters.properties.query, undefined)
  const disabled = fixture({ skillMode: 'off' })
  assert.deepEqual(disabled.restrictions, [{ deny: ['skill'] }])
  assert.equal(disabled.tools.length, 0)
  assert.equal((await disabled.preStep('/review')).length, 1)
  assert.throws(() => fixture({ skillMode: 'typo' }), /skillMode/)
})

test('executor only forwards admitted on-demand calls through the original step; honors redaction and revocation', async () => {
  const { ctx, tool, exec } = fixture()
  let active = false
  const step = { declares: entry => active && entry === tool }
  const scope = { tools: { register() {} } }
  const request = { ...exec, toolContext: { toolStep: step } }
  assert.equal(registerExecutorSkill(scope, request), undefined)
  active = true
  const child = registerExecutorSkill(scope, request)
  ctx.tools.execute = async ({ agent, toolStep, calls: [call] }) => {
    assert.equal(agent, exec.agent)
    assert.equal(toolStep, step)
    assert.equal(call.name, 'skill')
    return { results: [{ callId: call.id, result: { content: [{ type: 'text', text: 'redacted' }], value: 'raw' } }] }
  }
  assert.equal(await child.execute({ query: 'paper' }, exec), 'redacted')
  assert.equal(await child.execute({ name: 'review' }, exec), 'redacted')
  active = false
  await assert.rejects(child.execute({ name: 'review' }, exec), /admission changed/)
  ctx.tools.get = () => ({ name: 'skill' })
  assert.equal(registerExecutorSkill(scope, { ...exec, toolContext: { toolStep: { declares: () => true } } }), undefined)
})
