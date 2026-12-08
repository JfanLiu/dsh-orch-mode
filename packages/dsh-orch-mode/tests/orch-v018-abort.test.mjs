import test from 'node:test'
import assert from 'node:assert/strict'

import { abortReasonText, toAbortError, throwIfAborted } from '../src/orch-abort.js'

test('abort reasons render as readable Errors and never as [object Object]', () => {
  // DSH aborts a turn signal with this exact plain object; `throwIfAborted()`
  // used to rethrow it verbatim and the whole turn died with "[object Object]".
  const dshUserAbort = { kind: 'user' }
  assert.equal(abortReasonText(dshUserAbort), 'Aborted by the user')

  const error = toAbortError(dshUserAbort)
  assert.ok(error instanceof Error)
  assert.equal(error.message, 'Aborted by the user')
  assert.equal(error.code, 'ABORTED')
  assert.notEqual(String(error), '[object Object]')

  assert.equal(abortReasonText({ type: 'timeout' }), 'Aborted (timeout)')
  assert.equal(abortReasonText('stopped by caller'), 'stopped by caller')
  assert.equal(abortReasonText({ message: 'upstream closed' }), 'upstream closed')
  assert.equal(abortReasonText(null), 'Operation aborted')
  assert.equal(abortReasonText(undefined, 'custom fallback'), 'custom fallback')
  assert.equal(abortReasonText({}), 'Operation aborted')
  assert.equal(abortReasonText({ code: 'X' }), 'Aborted: {"code":"X"}')

  const original = new Error('cancelled by caller')
  assert.equal(toAbortError(original), original, 'an Error reason keeps its identity')

  const controller = new AbortController()
  controller.abort(dshUserAbort)
  assert.throws(() => throwIfAborted(controller.signal), thrown => {
    assert.ok(thrown instanceof Error)
    assert.equal(thrown.message, 'Aborted by the user')
    assert.equal(thrown.code, 'ABORTED')
    return true
  })

  // Live and absent signals stay no-ops.
  throwIfAborted(new AbortController().signal)
  throwIfAborted(undefined)
  throwIfAborted(null)
})