import test from 'node:test'
import assert from 'node:assert/strict'
import { CONTEXT_WINDOW_EXCEEDED_CODE } from '@deepseek-ai/dsh-llm'
import { createOrchContext, withOrchContext } from '../src/orch-context.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'

const msg = (role, text) => ({ role, content: [{ type: 'text', text }] })
const pair = (id, name, text) => [{ role: 'assistant', content: [{ type: 'tool-call', id, name, arguments: '{}' }] },
  { ...msg('tool', text), toolCallId: id }]
const budget = { provider: 'codex', model: 'sol', contextWindow: 10240, maxTokens: 1728 }
const dense = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/'.repeat(106)
function setup(t) {
  const context = createOrchContext()
  t.after(() => context.dispose())
  return context
}

test('two 6.8K dense tickets trigger local trimming even without usage; original pages stay role-local', t => {
  const store = setup(t), mem = store.scope('x', 'executor')
  const messages = [msg('user', 'collect tickets'), ...pair('a', 'pwsh', `HEAD1${dense}END1`), ...pair('b', 'pwsh', `HEAD2${dense}END2`)]
  const view = mem.project(messages, budget)
  assert.ok(!mem.meter.overBudget && mem.meter.offloaded === 1)
  assert.match(view[2].content[0].text, /HEAD1.*END1\n.*offloaded/)
  assert.match(view[4].content[0].text, /HEAD2.*END2/)
  const ids = [mem.execute({ action: 'inspect' }).entries[1].id]
  assert.equal(mem.execute({ action: 'restore', ids }).ok, true)
  mem.project(messages, budget)
  const args = { action: 'read', ids, chars: 12, offset: 4000 }
  const result = mem.execute(args)
  assert.equal(result.text, messages[2].content[0].text.slice(4000, 4012))
  assert.equal(result.nextOffset, 4012)
  assert.equal(store.scope('x', 'planner').execute(args).ok, false)
  for (const extra of [{ chars: 2049 }, { offset: -1 }, { offset: 88888 }, { ids: [...ids, ...ids] }]) {
    assert.equal(mem.execute({ ...args, ...extra }).ok, false)
  }
  mem.project(messages.slice(3), budget)
  assert.equal(mem.execute(args).ok, false)
})

test('under tight pressure preserve both tickets instead of discarding the first to keep the second intact', t => {
  const mem = setup(t).scope('x', 'executor')
  const request = [msg('user', 'x'.repeat(6600)), ...pair('a', 'pwsh', `TICKET-A${dense}END-A`), ...pair('b', 'pwsh', `TICKET-B${dense}END-B`)]
  const view = mem.project(request, budget)
  assert.equal(mem.meter.overBudget, false)
  assert.equal(mem.meter.offloaded, 2)
  assert.match(view[2].content[0].text, /TICKET-A.*END-A/)
  assert.match(view[4].content[0].text, /TICKET-B.*END-B/)
})

test('short decision and bounded retrieval survive; never send a known impossible request', async t => {
  const context = setup(t), mem = context.scope('p', 'planner')
  const messages = [msg('user', 'X'.repeat(30000)), ...pair('a', 'orch_work', 'decision '.repeat(70)), ...pair('b', 'context', 'evidence '.repeat(60))]
  const view = mem.project(messages, budget)
  assert.match(view[2].content[0].text, /decision/)
  assert.match(view[4].content[0].text, /evidence/)
  const host = { context, attached: () => true }
  const ctx = { sessions: new Map([['p', { requestContext: () => budget }]]) }
  const handler = withOrchContext(ctx, host)
  const [chunk] = await Array.fromAsync(handler({ sessionId: 'p', ...budget, messages }, () => assert.fail('sent oversized prompt')))
  assert.equal(chunk.reason.failure.code, CONTEXT_WINDOW_EXCEEDED_CODE)
})

test('output cap equal to or above contextWindow is capped so the executor keeps a positive input budget', async t => {
  const context = setup(t)
  const advertised = { provider: 'mi', model: 'Kimi-K3-1-Pro', contextWindow: 1048576, maxTokens: 1048576 }
  const messages = [msg('user', 'minimal response test'), ...pair('a', 'read', 'small output')]
  const mem = context.scope('k3', 'executor')
  mem.project(messages, advertised)
  assert.ok(mem.meter.reserve < advertised.contextWindow)
  assert.ok(mem.meter.available > 0)
  assert.equal(mem.meter.overBudget, false)

  const host = { context, attached: () => true, executorSessions: new Set(['e']) }
  const ctx = { sessions: new Map([['e', { requestContext: () => advertised }]]) }
  const handler = withOrchContext(ctx, host)
  let dispatches = 0
  const chunks = await Array.fromAsync(handler({ sessionId: 'e', ...advertised, messages }, () => {
    dispatches++
    return [{ type: 'finish', reason: { kind: 'stop' } }]
  }))
  assert.equal(dispatches, 1)
  assert.equal(chunks.at(-1).reason.kind, 'stop')
  assert.equal(host.context.scope('e', 'executor').meter.overBudget, false)

  // A genuinely oversized prompt still fails closed, reporting the real non-negative input budget.
  const huge = [msg('user', 'X'.repeat(3_000_000))]
  const [failure] = await Array.fromAsync(handler({ sessionId: 'e', ...advertised, messages: huge }, () => assert.fail('sent oversized prompt')))
  assert.equal(failure.reason.failure.code, CONTEXT_WINDOW_EXCEEDED_CODE)
  assert.match(failure.reason.failure.message, /cannot fit required context in \d+ input tokens/)
})

test('stateful context belongs to the current route, not the parent, child or session history',async t=>{
  const context=setup(t), host={context,attached:()=>true,executorSessions:new Set(['child'])}
  const sessions=new Map([['parent',{}],['child',{header:{parentSession:'parent'}}]])
  const llm={resolveModelInfo:async()=>({context:{contextWindow:budget.contextWindow}})}
  const handler=withOrchContext({sessions,llm},host)
  const check=async (sessionId,provider)=>{
    const messages=[msg('user','X'.repeat(30000))]
    const req={sessionId,...budget,provider,messages}
    const [chunk]=await Array.fromAsync(handler(req,()=>[{type:'remote-received'}]))
    return chunk.reason?.failure?.code ?? chunk.type
  }
  for(const [a,b] of [['parent','child'],['child','parent']]) {
    assert.deepEqual(await Promise.all([check(a,'antigravity-acp'),check(b,'openai-codex')]),['remote-received',CONTEXT_WINDOW_EXCEEDED_CODE])
    assert.equal(await check(a,'xm'),CONTEXT_WINDOW_EXCEEDED_CODE)
  }
})

test('switch price anchor and usage on route change, retain edits and same-role pages', t => {
  const mem = setup(t).scope('x', 'executor')
  const messages = [msg('user', 'test'), ...pair('a', 'pwsh', 'abc😀def')]
  mem.project(messages, budget)
  const ids = [mem.execute({ action: 'inspect' }).entries[0].id]
  mem.usage({ inputTokens: 900, cacheReadTokens: 100 })
  mem.project(messages, budget)
  assert.ok(mem.meter.adjustment > 0)
  assert.equal(mem.meter.cache, '10%')
  mem.execute({ action: 'drop', ids })
  mem.project(messages, budget)
  assert.equal(mem.meter.adjustment, 0)
  mem.usage({ inputTokens: 900, cacheReadTokens: 100 })
  const next = mem.project(messages, { ...budget, provider: 'new' })
  assert.match(next[2].content[0].text, /dropped/)
  assert.equal(mem.meter.adjustment, 0)
  assert.equal(mem.meter.cache, null)
  const page = mem.execute({ action: 'read', ids, offset: 3, chars: 1 })
  assert.equal(page.text, '😀')
  assert.equal(page.nextOffset, 5)
})

test('project the selected pool candidate, never price with a stale larger route; omit only generated catalog', async t => {
  const context = setup(t), sent = [], agent = {}, session = { id: 'p', requestContext: () => ({ provider: 'a', model: 'big', contextWindow: 99000 }) }
  const db = { routeHealth: () => ({}), setFailover() {} }
  const host = { context, attached: () => true, plannerContext: () => ({ session, db, agent, activeId: 'llm:a/small', pool: [{ id: 'llm:a/small' }] }),
    plannerCatalog: async () => [{ id: 'llm:a/small' }], syncPlanner: async () => {} }
  const ctx = { sessions: new Map([['p', session]]), llm: { resolveModelInfo: async (_, model) => ({ context: { contextWindow: model === 'small' ? 10240 : 99000 } }),
    prepareCall: async config => ({ config, async *stream(target) { sent.push(target); yield { type: 'finish', reason: { kind: 'stop' } } } }) } }
  const handler = withOrchContext(ctx, host, createPlannerPool(ctx, host))
  const messages = [{ ...msg('user', 'generated'), source: { kind: 'skill-catalog' } }, msg('user', 'skill-catalog user wording'), ...pair('large', 'read', dense.repeat(3))]
  await Array.fromAsync(handler({ sessionId: 'p', provider: 'a', model: 'big', signal: new AbortController().signal, messages }, () => assert.fail('bypass')))
  assert.equal(sent.length, 1)
  assert.equal(context.scope('p', 'planner').meter.window, 10240)
  assert.deepEqual(sent[0].messages[0], messages[1])
  assert.match(sent[0].messages.at(-1).content[0].text, /offloaded/)
})
