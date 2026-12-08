/**
 * Abort normalization for the Antigravity ACP bridge.
 *
 * DSH aborts a turn signal with a plain reason object (e.g. `{ kind: 'user' }`)
 * and `AbortSignal.prototype.throwIfAborted()` rethrows that reason verbatim; a
 * non-Error reason reaching the agent loop is rendered as `[object Object]`.
 * This module keeps every bridge abort check on a real Error. It mirrors
 * `dsh-orch-mode/src/orch-abort.js` so the ACP package stays installable on its
 * own (it has no compile-time dependency on the Orchestrator package).
 */

const FALLBACK = 'Operation aborted'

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

export function toAbortError(reason, fallback = FALLBACK) {
  if (reason instanceof Error) return reason
  return Object.assign(new Error(abortReasonText(reason, fallback)), { code: 'ABORTED' })
}

export function throwIfAborted(signal, fallback = FALLBACK) {
  if (signal?.aborted) throw toAbortError(signal.reason, fallback)
}