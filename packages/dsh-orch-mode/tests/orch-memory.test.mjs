import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { operatorBox } from '../src/orch-exec-tools.js'
import { recallEvidence, searchBoth } from '../src/orch-memory.js'
import { openOrchStore, usageSample } from '../src/orch-store.js'

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'orch-mem-test-'))
  const store = openOrchStore(dir, 'session-test-01')
  for (let i = 1; i <= 12; i++) {
    store.record({ type: 'evidence', text: `executor record #${i} token=684d3979 ROUND2` })
  }
  const events = Array.from({ length: 15 }, (_, seq) => ({
    seq,
    time: 1700000000000 + seq * 1000,
    type: 'user/message',
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: `planner message #${seq} ROUND2 684d3979` }],
    },
  }))
  const session = {
    id: 'session-test-01',
    seq: events.length,
    eventAt: i => events[i],
  }
  return {
    store,
    session,
    search: opts => searchBoth(session, store, opts),
    cleanup: () => { store.close(); rmSync(dir, { recursive: true, force: true }) },
  }
}

test('OpenAI/Codex strict-schema empty placeholders do not deadlock range or query calls', () => {
  const fx = makeFixture()
  try {
    // Exact payload shapes captured from production executor-replay sqlite
    const rangeRes = recallEvidence(
      { range: 'p:8..p:10', refs: [], pages: [], query: '', scope: 'planner', limit: 3 },
      fx.search,
      fx.session.seq - 1,
    )
    assert.deepEqual(rangeRes.records.map(r => r.ref), ['p:8', 'p:9', 'p:10'])

    const queryRes = recallEvidence(
      { range: '', refs: [], pages: [], query: '684d3979', scope: 'both', limit: 8 },
      fx.search,
      fx.session.seq - 1,
    )
    assert.equal(queryRes.records.length, 8)

    const allEmptyRes = recallEvidence(
      { range: '', refs: [], pages: [], query: '', scope: 'executor', limit: 4 },
      fx.search,
      fx.session.seq - 1,
    )
    assert.equal(allEmptyRes.records.length, 4)
  } finally {
    fx.cleanup()
  }
})

test('Open-weights / gateway null placeholders and shorthand single refs succeed cleanly', () => {
  const fx = makeFixture()
  try {
    const nullFilled = recallEvidence(
      { range: 'x:2..x:4', refs: null, pages: null, query: null, scope: null, limit: null },
      fx.search,
      fx.session.seq - 1,
    )
    assert.deepEqual(nullFilled.records.map(r => r.ref), ['x:2', 'x:3', 'x:4'])

    // Single-ref range shorthand "x:5" and compact "x:5..7"
    const singleShorthand = recallEvidence({ range: ' x:5 ' }, fx.search, fx.session.seq - 1)
    assert.deepEqual(singleShorthand.records.map(r => r.ref), ['x:5'])

    const compactShorthand = recallEvidence({ range: 'x:5..7' }, fx.search, fx.session.seq - 1)
    assert.deepEqual(compactShorthand.records.map(r => r.ref), ['x:5', 'x:6', 'x:7'])

    // Single element refs array (no artificial rejection)
    const singleRefs = recallEvidence({ refs: ['x:6'], query: null }, fx.search, fx.session.seq - 1)
    assert.deepEqual(singleRefs.records.map(r => r.ref), ['x:6'])

    // Pages with null offset/end
    const pagesNull = recallEvidence(
      { pages: [{ ref: 'x:3', offset: 0, end: null }], range: null, query: '' },
      fx.search,
      fx.session.seq - 1,
    )
    assert.deepEqual(pagesNull.records.map(r => r.ref), ['x:3'])

    // Range limit > 8 clamps to 8 and emits nextRange instead of throwing
    const clamped = recallEvidence({ range: 'x:1..x:12', limit: 12 }, fx.search, fx.session.seq - 1)
    assert.equal(clamped.records.length, 8)
    assert.equal(clamped.nextRange, 'x:9..x:12')
  } finally {
    fx.cleanup()
  }
})

test('Genuine multi-selector conflicts are rejected with concrete JSON examples (never silently dropped)', () => {
  const fx = makeFixture()
  try {
    assert.throws(
      () => recallEvidence({ range: 'p:8..p:10', query: 'ROUND2' }, fx.search, fx.session.seq - 1),
      /Pass only one selector per orch_memory call/,
    )
    assert.throws(
      () => recallEvidence({ refs: ['x:1', 'x:2'], query: 'ROUND2' }, fx.search, fx.session.seq - 1),
      /Pass only one selector per orch_memory call/,
    )
  } finally {
    fx.cleanup()
  }
})

test('operatorBox strips empty/null placeholders on orch_memory and empty workdir/path before schema validation', async () => {
  const dispatched = []
  const tools = new Map([
    ['orch_memory', { name: 'orch_memory', parameters: { type: 'object', properties: {} } }],
    ['grep', { name: 'grep', parameters: { type: 'object', properties: {} } }],
  ])
  const agent = {
    id: 'session-1',
    session: { id: 'session-1' },
    ctx: {
      tools: {
        schemas: () => [...tools.values()],
        executable: name => tools.get(name),
        execute: async ({ calls }) => {
          dispatched.push(JSON.parse(calls[0].arguments))
          return {
            results: [{
              callId: calls[0].id,
              result: { isError: false, content: [{ type: 'text', text: 'ok' }] },
            }],
          }
        },
      },
      fs: {
        resolve: async (p, { cwd } = {}) => (cwd ? `${cwd}/${p}` : p),
        contains: () => true,
        processPath: p => p,
      },
      sandboxPolicy: { resolve: () => ({ workspaceRoot: '/ws', mode: 'workspace-write' }) },
      workingDirectory: { get: () => '/ws' },
    },
  }
  const box = operatorBox({
    agent,
    toolContext: { agent, toolSet: new Set(['orch_memory', 'grep']) },
    allowedTools: null,
    access: 'workspace',
    signal: new AbortController().signal,
  })

  const memRes = await box.execute({
    id: 'c1',
    name: 'orch_memory',
    arguments: JSON.stringify({ range: 'x:1..x:3', refs: [], pages: [], query: '', scope: '', limit: null }),
  })
  assert.equal(memRes.isError, false)
  assert.deepEqual(dispatched[0], { range: 'x:1..x:3' })

  const grepRes = await box.execute({
    id: 'c2',
    name: 'grep',
    arguments: JSON.stringify({ pattern: 'foo', path: '' }),
  })
  assert.equal(grepRes.isError, false)
  assert.equal(dispatched[1].path, '/ws/.')
})

test('usageSample ignores all-zero ghost usage reports while preserving cached zero-uncached samples', () => {
  const ghost = usageSample({ inputTokens: 0, outputTokens: 0 })
  assert.equal(ghost.calls, 1)
  assert.equal(ghost.reported, 0)

  const cachedOnly = usageSample({ inputTokens: 0, cacheReadTokens: 4096, outputTokens: 32 })
  assert.equal(cachedOnly.reported, 1)
  assert.equal(cachedOnly.cacheRead, 4096)
  assert.equal(cachedOnly.output, 32)
})
