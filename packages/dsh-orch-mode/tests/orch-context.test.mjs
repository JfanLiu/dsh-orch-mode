import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createToolResultMessage } from '@deepseek-ai/dsh-llm'
import { createOrchContext, contextSchema, registerContextTool, withOrchContext } from '../src/orch-context.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'

const text = value => ({ type: 'text', text: value })
const call = id => ({ type: 'tool-call', name: 'bash', id, arguments: '{}' })
const reply = (id, value) => createToolResultMessage({ callId: id, content: [text(value)], isError: true })
const pair = (id, value) => [{ role: 'assistant', content: [call(id)] }, reply(id, value)]
const brief = { role: 'user', content: [text('keep original request')] }
const inspect = mem => mem.execute({ action: 'inspect' }).entries
const body = message => message.content.map(b => b.text).join('')
function open(t, root) {
  const manager = createOrchContext({ root })
  t.after(() => manager.dispose())
  return manager
}

test('projection preserves DSH immutable messages, IDs, error flags and complete call groups only', t => {
  const mem = open(t).scope('a', 'planner')
  const messages = Object.freeze([brief, { role: 'assistant', content: [call('A'), call('B')] },
    reply('B', 'private hidden data'), reply('A', 'A'.repeat(4000)), brief,
    reply('orphan', 'untouched'), { role: 'assistant', content: [call('X'), call('Y')] }, reply('X', 'unfinished')])
  const snapshot = structuredClone(messages)
  assert.equal(mem.project(messages), messages)
  const entries = inspect(mem)
  assert.equal(entries.length, 2)
  const [a, b] = entries.map(e => e.id)
  assert.equal(mem.execute({ action: 'drop', ids: [b, 'orphan'] }).ok, false)
  assert.equal(mem.project(messages), messages)
  assert.equal(mem.execute({ action: 'shorten', ids: [a], chars: 65 }).ok, true)
  assert.equal(mem.execute({ action: 'drop', ids: [b] }).ok, true)
  assert.equal(mem.execute({ action: 'summary', ids: [b], summary: 'Stage 1: passed' }).ok, true)
  const result = mem.project(messages)
  assert.equal(result.length, messages.length)
  for (const i of [0, 1, 4, 5, 6, 7]) assert.equal(result[i], messages[i])
  assert.match(body(result[2]), /Stage 1: passed/)
  assert.doesNotMatch(body(result[2]), /private hidden data/)
  assert.match(body(result[3]), /^A{32}…A{32}/)
  for (const i of [2, 3]) {
    assert.equal(result[i].id, messages[i].id)
    assert.equal(result[i].toolCallId, messages[i].toolCallId)
    assert.equal(result[i].isError, true)
  }
  assert.deepEqual(messages, snapshot)
  mem.execute({ action: 'restore', ids: [a] })
  assert.equal(mem.project(messages)[3], messages[3])
  mem.execute({ action: 'restore' })
  assert.equal(mem.project(messages), messages)
})

test('restart retains bounded overlays, not stale IDs across roles, sessions or replaced results', t => {
  const root = mkdtempSync(join(tmpdir(), 'orch-context-test-'))
  const manager = open(t, root)
  const reopened = open(t, root)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const original = [...pair('c', 'first payload'), brief]
  const scope = manager.scope('x', 'executor')
  scope.project(original)
  const ids = [inspect(scope)[0].id]
  scope.execute({ action: 'drop', ids })
  scope.execute({ action: 'summary', summary: 'Remember this' })
  manager.dispose()
  const restored = reopened.scope('x', 'executor')
  assert.match(body(restored.project(structuredClone(original))[1]), /Remember this/)
  for (const other of [reopened.scope('x', 'planner'), reopened.scope('y', 'executor')]) {
    assert.equal(other.project(original), original)
    assert.equal(other.execute({ action: 'drop', ids }).ok, false)
  }
  const changed = [original[0], { ...original[1], content: [text('second payload')] }, brief]
  assert.equal(restored.project(changed), changed)
  restored.execute({ action: 'restore' })
  reopened.disposeSession('x')
  assert.equal(reopened.scope('x', 'executor').project(original), original)
})

test('inspect pagination and validation are bounded and never include payloads', t => {
  const mem = open(t).scope('s', 'planner')
  mem.project(Array.from({ length: 28 }, (_, i) => pair('c' + i, 'SECRET_PAYLOAD')).flat())
  const first = mem.execute({ action: 'inspect' })
  assert.equal(first.entries.length, 24)
  assert.equal(mem.execute({ action: 'inspect', offset: first.nextOffset }).entries.length, 4)
  assert.doesNotMatch(JSON.stringify(first), /SECRET_PAYLOAD/)
  const ids = [first.entries[0].id]
  for (const args of [{ action: 'inspect', offset: -1 }, { action: 'edit', messages: [] }, { action: 'drop', ids: [] },
    { action: 'shorten', chars: -2, ids }, { action: 'summary', ids, summary: 'a'.repeat(1601) }]) {
    assert.equal(mem.execute(args).ok, false)
  }
})

test('budget offloads oldest large tools temporarily; preserves cached prefix and reports unsatisfiable pressure', t => {
  const mem = open(t).scope('s', 'executor')
  const request = [brief, ...pair('older', 'large'.repeat(3000))]
  const wide = { contextWindow: 32000, maxTokens: 1024, tools: [contextSchema] }
  const initial = mem.project(request, wide)
  mem.usage({ inputTokens: 10, cacheReadTokens: 90 })
  const next = [...request, ...pair('recent', 'latest output')]
  const view = mem.project(next, wide)
  assert.deepEqual(view.slice(0, 3), initial)
  assert.equal(mem.meter.cache,'90%')
  assert.equal(body(view.at(-1)),'latest output')
  const narrow = mem.project(next, { ...wide, contextWindow: 4096 })
  assert.match(body(narrow[2]), /offloaded/)
  assert.ok(body(narrow[2]).length < 400)
  assert.match(body(narrow.at(-1)), /latest output/)
  assert.equal(mem.meter.offloaded, 1)
  assert.ok(mem.meter.available > 0)
  assert.deepEqual(mem.project(next, wide), view)
  const hugeUser = { role: 'user', content: [text('user'.repeat(30000))] }
  assert.equal(mem.project([hugeUser], wide)[0], hugeUser)
  assert.equal(mem.meter.overBudget, true)
})

test('native DSH tool + frozen stream + actual planner pool reissue, isolated child, auxiliary bypass', async t => {
  const host = { context: open(t), executorSessions: new Set(['child']), attached: s => s.id === 'p',
    plannerContext: () => null, applyPlannerPolicy: req => ({ ...req, tools: req.tools.filter(x => x.name !== 'bash') }) }
  const sessions = new Map(['p', 'child', 'outside'].map(id => [id, { id, header: id === 'child' ? { parentSession: 'p' } : {} }]))
  const sent = []
  let handler, tool, calls = 0
  const ctx = { sessions, tools: { register(def) { tool = def } }, llm: {
    resolveModelInfo: async () => ({ context: { contextWindow: 12000 } }),
    stream(req) {
      assert.ok(++calls < 20, 'stream recursion')
      return handler(req, async function* () { sent.push(req); yield { type: 'usage', usage: { inputTokens: 100 } } })
    },
  } }
  handler = withOrchContext(ctx, host, createPlannerPool(ctx, host))
  const req = Object.freeze({ model: 'model', provider: 'provider', sessionId: 'p', tools: [contextSchema, { name: 'bash' }],
    messages: Object.freeze([brief, ...pair('A', 'sensitive')]) })
  const run = async request => Array.fromAsync(ctx.llm.stream(request))
  await run(req)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].tools.length, 1)
  assert.equal(host.context.scope('p','planner').meter.window,12000)
  assert.equal(body(sent[0].messages.at(-1)),'sensitive')
  registerContextTool(ctx, host)
  const exec = (id, args) => tool.execute(args, { agent: { session: sessions.get(id) } })
  assert.deepEqual(tool.parameters, contextSchema.parameters)
  const ids = [(await exec('p', { action: 'inspect' })).entries[0].id]
  assert.equal((await exec('child', { action: 'drop', ids })).ok, false)
  await exec('p', { action: 'drop', ids })
  await run(req)
  assert.doesNotMatch(body(sent[1].messages.at(-1)), /sensitive/)
  registerContextTool(ctx, host, 'executor')
  await run({ ...req, sessionId: 'child' })
  assert.equal(sent[2].tools.length, 2)
  assert.match(body(sent[2].messages.at(-1)), /sensitive/)
  assert.equal((await exec('child', { action: 'inspect' })).entries.length, 1)
  for (const extra of [{ sessionId: 'outside' }, { purpose: 'compaction' }, { __orchPlannerManaged: true }]) {
    const direct = { ...req, ...extra }
    await run(direct)
    assert.equal(sent.at(-1), direct)
  }
})
