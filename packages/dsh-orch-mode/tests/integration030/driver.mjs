import assert from 'node:assert/strict'
import { createUserMessage, LlmAdapter } from '@deepseek-ai/dsh-llm'

export const name = 'orch-smoke'
export const inject = ['llm', 'agentPresets', 'agents', 'sessions']
const parent = 'session-orch-smoke'
const provider = 'orch-smoke'
const model = 'local'
const secret = 'EXECUTOR_OUTPUT_ONLY_8819'
const asText = request => JSON.stringify(request.messages)
const call = (id, name, args) => ({ type: 'tool-call', name, id, arguments: JSON.stringify(args) })
const say = text => ({ type: 'text', text })
class Mock extends LlmAdapter {
  plannerCalls = 0
  executorCalls = 0
  child = null
  failures = []
  async listModels() { return [await this.resolveModel()] }
  async resolveModel() { return { provider, id: model, name: model, context: { contextWindow: 262144 }, defaultMaxTokens: 4096 } }
  respond(req) {
    const tools = req.tools?.map(t => t.name) ?? []
    const previous = req.messages.filter(m => m.role === 'tool').at(-1)
    const last = JSON.stringify(previous?.content ?? []).slice(0, 1200)
    if (req.sessionId === parent) {
      const n = this.plannerCalls++
      console.log('planner', n, tools.join(' '))
      assert.ok(tools.includes('orch_work') && tools.includes('context'), 'missing planner tools')
      assert.equal(tools.includes('bash') || tools.includes('pwsh'), n >= 2, 'unexpected shell exposure for planner policy')
      assert.ok(!asText(req).includes(secret), 'the planner received raw shell evidence')
      if (n % 2 === 0 && n < 4) return call(`work-${n}`, 'orch_work', { instruction: `Perform check ${n / 2 + 1}` })
      assert.ok(n === 1 || n === 3, `unexpected planner step: ${n}`)
      assert.ok(last.includes(`HANDOFF_${(n + 1) / 2}`), `missing handoff: ${last}`)
      return say(`CHECKED_${n}`)
    }
    const n = this.executorCalls++
    console.log('executor', n, req.sessionId, tools.join(' '))
    assert.ok(req.sessionId && !req.sessionId.startsWith('orchestrator:executor:'), 'legacy executor')
    this.child ??= req.sessionId
    assert.equal(req.sessionId, this.child)
    if (n === 0) {
      const shell = tools.includes('bash') ? 'bash' : 'pwsh'
      assert.ok(tools.includes(shell))
      return call('shell-1', shell, { command: `echo ${secret}`, description: 'Echo a private test marker' })
    }
    if (n === 1) {
      assert.ok(!previous?.isError && last.includes(secret), `shell did not echo marker: ${last}`)
      return say('HANDOFF_1')
    }
    assert.equal(n, 2)
    assert.ok(asText(req).includes('HANDOFF_1') && req.messages.some(m => m.role === 'tool' && JSON.stringify(m.content).includes(secret)), 'executor did not retain prior work')
    assert.ok(asText(req).includes('Perform check 2'))
    return say('HANDOFF_2')
  }
  async *stream(req) {
    try {
      const block = req.purpose ? say('test') : this.respond(req)
      yield { type: 'block-start', index: 0, blockType: block.type }
      yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text }
        : { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'usage', usage: { inputTokens: 800, outputTokens: 20 } }
      yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } }
    } catch (error) { this.failures.push(error); throw error }
  }
}
async function run(ctx, adapter) {
  await ctx.get('loader')?.await()
  assert.ok(ctx.get('dshOrchMode'), 'Orch host did not mount')
  const { agent } = await ctx.agents.create({ sessionId: parent, meta: { cwd: process.cwd(), agentPreset: 'orchestrator' },
    agentOptions: { provider, model }, setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, 'orchestrator') } })
  await agent.whenIdle()
  for (const turn of [1, 2]) {
    if (turn === 2) {
      const changed = await ctx.get('dshOrchMode').rpc('orch/policy', { sessionId: parent, scope: 'session', mode: 'full' })
      assert.ok(changed.ok, JSON.stringify(changed.error))
    }
    agent.followup(createUserMessage({ content: [say(`Test turn ${turn}`)], source: { kind: 'user' } }))
    await agent.whenIdle()
    if (adapter.failures.length) throw adapter.failures[0]
    assert.equal(adapter.plannerCalls, turn * 2)
    assert.equal(adapter.executorCalls, turn + 1)
    assert.equal(ctx.agentPresets.presetForSession(agent.session), 'orchestrator')
    assert.ok(!JSON.stringify(agent.session.deriveMessages()).includes(secret))
  }
  const activity = await ctx.get('dshOrchMode').rpc('orch/activity', { sessionId: parent, callId: 'work-0', after: 0 })
  assert.ok(activity.ok, JSON.stringify(activity.error))
  const { events } = activity.value
  const shell = events.filter(e => e.kind === 'action' && ['bash', 'pwsh'].includes(e.tool))
  assert.deepEqual(shell.map(e => e.phase), ['started', 'succeeded'])
  assert.equal(shell[1].output.trim(), secret)
  assert.ok(events.some(e => e.kind === 'meter' && e.tokens === 1640 && e.contextWindow === 262144))
  assert.equal(events.at(-1).status, 'completed')
  console.log('ACTIVITY_OK', shell[1].tool, '1640 tokens')
  await ctx.sessions.flush(agent.session)
  console.log('ORCH_NATIVE_TWO_TURNS_OK')
}
export function apply(ctx) {
  assert.equal(process.env.ORCH_SMOKE, '1')
  const exit = ctx.get('appExit')
  const adapter = new Mock()
  ctx.llm.registerAdapter([provider], adapter)
  ctx.on('agent/error', ({ error }) => console.error('agent/error', error))
  void run(ctx, adapter).then(() => exit(0), error => { console.error(error); exit(1) })
}
