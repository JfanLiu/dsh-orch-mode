import { mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalizeSpeedMode } from './orch-speed.js'

export const POOL_LIMIT = 16
export const validRole = role => role === 'planner' || role === 'executor'
export function normalizePool(entries) {
  if (!Array.isArray(entries)) return []
  const seen = new Set(), result = []
  for (const entry of entries) {
    if (typeof entry?.id !== 'string' || !entry.id.trim() || entry.id.length > 1024 || seen.has(entry.id.trim())) continue
    const id = entry.id.trim()
    seen.add(id)
    const speedMode = Object.hasOwn(entry, 'speedMode') ? normalizeSpeedMode(entry.speedMode) : undefined
    result.push({
      id,
      ...(entry.reasoningEffort === null ? { reasoningEffort: null }
        : typeof entry.reasoningEffort === 'string' && entry.reasoningEffort.trim() ? { reasoningEffort: entry.reasoningEffort.trim() } : {}),
      ...(speedMode !== undefined ? { speedMode } : {}),
    })
    if (result.length === POOL_LIMIT) break
  }
  return result
}

/** Unknown errors fail closed: never replay operations merely because status=error. */
export function classifyFailure(input = {}) {
  if (typeof input === 'string') input = { message: input }
  const source = input.failure ?? input.reason?.failure ?? input
  const code = String(input.failureCode ?? source.code ?? input.code ?? '')
  const message = String(source.message ?? input.message ?? input.text ?? '').slice(0, 4000)
  const hint = input.failureKind ?? source.failureKind
  const text = `${hint ?? ''} ${code} ${source.type ?? ''} ${source.status ?? source.statusCode ?? input.statusCode ?? ''} ${message}`
  const answer = (kind, failoverEligible = false, healthAction = 'none', cooldownMs = 0) => ({ kind, failoverEligible, healthAction, cooldownMs, code, message })
  if (input.status === 'aborted' || hint === 'aborted' || /^(?:ABORT_ERR|ABORTED|CANCELLED)$/i.test(code) || input.name === 'AbortError') return answer('aborted')
  if (input.status === 'yielded' || hint === 'yielded') return answer('yielded')
  if (hint === 'operator_uncertain' || /did not confirm the outcome|in.flight operation|unconfirmed operator|unfinished operation/i.test(text)) return answer('operator_uncertain')
  if (/policy_blocked|refusal_guard|cybersecurity risk|content_policy|usage policy|此会话触发上游使用政策限制/i.test(text)) return answer('policy_blocked', true, 'blocked')
  if (/\b(?:401|403|AUTHENTICATION|UNAUTHORIZED|FORBIDDEN|INSUFFICIENT_QUOTA|QUOTA_EXCEEDED|ACP_AUTH_REQUIRED)\b|quota|billing|auth_or_quota/i.test(text)) {
    return answer('auth_or_quota', true, /quota|billing/i.test(text) ? 'cooldown' : 'disabled', /quota|billing/i.test(text) ? 600_000 : 0)
  }
  if (/INVALID_REQUEST|InvalidParameter|max_output_tokens|model_not_found|invalid_request|ACP_REJECTED/i.test(text)) return answer('invalid_request', true, 'disabled')
  if (/\b429\b|RATE_LIMIT|TOO_MANY_REQUESTS/i.test(text)) return answer('rate_limit', true, 'cooldown', 180_000)
  if (/unavailable|model.*not.*catalog|route.*not.*catalog/i.test(text)) return answer('unavailable', true, 'cooldown', 60_000)
  if (input.retryable === true || /\b5\d\d\b|timeout|timed out|overloaded|TRANSPORT|NETWORK|ECONNRESET|ETIMEDOUT|ACP_PIPE|ACP_CLOSED|stream.*(?:closed|ended|interrupt)|断流|transient/i.test(text)) return answer('transient', true, 'cooldown', 60_000)
  return answer(hint || 'unknown')
}

export function healthRecord(failure, previous, now = Date.now()) {
  const strikes = (previous?.strikes ?? 0) + 1
  return { status: failure.healthAction, kind: failure.kind, code: failure.code, message: failure.message,
    strikes, at: now, ...(failure.healthAction === 'cooldown' ? { until: now + failure.cooldownMs * (failure.kind === 'rate_limit' ? Math.min(strikes, 4) : 1) } : {}) }
}

export function buildCandidateQueue({ activeId, pool, healthMap = {}, now = Date.now() }) {
  const entries = normalizePool(pool)
  const active = entries.find(e => e.id === activeId) ?? (activeId ? { id: activeId } : null)
  const ordered = active ? [active, ...entries.filter(e => e.id !== active.id)] : entries
  const candidates = [], skipped = []
  for (const entry of ordered) {
    const health = healthMap instanceof Map ? healthMap.get(entry.id) : healthMap[entry.id]
    const reason = ['blocked', 'disabled'].includes(health?.status) ? health.status
      : health?.status === 'cooldown' && health.until > now ? 'cooldown' : null
    if (reason) skipped.push({ id: entry.id, reason, health })
    else candidates.push(entry)
  }
  return { candidates, skipped }
}

export function createPoolDefaults(root) {
  const file = join(root, 'pools.json')
  const empty = () => ({ version: 1, planner: [], executor: [] })
  const read = () => {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw?.version !== 1) return empty()
      return { version: 1, planner: normalizePool(raw.planner), executor: normalizePool(raw.executor) }
    } catch { return empty() }
  }
  return { file, read, save(role, entries) {
    if (!validRole(role) || !Array.isArray(entries)) throw new TypeError('Expected a role and pool array')
    const next = { ...read(), [role]: normalizePool(entries) }
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const scratch = `${file}.${randomUUID()}.tmp`
    try { writeFileSync(scratch, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 }); renameSync(scratch, file) }
    finally { try { unlinkSync(scratch) } catch {} }
    return next
  } }
}
