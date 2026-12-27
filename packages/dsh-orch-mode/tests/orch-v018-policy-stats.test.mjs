import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  POLICY_NOTICE,
  appendPolicyNotice,
  createPolicyDefaults,
  filterPlannerTools,
  isPlannerBlockedTool,
  normalizePolicyMode,
} from '../src/orch-policy.js'
import { openOrchStore } from '../src/orch-store.js'
import { createOrchHost } from '../src/orch-host.js'
import { createPlannerPool } from '../src/orch-planner-pool.js'
import { wrapPlannerToolExecution } from '../src/orchestrator.js'

function makeSession(id = 'sess-policy-1') {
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
    model: {
      current: () => ({ provider: 'openai', model: 'gpt-5.4' }),
      select: () => {},
    },
  }
  const agents = new Map([[session.id, agent]])
  const streamOf = chunks => (async function * () { for (const chunk of chunks) yield chunk })()
  const llm = {
    listProviders: () => [{ id: 'openai', name: 'OpenAI' }],
    listModels: async () => [{ id: 'gpt-5.4', name: 'GPT-5.4' }],
    // Every waterfall pass is recorded, so a policy re-dispatch stays observable.
    sent: [],
    stream(options) {
      llm.sent.push(options)
      return streamOf([{ type: 'text-delta', index: 0, text: 'ok' }, { type: 'finish', reason: { kind: 'stop' } }])
    },
    async prepareCall(config) {
      return { config: { provider: config.provider, model: config.model }, stream: options => llm.stream(options) }
    },
  }
  const services = { sessions, agents, llm }
  return {
    ctx: { get: key => services[key] },
    agent,
    llm,
  }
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

test('orch-policy classifies write/command tools including MCP prefixes and defaults to readonly', () => {
  assert.equal(normalizePolicyMode('readonly'), 'readonly')
  assert.equal(normalizePolicyMode('FULL'), 'full')
  assert.equal(normalizePolicyMode(''), null)
  assert.equal(normalizePolicyMode('strict'), undefined)

  for (const name of ['write', 'Edit', 'PWSH', 'bash', 'run_command', 'create_worktree', 'mcp__dsh_orch__write', 'mcp:dsh:pwsh', 'mcp_dsh_orch_edit']) {
    assert.equal(isPlannerBlockedTool(name), true, `expected blocked: ${name}`)
  }
  for (const name of ['read', 'glob', 'grep', 'orch_work', 'orch_memory', 'ask_user_question', 'mcp_dsh_orch_read']) {
    assert.equal(isPlannerBlockedTool(name), false, `expected allowed: ${name}`)
  }

  const filtered = filterPlannerTools([
    { name: 'read' },
    { name: 'write' },
    { name: 'orch_work' },
    { name: 'pwsh' },
    { name: 'mcp_dsh_orch_edit' },
  ])
  assert.deepEqual(filtered.tools.map(t => t.name), ['read', 'orch_work'])
  assert.deepEqual(filtered.removed, ['write', 'pwsh', 'mcp_dsh_orch_edit'])

  const msgs1 = appendPolicyNotice([{ role: 'user', content: 'hi' }])
  assert.equal(msgs1.length, 2)
  assert.equal(msgs1[0].role, 'system')
  assert.equal(msgs1[0].content[0].text, POLICY_NOTICE)
  const msgs2 = appendPolicyNotice(msgs1)
  assert.equal(msgs2.length, 2)
  const sys = { role: 'system', content: 'agent prompt' }
  const turn = [sys, { role: 'user', content: 'hi' }]
  const base = appendPolicyNotice(turn)
  const followup = appendPolicyNotice([...turn, { role: 'assistant', content: 'reply' }])
  assert.deepEqual(followup.slice(0, base.length), base)
  assert.equal(base[0], sys)
  assert.equal(base[1].content[0].text, POLICY_NOTICE)
  assert.equal(appendPolicyNotice(followup), followup)

  const dir = mkdtempSync(join(tmpdir(), 'orch-policy-'))
  try {
    const defaults = createPolicyDefaults(dir)
    assert.equal(defaults.read().plannerTools, 'full')
    defaults.save('readonly')
    assert.equal(defaults.read().plannerTools, 'readonly')
    writeFileSync(defaults.file, '{corrupt json')
    assert.equal(defaults.read().plannerTools, 'full')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('orch/policy RPC and llm/stream gate filter tools on a frozen request by re-dispatch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-host-policy-'))
  const session = makeSession()
  const { ctx, llm } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const poolMiddleware = createPlannerPool(ctx, host)
  try {
    const initial = await host.rpc('orch/state', { sessionId: session.id })
    assert.equal(initial.ok, true)
    assert.equal(initial.value.plannerPolicy.mode, 'full')
    assert.deepEqual(initial.value.toolStats, {
      plannerRead: 0,
      plannerWrite: 0,
      plannerBlocked: 0,
      delegations: 0,
      executorTools: 0,
    })

    // Switch explicitly to readonly to verify gating behavior.
    const toReadonly = await host.rpc('orch/policy', { sessionId: session.id, mode: 'readonly', scope: 'session' })
    assert.equal(toReadonly.ok, true)
    assert.equal(toReadonly.value.plannerPolicy.mode, 'readonly')

    // DSH freezes the loop-owned request; the gate must never write to it, so the
    // filtered request is re-dispatched through the same waterfall instead.
    const reqReadonly = frozenRequest(session.id, [{ name: 'read' }, { name: 'write' }, { name: 'pwsh' }, { name: 'orch_work' }])
    let nextCalls = 0
    const chunks = await drain(poolMiddleware(reqReadonly, () => { nextCalls += 1; return 'passthrough' }))
    assert.equal(nextCalls, 0, 'readonly must not fall through to the untouched request')
    assert.deepEqual(chunks.map(c => c.type), ['text-delta', 'finish'])
    assert.equal(llm.sent.length, 1)
    const sent = llm.sent[0]
    assert.deepEqual(sent.tools.map(t => t.name), ['read', 'orch_work'])
    assert.equal(sent.messages[0].role, 'system')
    assert.equal(sent.messages[0].content[0].text, POLICY_NOTICE)
    assert.equal(sent.sessionId, session.id)
    assert.equal(sent.provider, 'openai')
    assert.equal(sent.__orchPlannerManaged, undefined, 're-dispatch is guarded by AsyncLocalStorage, not a request marker')
    assert.deepEqual(reqReadonly.tools.map(t => t.name), ['read', 'write', 'pwsh', 'orch_work'])
    assert.equal(reqReadonly.messages.length, 1)

    // A configured speedMode only changes how the same gated request is dispatched.
    const speedHost = { ...host, plannerSpeedMode: () => ({ route: { provider: 'openai', model: 'gpt-5.4' }, speedMode: 'fast' }) }
    const speedChunks = await drain(createPlannerPool(ctx, speedHost)(reqReadonly, () => { nextCalls += 1; return 'passthrough' }))
    assert.equal(nextCalls, 0)
    assert.equal(speedChunks.at(-1).type, 'finish')
    assert.equal(llm.sent.length, 2)
    assert.deepEqual(llm.sent[1].tools.map(t => t.name), ['read', 'orch_work'])
    assert.equal(llm.sent[1].messages[0].content[0].text, POLICY_NOTICE)

    // Switch session policy to full via RPC: nothing is gated and the pass-through is intact.
    const switched = await host.rpc('orch/policy', { sessionId: session.id, mode: 'full', scope: 'session' })
    assert.equal(switched.ok, true)
    assert.equal(switched.value.plannerPolicy.mode, 'full')
    assert.equal(switched.value.plannerPolicy.scope, 'session')

    const reqFull = frozenRequest(session.id, [{ name: 'read' }, { name: 'write' }, { name: 'pwsh' }, { name: 'orch_work' }])
    const before = llm.sent.length
    let forwarded = null
    const out = poolMiddleware(reqFull, () => { forwarded = reqFull; return 'passthrough' })
    assert.equal(out, 'passthrough')
    assert.equal(forwarded, reqFull)
    assert.equal(llm.sent.length, before, 'full policy must not re-dispatch')
    assert.equal(reqFull.messages.length, 1)
  } finally {
    host.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('planner pool failover sees the gated tools and never mutates the frozen request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-pool-policy-'))
  const session = makeSession('sess-pool-policy')
  const { ctx, agent, llm } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const catalog = [{ id: 'llm:openai/gpt-5.4', provider: 'openai', model: 'gpt-5.4', roles: ['planner', 'executor'] }]
  const failovers = []
  const db = { routeHealth: () => ({}), options: () => ({}), setFailover: (...args) => failovers.push(args) }
  const poolHost = {
    applyPlannerPolicy: host.applyPlannerPolicy,
    plannerSpeedMode: () => null,
    plannerCatalog: async () => catalog,
    syncPlanner: async () => {},
    externalPlannerService: () => null,
    plannerContext: request => request.sessionId === session.id
      ? { session, agent, db, pool: [{ id: 'llm:openai/gpt-5.4' }], activeId: 'llm:openai/gpt-5.4', catalog }
      : null,
  }
  try {
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'readonly', scope: 'session' })
    const request = frozenRequest(session.id, [{ name: 'read' }, { name: 'write' }, { name: 'pwsh' }])
    const chunks = await drain(createPlannerPool(ctx, poolHost)(request, () => 'unused'))
    assert.deepEqual(chunks.map(c => c.type), ['text-delta', 'finish'])
    assert.equal(llm.sent.length, 1)
    assert.deepEqual(llm.sent[0].tools.map(t => t.name), ['read'])
    assert.equal(llm.sent[0].messages[0].content[0].text, POLICY_NOTICE)
    assert.equal(llm.sent[0].__orchPlannerManaged, true)
    assert.deepEqual(request.tools.map(t => t.name), ['read', 'write', 'pwsh'])
    assert.equal(request.messages.length, 1)
    assert.deepEqual(failovers, [])
  } finally {
    host.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('wrapPlannerToolExecution hard-blocks planner writes in readonly, counts division stats, and persists across reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-exec-guard-'))
  const session = makeSession('sess-guard-1')
  const { ctx, agent } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const executed = []
  const registry = {
    async execute(req) {
      executed.push(...req.calls.map(c => c.name))
      return {
        results: req.calls.map(c => ({
          callId: c.id,
          name: c.name,
          result: { isError: false, content: [{ type: 'text', text: `ran:${c.name}` }] },
        })),
        concluded: false,
      }
    },
  }
  const unwrap = wrapPlannerToolExecution(registry, host)
  try {
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'readonly', scope: 'session' })
    // Mixed batch under readonly: read runs, write is blocked, orch_memory runs without incrementing plannerRead.
    const batch1 = await registry.execute({
      agent,
      calls: [
        { id: 'c1', name: 'read', arguments: '{}' },
        { id: 'c2', name: 'write', arguments: '{}' },
        { id: 'c3', name: 'orch_memory', arguments: '{}' },
      ],
    })
    assert.deepEqual(executed, ['read', 'orch_memory'])
    assert.equal(batch1.results.length, 3)
    assert.equal(batch1.results[0].callId, 'c1')
    assert.equal(batch1.results[0].result.isError, false)
    assert.equal(batch1.results[1].callId, 'c2')
    assert.equal(batch1.results[1].result.isError, true)
    assert.match(batch1.results[1].result.content[0].text, /read-only constraint/i)
    assert.equal(batch1.results[2].callId, 'c3')

    // Switch to full mode: write now executes and increments plannerWrite.
    await host.rpc('orch/policy', { sessionId: session.id, mode: 'full', scope: 'session' })
    const batch2 = await registry.execute({
      agent,
      calls: [{ id: 'c4', name: 'pwsh', arguments: '{}' }],
    })
    assert.equal(batch2.results[0].result.isError, false)
    assert.deepEqual(executed, ['read', 'orch_memory', 'pwsh'])

    // Verify stats in orch/state and after reopening SQLite store.
    const st = await host.rpc('orch/state', { sessionId: session.id })
    assert.deepEqual(st.value.toolStats, {
      plannerRead: 1,
      plannerWrite: 1,
      plannerBlocked: 1,
      delegations: 0,
      executorTools: 0,
    })

    host.dispose()
    const reopened = openOrchStore(dir, session.id)
    try {
      assert.equal(reopened.plannerPolicyOverride(), 'full')
      assert.deepEqual(reopened.plannerStats(), {
        plannerRead: 1,
        plannerWrite: 1,
        plannerBlocked: 1,
        delegations: 0,
        executorTools: 0,
      })
    } finally {
      reopened.close()
    }
  } finally {
    unwrap()
    rmSync(dir, { recursive: true, force: true })
  }
})
