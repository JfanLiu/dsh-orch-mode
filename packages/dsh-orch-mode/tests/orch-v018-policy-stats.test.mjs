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
  const llm = {
    listProviders: () => [{ id: 'openai', name: 'OpenAI' }],
    listModels: async () => [{ id: 'gpt-5.4', name: 'GPT-5.4' }],
  }
  const services = { sessions, agents, llm }
  return {
    ctx: { get: key => services[key] },
    agent,
  }
}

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
  assert.equal(msgs1[1].role, 'system')
  assert.equal(msgs1[1].content[0].text, POLICY_NOTICE)
  const msgs2 = appendPolicyNotice(msgs1)
  assert.equal(msgs2.length, 2)

  const dir = mkdtempSync(join(tmpdir(), 'orch-policy-'))
  try {
    const defaults = createPolicyDefaults(dir)
    assert.equal(defaults.read().plannerTools, 'readonly')
    defaults.save('full')
    assert.equal(defaults.read().plannerTools, 'full')
    writeFileSync(defaults.file, '{corrupt json')
    assert.equal(defaults.read().plannerTools, 'readonly')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('orch/policy RPC and llm/stream gate filter tools in readonly mode and pass through in full mode', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-host-policy-'))
  const session = makeSession()
  const { ctx } = makeCtx(session)
  const host = createOrchHost({ ctx, root: dir })
  const poolMiddleware = createPlannerPool(ctx, host)
  try {
    const initial = await host.rpc('orch/state', { sessionId: session.id })
    assert.equal(initial.ok, true)
    assert.equal(initial.value.plannerPolicy.mode, 'readonly')
    assert.deepEqual(initial.value.toolStats, {
      plannerRead: 0,
      plannerWrite: 0,
      plannerBlocked: 0,
      delegations: 0,
      executorTools: 0,
    })

    // Single-model request under readonly: write/pwsh stripped and notice appended.
    const reqReadonly = {
      sessionId: session.id,
      provider: 'openai',
      model: 'gpt-5.4',
      tools: [{ name: 'read' }, { name: 'write' }, { name: 'pwsh' }, { name: 'orch_work' }],
      messages: [{ role: 'user', content: 'fix bug' }],
      signal: new AbortController().signal,
    }
    let forwarded = null
    poolMiddleware(reqReadonly, () => { forwarded = reqReadonly; return 'ok' })
    assert.deepEqual(forwarded.tools.map(t => t.name), ['read', 'orch_work'])
    assert.equal(forwarded.messages.at(-1).role, 'system')
    assert.equal(forwarded.messages.at(-1).content[0].text, POLICY_NOTICE)

    // Switch session policy to full via RPC.
    const switched = await host.rpc('orch/policy', { sessionId: session.id, mode: 'full', scope: 'session' })
    assert.equal(switched.ok, true)
    assert.equal(switched.value.plannerPolicy.mode, 'full')
    assert.equal(switched.value.plannerPolicy.scope, 'session')

    const reqFull = {
      sessionId: session.id,
      provider: 'openai',
      model: 'gpt-5.4',
      tools: [{ name: 'read' }, { name: 'write' }, { name: 'pwsh' }, { name: 'orch_work' }],
      messages: [{ role: 'user', content: 'fix bug' }],
      signal: new AbortController().signal,
    }
    poolMiddleware(reqFull, () => 'ok')
    assert.deepEqual(reqFull.tools.map(t => t.name), ['read', 'write', 'pwsh', 'orch_work'])
    assert.equal(reqFull.messages.length, 1)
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
