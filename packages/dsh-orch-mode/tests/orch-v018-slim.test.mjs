import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { POLICY_NOTICE, filterPlannerTools, isExternalMcpTool, isPlannerBlockedTool } from '../src/orch-policy.js'
import { compactEvidenceRefs, dedupeReportsAgainstText } from '../src/orch-exec-evidence.js'
import { createOrchHost } from '../src/orch-host.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'
import { wrapPlannerToolExecution } from '../src/orchestrator.js'

function makeSession(id = 'sess-slim-1') {
  return {
    id,
    seq: 1,
    header: { agentPreset: 'orchestrator' },
    requestHeader: () => ({ config: { provider: 'openai', model: 'gpt-5.4' } }),
    eventAt() {},
    events: () => [],
  }
}

function makeCtx(session) {
  const sessions = new Map([[session.id, session]])
  const agent = {
    id: session.id,
    session,
    status: 'idle',
    model: { current: () => ({ provider: 'openai', model: 'gpt-5.4' }), select: () => {} },
  }
  const agents = new Map([[session.id, agent]])
  const llm = {
    listProviders: () => [{ id: 'openai', name: 'OpenAI' }],
    listModels: async () => [{ id: 'gpt-5.4', name: 'GPT-5.4' }],
    sent: [],
    stream(options) {
      llm.sent.push(options)
      return (async function * () {
        yield { type: 'text-delta', index: 0, text: 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
    async prepareCall(config) {
      return { config: { provider: config.provider, model: config.model }, stream: options => llm.stream(options) }
    },
  }
  const services = { sessions, agents, llm }
  return { ctx: { get: key => services[key] }, agent, llm }
}

const drain = async iterable => {
  const chunks = []
  for await (const chunk of iterable) chunks.push(chunk)
  return chunks
}

const frozenRequest = (sessionId, tools) => Object.freeze({
  sessionId,
  provider: 'openai',
  model: 'gpt-5.4',
  tools: Object.freeze(tools),
  messages: Object.freeze([{ role: 'user', content: 'fix bug' }]),
  signal: new AbortController().signal,
})

test('readonly filters external MCP tools while native read-only and orch tools survive', () => {
  for (const name of ['mcp__feishu__bitable_ops', 'MCP__feishu__doc_read', 'mcp:feishu:calendar_ops', 'mcp__server__tool-6f2a1b9c']) {
    assert.equal(isExternalMcpTool(name), true, `expected external: ${name}`)
  }
  for (const name of ['read', 'glob', 'grep', 'read_image', 'working_directory', 'ask_user_question', 'present',
    'todo_write', 'create_goal', 'get_goal', 'update_goal', 'job_list', 'job_output', 'skill', 'web_fetch',
    'orch_work', 'orch_memory', 'mcp_dsh_orch_read', 'mcp_dsh_orch_orch_work', '']) {
    assert.equal(isExternalMcpTool(name), false, `expected native/own: ${name}`)
  }
  // Defensive: a loopback-projected name that still carries an external prefix stays external.
  assert.equal(isExternalMcpTool('mcp_dsh_orch_mcp__feishu__doc_read'), true)
  // The deny-list classification is unaffected by the external-MCP helper.
  assert.equal(isPlannerBlockedTool('mcp__feishu__write'), true)
  assert.equal(isPlannerBlockedTool('mcp_dsh_orch_read'), false)

  const filtered = filterPlannerTools([
    { name: 'read' }, { name: 'orch_work' }, { name: 'orch_memory' }, { name: 'write' }, { name: 'pwsh' },
    { name: 'mcp__feishu__bitable_ops' }, { name: 'mcp__feishu__doc_read' }, { name: 'mcp_dsh_orch_read' },
    { name: 'ask_user_question' }, { name: 'web_fetch' }, { name: 'report_to_planner' },
  ])
  assert.deepEqual(filtered.tools.map(t => t.name), [
    'read', 'orch_work', 'orch_memory', 'mcp_dsh_orch_read', 'ask_user_question', 'web_fetch', 'report_to_planner',
  ])
  assert.deepEqual(filtered.removed, ['write', 'pwsh', 'mcp__feishu__bitable_ops', 'mcp__feishu__doc_read'])
  assert.match(POLICY_NOTICE, /external MCP tool/i)
})

test('readonly llm/stream gate also hides external MCP tools from the planner request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-slim-gate-'))
  const session = makeSession('sess-slim-gate')
  const { ctx, llm } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const poolMiddleware = createPlannerPool(ctx, host)
  try {
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'readonly', scope: 'session' })
    const request = frozenRequest(session.id, [
      { name: 'read' }, { name: 'write' }, { name: 'orch_work' },
      { name: 'mcp__feishu__bitable_ops' }, { name: 'mcp__feishu__doc_read' }, { name: 'mcp__feishu__calendar_ops' },
    ])
    let nextCalls = 0
    await drain(poolMiddleware(request, () => { nextCalls += 1; return 'passthrough' }))
    assert.equal(nextCalls, 0, 'readonly must re-dispatch the gated request')
    assert.deepEqual(llm.sent[0].tools.map(t => t.name), ['read', 'orch_work'])
    assert.equal(llm.sent[0].messages[0].content[0].text, POLICY_NOTICE)
    assert.deepEqual(request.tools.map(t => t.name), [
      'read', 'write', 'orch_work', 'mcp__feishu__bitable_ops', 'mcp__feishu__doc_read', 'mcp__feishu__calendar_ops',
    ], 'the frozen request stays untouched')

    // Full mode passes external MCP tools through untouched.
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'full', scope: 'session' })
    const full = frozenRequest(session.id, [{ name: 'read' }, { name: 'mcp__feishu__bitable_ops' }])
    let forwarded = null
    const out = poolMiddleware(full, () => { forwarded = full; return 'passthrough' })
    assert.equal(out, 'passthrough')
    assert.equal(forwarded, full)
    assert.equal(llm.sent.length, 1, 'full policy must not re-dispatch')
  } finally {
    host.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('wrapPlannerToolExecution blocks planner-direct external MCP calls in readonly only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-slim-guard-'))
  const session = makeSession('sess-slim-guard')
  const { ctx, agent } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const executed = []
  const registry = {
    async execute(req) {
      executed.push(...req.calls.map(c => c.name))
      return {
        results: req.calls.map(c => ({ callId: c.id, name: c.name, result: { isError: false, content: [{ type: 'text', text: `ran:${c.name}` }] } })),
        concluded: false,
      }
    },
  }
  const unwrap = wrapPlannerToolExecution(registry, host)
  try {
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'readonly', scope: 'session' })
    const batch1 = await registry.execute({
      agent,
      calls: [
        { id: 'c1', name: 'read', arguments: '{}' },
        { id: 'c2', name: 'mcp__feishu__bitable_ops', arguments: '{}' },
        { id: 'c3', name: 'orch_memory', arguments: '{}' },
      ],
    })
    assert.deepEqual(executed, ['read', 'orch_memory'])
    assert.equal(batch1.results[1].result.isError, true)
    assert.match(batch1.results[1].result.content[0].text, /read-only constraint/i)

    const state = await host.rpc('orch/state', { sessionId: session.id })
    assert.deepEqual(state.value.toolStats, { plannerRead: 1, plannerWrite: 0, plannerBlocked: 1, delegations: 0, executorTools: 0 })

    await host.rpc('orch/policy', { sessionId: session.id, mode: 'full', scope: 'session' })
    const batch2 = await registry.execute({ agent, calls: [{ id: 'c4', name: 'mcp__feishu__bitable_ops', arguments: '{}' }] })
    assert.equal(batch2.results[0].result.isError, false)
    assert.deepEqual(executed, ['read', 'orch_memory', 'mcp__feishu__bitable_ops'])
    const state2 = await host.rpc('orch/state', { sessionId: session.id })
    assert.equal(state2.value.toolStats.plannerWrite, 1)
  } finally {
    unwrap()
    host.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('dedupeReportsAgainstText drops report bodies that restate the final text', () => {
  const text = 'Implemented the readonly MCP filter in orch-policy.js and added regression tests for both packages; all 70 tests pass.'
  // identical summary keeps only ref/question metadata
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: text, ref: 'x:31', question: 'keep?' }], text),
    [{ ref: 'x:31', question: 'keep?' }],
  )
  // whitespace-only differences still count as identical
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: `  ${text}  \n`, ref: 'x:31' }], text),
    [{ ref: 'x:31' }],
  )
  // fully contained (either direction) is redundant
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: text.slice(0, 60), ref: 'x:30' }], text),
    [{ ref: 'x:30' }],
  )
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: `${text}\nAlso updated the notice.` }], text),
    [],
  )
  // near-duplicate with one small change is redundant (bigram similarity)
  const tweaked = text.replace('regression', 'regressions')
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: tweaked, ref: 'x:32' }], text),
    [{ ref: 'x:32' }],
  )
  // genuinely different summaries survive untouched
  const distinct = { summary: 'Paused at the checkpoint: the external planner route is still warming up.', ref: 'x:33' }
  assert.deepEqual(dedupeReportsAgainstText([distinct], text), [distinct])
  // no text or no reports pass through
  assert.deepEqual(dedupeReportsAgainstText([{ summary: text }], ''), [{ summary: text }])
  assert.deepEqual(dedupeReportsAgainstText([], text), [])
  // multiple reports dedupe independently
  assert.deepEqual(
    dedupeReportsAgainstText([{ summary: 'Unrelated early milestone.', ref: 'x:29' }, { summary: text, ref: 'x:31' }], text),
    [{ summary: 'Unrelated early milestone.', ref: 'x:29' }, { ref: 'x:31' }],
  )
})

test('compactEvidenceRefs collapses long consecutive runs and keeps key refs listed', () => {
  assert.deepEqual(compactEvidenceRefs(['x:1', 'x:2', 'x:3']), { refs: ['x:1', 'x:2', 'x:3'] })
  assert.deepEqual(compactEvidenceRefs(['x:1', 'x:1', 'x:2']), { refs: ['x:1', 'x:2'] })
  assert.deepEqual(compactEvidenceRefs(['y:1', 'x:1']), { refs: ['x:1'] })

  const consecutive = Array.from({ length: 33 }, (_, i) => `x:${209 + i}`)
  assert.deepEqual(compactEvidenceRefs(consecutive), { refs: [], refsRange: 'x:209..x:241' })

  // two separated runs each fold into one range once the list exceeds 8 refs
  const runs = [...Array.from({ length: 5 }, (_, i) => `x:${209 + i}`), ...Array.from({ length: 5 }, (_, i) => `x:${218 + i}`)]
  assert.deepEqual(compactEvidenceRefs(runs), { refs: [], refsRange: 'x:209..x:213, x:218..x:222' })

  // failure and answer refs stay individually listed next to the range
  const kept = compactEvidenceRefs(consecutive, ['x:215', 'x:241'])
  assert.deepEqual(kept, { refs: ['x:215', 'x:241'], refsRange: 'x:209..x:241' })

  // a short run stays individual; a run of two never becomes a range
  const mixed = ['x:1', 'x:2', ...Array.from({ length: 7 }, (_, i) => `x:${10 + i}`)]
  assert.deepEqual(compactEvidenceRefs(mixed), { refs: ['x:1', 'x:2'], refsRange: 'x:10..x:16' })
})
