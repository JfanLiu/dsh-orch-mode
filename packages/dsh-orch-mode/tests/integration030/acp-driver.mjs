import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createUserMessage, LlmAdapter } from '@deepseek-ai/dsh-llm'
import { PROVIDER_ID, registerNormalAdapter } from '../../../dsh-antigravity-acp/src/normal-adapter.mjs'
import { createTurnRunner } from '../../../dsh-antigravity-acp/src/turn-runner.mjs'

export const name = 'orch-acp-smoke'
export const inject = ['llm', 'agentPresets', 'agents', 'sessions']
const parent = 'session-orch-acp-smoke'
const warm = process.env.ORCH_ACP_PARK === '1'
const native = 'orch-native-test'
const acpModel = 'gemini-offline'
const rounds = Array.from({ length: 24 }, (_, i) => i + 1)
const route = (n, planner) => n <= 4 || planner ? (n % 2 ? native : PROVIDER_ID) : (n % 2 ? PROVIDER_ID : native)
const say = text => ({ type: 'text', text })
const textOf = m => m.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
const call = (id, name, args) => ({ type: 'tool-call', id, name, arguments: JSON.stringify(args) })
const handoff = n => `HANDOFF_${n}#`
const decision = n => `PLANNER_DECISION_${n}#`
const secret = n => `PRIVATE_EVIDENCE_${n}#`
const task = n => ({ instruction: `PERFORM_CHECK_${n}#` })
// A real side effect in the scratch worktree distinguishes a second execution from a second receipt.
const command = (n, shell) => {
  // The full private receipt must exist only in the output, not the command arguments.
  const echo = shell === 'pwsh' ? `echo ('PRIVATE_' + 'EVIDENCE_${n}#')` : `echo PRIVATE_''EVIDENCE_${n}#`
  return { command: `echo ONCE_${n} >> acp-checks.log; ${echo}`, description: 'Append one test marker' }
}

async function mcp(server, method, params = {}) {
  const url = new URL(server.url)
  assert.equal(url.protocol, 'http:')
  assert.equal(url.hostname, '127.0.0.1')
  const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...Object.fromEntries(server.headers.map(h => [h.name, h.value])) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  assert.equal(response.status, 200)
  const { result, error } = await response.json()
  assert.ok(!error, JSON.stringify(error))
  assert.ok(!result.isError, JSON.stringify(result.content ?? []).slice(0, 500))
  return result
}

// The real adapter and turn runner own session sync, MCP servers, and the stream split at
// each tool call. Mock only the official CLI: never read DSH messages from this bridge.
class LocalBridge {
  sessions = new Map()
  created = 0
  resumed = 0
  keys = new Map()
  history = new Map()
  catalog = { models: [{ id: acpModel, name: 'ACP offline' }], capabilities: { image: false } }
  constructor(check) { this.check = check }
  getCachedCatalog() { return this.catalog }
  async probeCatalog() { return this.catalog }
  async resetSession(key) { this.sessions.delete(key) }
  async prompt(options) {
    try {
      const { key, model, mcpServers, prepareContent, onEvent } = options
      const { check } = this
      assert.equal(model, acpModel)
      assert.equal(mcpServers.length, 1)
      // resetSession removes live bindings. After detach, only an explicit persisted
      // ID can resume an existing official session; a missing ID allocates a new one.
      let sessionId = this.sessions.get(key)
      if (!sessionId) {
        if (options.acpSessionId) {
          sessionId = options.acpSessionId
          assert.ok(this.history.has(sessionId), 'attempted resume of unknown ACP session')
          assert.equal(typeof options.verifyRebind, 'function', 'must verify updated MCP endpoint on resume')
          this.resumed++
        } else sessionId = `fake-${++this.created}`
        this.sessions.set(key, sessionId)
      }
      const server = mcpServers[0]
      if (options.verifyRebind) assert.equal(options.verifyRebind(), false)
      const tools = (await mcp(server, 'tools/list')).tools.map(t => t.name)
      if (options.verifyRebind) assert.equal(options.verifyRebind(), true)
      const blocks = await prepareContent(sessionId)
      const input = textOf({ content: blocks })
      const planner = tools.includes('orch_work')
      const role = planner ? 'planner' : 'executor'
      const n = check.turn
      const systemBytes = Buffer.byteLength(input.match(/<system-(instructions|update)>[\s\S]*?<\/system-\1>/)?.[0] ?? '')
      console.log('ACP_BYTES', role, n, Buffer.byteLength(input), systemBytes, Boolean(options.verifyRebind))
      this.bytes = (this.bytes ?? 0) + Buffer.byteLength(input)
      this.systemBytes = (this.systemBytes ?? 0) + systemBytes
      assert.equal(route(n, planner), PROVIDER_ID)
      assert.ok(tools.includes('context'))
      const shell = tools.find(t => t === 'bash' || t === 'pwsh')
      assert.equal(Boolean(shell), !planner, 'readonly planner or native child shell boundary changed')
      assert.equal(key, this.keys.get(role) ?? key, `ACP key changed for ${role}`)
      this.keys.set(role, key)
      check.acpCalls.push(`${role}:${n}`)
      if (planner) assert.ok(!input.includes('PRIVATE_EVIDENCE_'), 'raw executor evidence reached planner ACP')
      else assert.ok(!input.includes('PLANNER_DECISION_'), 'planner-only answer reached executor ACP')
      // Assert synchronization at the actual ACP boundary, not just the DSH request.
      // Defer these assertions so a failure still exercises both roles and MCP calls.
      const expected = route(n - 1, planner) === PROVIDER_ID ? [] : planner ? [decision(n - 1), handoff(n - 1)] : [handoff(n - 1), secret(n - 1)]
      for (const marker of expected) {
        if (!input.includes(marker)) check.missing.push(`${role}:${n} missing ${marker}`)
        else if (input.indexOf(marker) !== input.lastIndexOf(marker)) check.missing.push(`${role}:${n} duplicate ${marker}`)
      }
      if (this.history.has(sessionId)) {
        assert.equal(this.history.get(sessionId), role, 'one ACP session received both roles')
        // The first native turn and ACP's own tool results are already known on this session.
        for (const marker of planner ? [decision(1), handoff(2), decision(2)] : [secret(1), secret(2), handoff(2)]) {
          if (input.includes(marker)) check.missing.push(`${role}:${n} replayed known ${marker}`)
        }
      }
      this.history.set(sessionId, role)
      assert.ok(input.includes(planner ? `USER_${n}#` : task(n).instruction), `missing current ${role} task`)
      const tool = planner ? 'orch_work' : shell
      const result = await mcp(server, 'tools/call', { name: tool, arguments: planner ? task(n) : command(n, shell) })
      const receipt = textOf(result)
      assert.ok(receipt.includes(planner ? handoff(n) : secret(n)), `incorrect ${tool} result: ${receipt.slice(0, 500)}`)
      if (planner) assert.ok(!receipt.includes('PRIVATE_EVIDENCE_'))
      console.log('MCP_RECEIPT_OK', n, role, tool)
      const text = planner ? decision(n) : handoff(n)
      onEvent({ sessionUpdate: 'agent_message_chunk', content: say(text) })
      return { sessionId, stopReason: 'end_turn', text, usage: { inputTokens: 250, outputTokens: 10 } }
    } catch (error) { this.check.failures.push(error); throw error }
  }
}

class Native extends LlmAdapter {
  turn = 0
  acpCalls = []
  failures = []
  missing = []
  async listModels() { return [await this.resolveModel()] }
  async resolveModel() { return { provider: native, id: 'local', name: 'local', context: { contextWindow: 262144 }, defaultMaxTokens: 4096 } }
  respond(request) {
    const n = this.turn
    const planner = request.sessionId === parent
    assert.equal(route(n, planner), native)
    const messages = request.messages
    const last = messages.at(-1)
    const history = JSON.stringify(messages)
    if (planner) assert.ok(!history.includes('PRIVATE_EVIDENCE_'))
    if (n === 3) {
      assert.ok(history.includes(planner ? decision(2) : handoff(2)), 'native role lost previous ACP answer')
      assert.ok(messages.some(m => m.role === 'tool' && textOf(m).includes(planner ? handoff(2) : secret(2))), 'native role lost previous ACP receipt')
    }
    if (last.role === 'tool') {
      assert.ok(!last.isError && textOf(last).includes(planner ? handoff(n) : secret(n)), textOf(last).slice(0, 500))
      return say(planner ? decision(n) : handoff(n))
    }
    if (planner) return call(`work-${n}`, 'orch_work', task(n))
    const shell = request.tools.find(t => ['bash', 'pwsh'].includes(t.name))
    assert.ok(shell)
    return call(`shell-${n}`, shell.name, command(n, shell.name))
  }
  async *stream(request) {
    try {
      const block = request.purpose ? say('test') : this.respond(request)
      yield { type: 'block-start', index: 0, blockType: block.type }
      yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text }
        : { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'usage', usage: { inputTokens: 250, outputTokens: 10 } }
      yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } }
    } catch (error) { this.failures.push(error); throw error }
  }
}

async function run(ctx, check, bridge, turnRunner) {
  await ctx.get('loader')?.await()
  const host = ctx.get('dshOrchMode')
  assert.ok(host)
  assert.ok(!ctx.get('orchExternalExecutors'), 'legacy external service must not be used')
  const { agent } = await ctx.agents.create({ sessionId: parent, meta: { cwd: process.cwd(), agentPreset: 'orchestrator' },
    agentOptions: { provider: native, model: 'local' }, setup: async scope => { await ctx.agentPresets.mount(scope, 'orchestrator') } })
  await agent.whenIdle()
  const receipts = []
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'tool/result') return
    receipts.push({ id: session.id, parentId: session.header.parentSession, turn: check.turn,
      route: session.requestHeader().config.provider, message: event.data.message })
  })
  const children = new Set()
  for (const turn of rounds) {
    check.turn = turn
    for (const role of ['planner', 'executor']) {
      const provider = route(turn, role === 'planner')
      const model = provider === native ? 'local' : acpModel
      const res = await host.rpc('orch/select', { role, sessionId: parent, enabled: false, model: `llm:${provider}/${model}` })
      assert.ok(res.ok, JSON.stringify(res.error))
    }
    agent.followup(createUserMessage({ content: [say(`USER_${turn}#`)], source: { kind: 'user' } }))
    await agent.whenIdle()
    if (check.failures.length) throw check.failures[0]
    const messages = agent.session.deriveMessages()
    assert.ok(!JSON.stringify(messages).includes('PRIVATE_EVIDENCE_'))
    assert.equal(textOf(messages.at(-1)), decision(turn))
    const events = receipts.filter(e => e.turn === turn)
    assert.equal(events.length, 2, 'expected one delegation and one shell result')
    const [shell, work] = events
    assert.equal(work.id, parent)
    assert.equal(shell.parentId, parent)
    assert.equal(shell.route, route(turn, false))
    assert.equal(work.route, route(turn, true))
    children.add(shell.id)
    assert.equal(children.size, 1)
    assert.ok(textOf(shell.message).includes(secret(turn)))
    assert.ok(textOf(work.message).includes(handoff(turn)))
    console.log('ORCH_ROLE_OK', turn, route(turn,true), route(turn,false), parent, shell.id)
    if (turn % 4 === 2) {
      await Promise.all([parent, shell.id].map(id => warm ? turnRunner.parkSession(id) : turnRunner.disposeSession(id)))
      assert.equal(bridge.sessions.size, warm ? 2 : 0, 'unexpected live bindings after handle release')
    }
  }
  console.log('ACP_BINDINGS', { created: bridge.created, resumed: bridge.resumed })
  console.log('ACP_TOTAL_BYTES', bridge.bytes, 'system', bridge.systemBytes)
  assert.equal(bridge.created, 2, 'one official ACP session per fixed role')
  assert.equal(bridge.resumed, warm ? 0 : 12, 'only hard releases should require a reload')
  assert.equal(new Set(bridge.keys.values()).size, 2)
  assert.deepEqual(check.acpCalls, rounds.flatMap(n => ['planner','executor'].filter(role => route(n,role === 'planner') === PROVIDER_ID).map(role => role + ':' + n)))
  assert.equal(new Set(receipts.map(r => r.message.toolCallId)).size, rounds.length * 2)
  const log = readFileSync('acp-checks.log')
  const encoding = log.readUInt16LE(0) === 0xfeff ? 'utf16le' : 'utf8' // Windows PowerShell 5 redirects as UTF-16.
  assert.deepEqual(log.toString(encoding).trim().split(/\s+/), rounds.map(n => 'ONCE_' + n))
  console.log('ORCH_ACP_SINGLE_EXECUTION_OK')
  assert.deepEqual(check.missing, [], 'native history missing from ACP prepareContent')
  await ctx.sessions.flush(agent.session)
  console.log('ORCH_ACP_ROUNDTRIP_OK')
}

export function apply(ctx) {
  assert.equal(process.env.ORCH_ACP_SMOKE, '1')
  const exit = ctx.get('appExit')
  if (process.env.ORCH_LIVE_CLI) {
    void import('./acp-live.mjs').then(m => m.runLive(ctx, new Native())).then(() => exit(0), e => { console.error(e); exit(1) })
    return
  }
  const check = new Native()
  const bridge = new LocalBridge(check)
  ctx.llm.registerAdapter([native], check)
  const turnRunner = createTurnRunner({ bridge, stateRoot: process.env.DSH_HOME, namespace: 'offline-smoke' })
  const unregister = registerNormalAdapter({ ctx, bridge, turnRunner })
  const dispose = async () => { await unregister(); await turnRunner.dispose() }
  ctx.on('agent/error', ({ error }) => { console.error('agent/error', error); check.failures.push(error) })
  void run(ctx, check, bridge, turnRunner).finally(dispose).then(() => exit(0), error => { console.error(error); exit(1) })
}
