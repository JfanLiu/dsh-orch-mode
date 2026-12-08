/**
 * Abort normalization for Orchestrator code.
 *
 * DSH aborts a turn signal with a plain reason object (e.g. `{ kind: 'user' }`)
 * and `AbortSignal.prototype.throwIfAborted()` rethrows that reason verbatim. A
 * non-Error reason that escapes to the agent loop is rendered by
 * `dsh-llm`'s `errorChain()` as `String(reason)`, so the whole turn dies with
 * the useless message `[object Object]` and code `UNKNOWN` instead of a real
 * cancellation. Every abort check in this plugin therefore goes through
 * `throwIfAborted()` so the same condition surfaces as a readable Error.
 */

const FALLBACK = 'Operation aborted'

/** Render one abort reason as human-readable text, never `[object Object]`. */
export function abortReasonText(reason, fallback = FALLBACK) {
  if (reason === null || reason === undefined) return fallback
  if (typeof reason === 'string') return reason.trim() || fallback
  if (reason instanceof Error) return reason.message?.trim() || reason.name || fallback
  if (typeof reason === 'object') {
    if (typeof reason.message === 'string' && reason.message.trim()) return reason.message.trim()
    const kind = typeof reason.kind === 'string' ? reason.kind : typeof reason.type === 'string' ? reason.type : ''
    if (kind === 'user') return 'Aborted by the user'
    if (kind) return `Aborted (${kind})`
    try {
      const text = JSON.stringify(reason)
      if (text && text !== '{}') return `Aborted: ${text.slice(0, 512)}`
    } catch {}
    return fallback
  }
  const text = String(reason)
  return text && text !== '[object Object]' ? text : fallback
}

/** Build the Error for one abort reason (an Error reason is returned unchanged). */
export function toAbortError(reason, fallback = FALLBACK) {
  if (reason instanceof Error) return reason
  return Object.assign(new Error(abortReasonText(reason, fallback)), { code: 'ABORTED' })
}

/** Abort check that never rethrows a non-Error reason. */
export function throwIfAborted(signal, fallback = FALLBACK) {
  if (signal?.aborted) throw toAbortError(signal.reason, fallback)
}