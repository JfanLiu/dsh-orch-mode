import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createAcpBridge } from '../src/acp/bridge.mjs'
import { createTranscriptUsageTracker, mapAcpUsage } from '../src/acp/usage.mjs'
import { setDiagStateDir } from '../src/log.mjs'
import { createTurnRunner } from '../src/turn-runner.mjs'

test('createTranscriptUsageTracker streams per-step deltas, ignores prior history & partial lines, and reconciles exact remainder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-usage-test-'))
  const file = join(dir, 'transcript.jsonl')
  try {
    // Pre-existing turn rows before current prompt starts must not be re-counted
    writeFileSync(file, [
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', input_tokens: 10000, cache_read_tokens: 0, output_tokens: 500 }),
    ].join('\n') + '\n')

    const tracker = createTranscriptUsageTracker(file, { model: 'gemini-4-carbon' })
    assert.equal(tracker.takeStepUsage(), null)

    // Step 2 (tool-call 1) + half-written line without trailing newline
    appendFileSync(file, JSON.stringify({
      step_index: 2, type: 'PLANNER_RESPONSE', input_tokens: 4000, cache_read_tokens: 50000, output_tokens: 1200,
    }) + '\n{"step_index":3,"type":"PLANNER_')

    const s1 = tracker.takeStepUsage()
    assert.deepEqual(s1, {
      inputTokens: 4000,
      cacheReadTokens: 50000,
      outputTokens: 1200,
      totalTokens: 55200,
      model: 'gemini-4-carbon',
    })

    // Finish writing Step 3 + system CHECKPOINT
    appendFileSync(file, 'RESPONSE","input_tokens":1500,"cache_read_tokens":54000,"output_tokens":600}\n' + JSON.stringify({
      step_index: 4, type: 'CHECKPOINT', source: 'SYSTEM', input_tokens: 500, cache_read_tokens: 55000, output_tokens: 300,
    }) + '\n')

    const s2 = tracker.takeStepUsage()
    assert.deepEqual(s2, {
      inputTokens: 2000,
      cacheReadTokens: 109000,
      outputTokens: 900,
      totalTokens: 111900,
      model: 'gemini-4-carbon',
    })

    // Final wire result.usage includes Step 2 + Step 3 + Step 4 + final answer Step 5 (in: 2500, cr: 56000, out: 800, thought: 1900)
    const wire = mapAcpUsage({
      inputTokens: 8500,
      cachedReadTokens: 215000,
      outputTokens: 2900,
      thoughtTokens: 1900,
      totalTokens: 226400,
    }, { model: 'gemini-4-carbon' })

    const finalStep = tracker.reconcileFinal(wire)
    assert.deepEqual(finalStep, {
      inputTokens: 2500,
      cacheReadTokens: 56000,
      outputTokens: 800,
      reasoningTokens: 1900,
      totalTokens: 59300,
      model: 'gemini-4-carbon',
    })

    // Sum of all emitted steps equals wire usage to the exact single token
    assert.equal(s1.inputTokens + s2.inputTokens + finalStep.inputTokens, wire.inputTokens)
    assert.equal(s1.cacheReadTokens + s2.cacheReadTokens + finalStep.cacheReadTokens, wire.cacheReadTokens)
    assert.equal(s1.outputTokens + s2.outputTokens + finalStep.outputTokens, wire.outputTokens)
    assert.equal(s1.totalTokens + s2.totalTokens + finalStep.totalTokens, wire.totalTokens)
    assert.equal(finalStep.reasoningTokens, wire.reasoningTokens)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bridge.transcriptPathFor resolves brain transcript path safely and blocks traversal', () => {
  const bridge = createAcpBridge({
    homeDir: join(tmpdir(), 'agy-home'),
    geminiDir: '.gemini',
    appDataDir: 'agy-acp-probe',
  })
  const valid = bridge.transcriptPathFor('aaaa00d7-452a-4793-acd9-6a96ffb47baf')
  assert.ok(valid.endsWith(join('.gemini', 'agy-acp-probe', 'brain', 'aaaa00d7-452a-4793-acd9-6a96ffb47baf', '.system_generated', 'logs', 'transcript.jsonl')))
  assert.equal(bridge.transcriptPathFor('../escape'), null)
  assert.equal(bridge.transcriptPathFor(''), null)
})

test('turnRunner yields live usage on intermediate tool-call steps and preserves it if next step aborts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-tr-test-'))
  setDiagStateDir(dir)
  const sessionId = 'conv-live-01'
  const transcriptPath = join(dir, 'transcript.jsonl')
  try {
    let resolvePrompt
    const bridge = {
      getCachedCatalog: () => ({ capabilities: { image: true } }),
      transcriptPathFor: id => (id === sessionId ? transcriptPath : null),
      resetSession: async () => {},
      async prompt(opts) {
        opts.prepareContent?.(sessionId)
        const mcpUrl = opts.mcpServers[0].url
        const headers = Object.fromEntries(opts.mcpServers[0].headers.map(h => [h.name, h.value]))
        // Simulate Antigravity flushing step 1 tokens to transcript.jsonl BEFORE calling MCP tool
        appendFileSync(transcriptPath, JSON.stringify({
          step_index: 1, type: 'PLANNER_RESPONSE', input_tokens: 3200, cache_read_tokens: 40000, output_tokens: 900,
        }) + '\n')
        // Fire MCP tool call over HTTP
        void fetch(mcpUrl, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'orch_work', arguments: { mode: 'autonomous', instruction: 'run checks' } },
          }),
        }).catch(() => {})
        return await new Promise(res => { resolvePrompt = res })
      },
    }

    const runner = createTurnRunner({ bridge, batchWindowMs: 5 })
    const tools = [{ name: 'orch_work', description: 'delegate', parameters: { type: 'object', properties: {} } }]
    const chunks1 = []
    for await (const chunk of runner.stream({
      role: 'planner',
      sessionId: 'dsh-sess-1',
      model: 'gemini-4-carbon',
      tools,
      messages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'check status' }] }],
    })) {
      chunks1.push(chunk)
    }

    const usageChunk1 = chunks1.find(c => c.type === 'usage')
    assert.ok(usageChunk1, 'intermediate tool-call step must yield a live usage chunk')
    assert.deepEqual(usageChunk1.usage, {
      inputTokens: 3200,
      cacheReadTokens: 40000,
      outputTokens: 900,
      totalTokens: 44100,
      model: 'gemini-4-carbon',
    })
    const toolBlock = chunks1.find(c => c.type === 'block-end' && c.block?.type === 'tool-call')
    assert.ok(toolBlock)

    // Complete step 2 (final answer) and verify reconciliation
    setTimeout(() => {
      resolvePrompt({
        sessionId,
        stopReason: 'end_turn',
        text: 'All checks passed.',
        usage: mapAcpUsage({
          inputTokens: 5000,
          cachedReadTokens: 83000,
          outputTokens: 1400,
          thoughtTokens: 700,
          totalTokens: 89400,
        }, { model: 'gemini-4-carbon' }),
      })
    }, 10)

    const chunks2 = []
    for await (const chunk of runner.stream({
      role: 'planner',
      sessionId: 'dsh-sess-1',
      model: 'gemini-4-carbon',
      tools,
      messages: [
        { id: 'u1', role: 'user', content: [{ type: 'text', text: 'check status' }] },
        { id: 'a1', role: 'assistant', content: [toolBlock.block] },
        { id: 't1', role: 'tool', toolCallId: toolBlock.block.id, content: [{ type: 'text', text: 'done' }] },
      ],
    })) {
      chunks2.push(chunk)
    }

    const usageChunk2 = chunks2.find(c => c.type === 'usage')
    assert.deepEqual(usageChunk2?.usage, {
      inputTokens: 1800,
      cacheReadTokens: 43000,
      outputTokens: 500,
      reasoningTokens: 700,
      totalTokens: 45300,
      model: 'gemini-4-carbon',
    })

    await runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
