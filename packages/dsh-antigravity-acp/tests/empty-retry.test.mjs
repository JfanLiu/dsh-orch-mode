import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setDiagStateDir } from '../src/log.mjs'
import { createTurnRunner } from '../src/turn-runner.mjs'

test('turnRunner silently retries once on empty end_turn completion and merges usage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-empty-retry-'))
  setDiagStateDir(dir)
  try {
    const seenCalls = []
    const bridge = {
      getCachedCatalog: () => ({ capabilities: { image: true } }),
      transcriptPathFor: () => null,
      resetSession: async () => {},
      async prompt(opts) {
        const blocks = opts.prepareContent ? await opts.prepareContent('acp-sess-42') : opts.contentBlocks
        seenCalls.push({ acpSessionId: opts.acpSessionId, blocks })
        if (seenCalls.length === 1) {
          // Transient backend empty end_turn (no text, no reasoning, no tool call)
          return {
            sessionId: 'acp-sess-42',
            stopReason: 'end_turn',
            text: '',
            usage: { inputTokens: 1000, outputTokens: 0, totalTokens: 1000 },
          }
        }
        opts.onEvent?.({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Self-healed planner reply!' },
        })
        return {
          sessionId: 'acp-sess-42',
          stopReason: 'end_turn',
          text: 'Self-healed planner reply!',
          usage: { inputTokens: 1200, outputTokens: 80, totalTokens: 1280 },
        }
      },
    }

    const runner = createTurnRunner({ bridge, batchWindowMs: 0 })
    const chunks = []
    for await (const chunk of runner.stream({
      role: 'planner',
      sessionId: 'dsh-empty-1',
      model: 'gemini-3.1-pro-high',
      tools: [{ name: 'orch_work', description: 'delegate', parameters: { type: 'object', properties: {} } }],
      messages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'Plan the release' }] }],
    })) {
      chunks.push(chunk)
    }

    assert.equal(seenCalls.length, 2, 'must silently retry once after empty end_turn')
    assert.equal(seenCalls[1].acpSessionId, 'acp-sess-42', 'retry must resume confirmed ACP session')
    const textDeltas = chunks.filter(c => c.type === 'text-delta').map(c => c.text).join('')
    assert.equal(textDeltas, 'Self-healed planner reply!')
    const usageChunks = chunks.filter(c => c.type === 'usage')
    assert.equal(usageChunks.length, 1, 'must emit a single merged usage chunk')
    assert.deepEqual(usageChunks[0].usage, {
      inputTokens: 2200,
      outputTokens: 80,
      totalTokens: 2280,
    })
    const finish = chunks.find(c => c.type === 'finish')
    assert.deepEqual(finish, { type: 'finish', reason: { kind: 'stop' } })

    await runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('turnRunner caps empty end_turn auto-retry at 1 attempt so persistent empty responses terminate cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-empty-cap-'))
  setDiagStateDir(dir)
  try {
    let calls = 0
    const bridge = {
      getCachedCatalog: () => ({ capabilities: { image: true } }),
      transcriptPathFor: () => null,
      resetSession: async () => {},
      async prompt(opts) {
        calls += 1
        opts.prepareContent?.('acp-sess-empty')
        return {
          sessionId: 'acp-sess-empty',
          stopReason: 'end_turn',
          text: '',
        }
      },
    }

    const runner = createTurnRunner({ bridge, batchWindowMs: 0 })
    const chunks = []
    for await (const chunk of runner.stream({
      role: 'planner',
      sessionId: 'dsh-empty-2',
      model: 'gemini-3.1-pro-high',
      tools: [{ name: 'orch_work', description: 'delegate', parameters: { type: 'object', properties: {} } }],
      messages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    })) {
      chunks.push(chunk)
    }

    assert.equal(calls, 2, 'must attempt at most 1 retry (2 total calls)')
    assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
    await runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
