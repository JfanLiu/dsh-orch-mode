const isCount = value => Number.isSafeInteger(value) && value >= 0

/**
 * Normalize ACP `result.usage` into DSH `TokenUsage` where `inputTokens` is strictly uncached input.
 * Handles both ACP wire encodings:
 * 1. Separate counts (Antigravity ACP verified on wire: inputTokens + cachedReadTokens + outputTokens === totalTokens)
 * 2. Inclusive counts (inputTokens >= cachedReadTokens && inputTokens + outputTokens === totalTokens -> subtract cached)
 */
export function mapAcpUsage(rawUsage, contextInfo = {}) {
  if (!rawUsage || typeof rawUsage !== 'object') return null
  if (!isCount(rawUsage.inputTokens) || !isCount(rawUsage.outputTokens)) return null

  const cacheReadTokens = isCount(rawUsage.cachedReadTokens)
    ? rawUsage.cachedReadTokens
    : isCount(rawUsage.cacheReadTokens) ? rawUsage.cacheReadTokens : undefined
  const cacheWriteTokens = isCount(rawUsage.cachedWriteTokens)
    ? rawUsage.cachedWriteTokens
    : isCount(rawUsage.cacheWriteTokens) ? rawUsage.cacheWriteTokens : undefined
  const reasoningTokens = isCount(rawUsage.thoughtTokens)
    ? rawUsage.thoughtTokens
    : isCount(rawUsage.reasoningTokens) ? rawUsage.reasoningTokens : undefined

  const read = cacheReadTokens ?? 0
  const write = cacheWriteTokens ?? 0
  const rawIn = rawUsage.inputTokens
  const out = rawUsage.outputTokens
  const reportedTotal = isCount(rawUsage.totalTokens) ? rawUsage.totalTokens : null

  let inputTokens = rawIn
  if (reportedTotal !== null) {
    const exclusiveSum = rawIn + read + write + out
    const inclusiveSum = rawIn + out
    if (reportedTotal !== exclusiveSum && reportedTotal === inclusiveSum && rawIn >= read + write) {
      inputTokens = rawIn - read - write
    }
  }

  const totalTokens = reportedTotal !== null ? reportedTotal : (inputTokens + read + write + out)

  return {
    inputTokens,
    outputTokens: out,
    totalTokens,
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(typeof contextInfo?.model === 'string' && contextInfo.model ? { model: contextInfo.model } : {}),
    ...(typeof contextInfo?.provider === 'string' && contextInfo.provider ? { provider: contextInfo.provider } : {}),
  }
}

/** Aggregate raw ACP or mapped DSH usage records, computing weighted cache hit ratio. */
export function aggregateUsage(samples = []) {
  const totals = {
    calls: 0,
    reported: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    cacheSamples: 0,
    cacheDenominator: 0,
    cacheRatio: null,
  }
  for (const sample of samples) {
    if (!sample || typeof sample !== 'object') continue
    totals.calls += 1
    const mapped = mapAcpUsage(sample)
    if (!mapped) continue
    totals.reported += 1
    totals.inputTokens += mapped.inputTokens
    totals.outputTokens += mapped.outputTokens
    totals.cacheReadTokens += mapped.cacheReadTokens ?? 0
    totals.cacheWriteTokens += mapped.cacheWriteTokens ?? 0
    totals.reasoningTokens += mapped.reasoningTokens ?? 0
    totals.totalTokens += mapped.totalTokens
    if (mapped.cacheReadTokens !== undefined) {
      totals.cacheSamples += 1
      totals.cacheDenominator += mapped.inputTokens + mapped.cacheReadTokens + (mapped.cacheWriteTokens ?? 0)
    }
  }
  totals.cacheRatio = totals.cacheDenominator > 0 ? totals.cacheReadTokens / totals.cacheDenominator : null
  return totals
}

export function formatUsageSummary(usage) {
  if (!usage || typeof usage !== 'object') return '0 tok'
  const mapped = mapAcpUsage(usage) ?? usage
  const total = isCount(mapped.totalTokens) ? mapped.totalTokens : 0
  const read = isCount(mapped.cacheReadTokens) ? mapped.cacheReadTokens : 0
  const input = isCount(mapped.inputTokens) ? mapped.inputTokens : 0
  const denom = input + read + (isCount(mapped.cacheWriteTokens) ? mapped.cacheWriteTokens : 0)
  const pct = denom > 0 && isCount(mapped.cacheReadTokens) ? `${((read / denom) * 100).toFixed(1)}%` : '—'
  return `${total} tok (cache ${pct})`
}
