import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { abortReasonText, toAbortError, throwIfAborted } from '../src/abort.mjs'
import { setDiagStateDir } from '../src/log.mjs'
import { createTurnRunner } from '../src/turn-runner.mjs'

test('ACP abort reasons render as readable Errors and never as [object Object]', () => {
  const dshUserAbort = { kind: 'user' }
  assert.equal(abortReasonText(dshUserAbort), 'Aborted by the user')
  const error = toAbortError(dshUserAbort)
  assert.ok(error instanceof Error)
  assert.equal(error.message, 'Aborted by the user')
  assert.equal(error.code, 'ABORTED')
  assert.equal(abortReasonText({ type: 'timeout' }), 'Aborted (timeout)')
  assert.equal(abortReasonText('plain text reason'), 'plain text reason')
  assert.equal(abortReasonText({}), 'Operation aborted')
  const controller = new AbortController()
  controller.abort(dshUserAbort)
  assert.throws(() => throwIfAborted(controller.signal), thrown => {
    assert.ok(thrown instanceof Error)
    assert.equal(thrown.message, 'Aborted by the user')
    return true
  })
  throwIfAborted(new AbortController().signal)
  throwIfAborted(undefined)
})

test('a cancelled planner turn aborts readably and the next turn prompts the model again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acp-cancel-'))
  setDiagStateDir(dir)
  const tools = [{ name: 'orch_work', description: 'delegate', parameters: { type: 'object', properties: {} } }]
  const messages = [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'continue the work' }] }]
  try {
    let calls = 0
    const bridge = {
      getCachedCatalog: () => ({ capabilities: { image: true } }),
      transcriptPathFor: () => null,
      resetSession: async () => {},
      async prompt(options) {
        calls += 1
        if (calls === 1) {
          // A cancelled turn: the CLI never answers, DSH aborts the turn signal.
          await new Promise(resolve => options.signal?.addEventListener('abort', resolve, { once: true }))
          return { sessionId: 'acp-cancel-1', stopReason: 'cancelled', text: '' }
        }
        options.prepareContent?.('acp-cancel-2')
        options.onEvent?.({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Back online.' } })
        return { sessionId: 'acp-cancel-2', stopReason: 'end_turn', text: 'Back online.' }
      },
    }
    const runner = createTurnRunner({ bridge, batchWindowMs: 0 })
    const controller = new AbortController()
    const cancelled = (async () => {
      const chunks = []
      for await (const chunk of runner.stream({
        role: 'planner', sessionId: 'dsh-cancel-1', model: 'gemini-3.1-pro-high',
        tools, messages, signal: controller.signal,
      })) chunks.push(chunk)
      return chunks
    })()
    await new Promise(resolve => setTimeout(resolve, 20))
    controller.abort({ kind: 'user' })

    await assert.rejects(cancelled, thrown => {
      assert.ok(thrown instanceof Error, 'a cancelled turn must fail with a real Error')
      assert.notEqual(thrown.message, '[object Object]')
      assert.match(thrown.message, /aborted/i)
      return true
    })

    // The cancelled prompt must not be reused: the retry prompts the model again.
    const retryChunks = []
    for await (const chunk of runner.stream({
      role: 'planner', sessionId: 'dsh-cancel-1', model: 'gemini-3.1-pro-high',
      tools, messages, signal: new AbortController().signal,
    })) retryChunks.push(chunk)

    assert.equal(calls, 2, 'the retry must issue a fresh ACP prompt')
    assert.equal(retryChunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'Back online.')
    assert.deepEqual(retryChunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
    await runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})