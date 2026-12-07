import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'

const isCount = value => Number.isSafeInteger(value) && value >= 0
const MAX_TRANSCRIPT_CHUNK_BYTES = 4 * 1024 * 1024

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

/**
 * Incrementally tail an Antigravity session's local `transcript.jsonl` so intermediate
 * tool-call steps report live token/cache usage immediately and interrupted turns do not
 * lose completed steps, while reconciling cleanly against `result.usage` at turn end.
 */
export function createTranscriptUsageTracker(filePath, contextInfo = {}) {
  let byteOffset = 0
  if (typeof filePath === 'string' && filePath) {
    try {
      const size = statSync(filePath).size
      if (Number.isSafeInteger(size) && size > 0) byteOffset = size
    } catch {
      byteOffset = 0
    }
  }
  const seenSteps = new Set()
  let emittedCalls = 0
  const emitted = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    hasCacheRead: false,
    hasCacheWrite: false,
  }

  function takeStepUsage() {
    if (typeof filePath !== 'string' || !filePath) return null
    let chunkText = ''
    let fd = null
    try {
      fd = openSync(filePath, 'r')
      const size = fstatSync(fd).size
      if (!Number.isSafeInteger(size) || size <= 0) return null
      if (size < byteOffset) byteOffset = size
      if (size === byteOffset) return null
      const len = Math.min(size - byteOffset, MAX_TRANSCRIPT_CHUNK_BYTES)
      const buf = Buffer.allocUnsafe(len)
      const bytesRead = readSync(fd, buf, 0, len, byteOffset)
      if (bytesRead <= 0) return null
      const slice = buf.subarray(0, bytesRead)
      const lastNewline = slice.lastIndexOf(0x0a)
      if (lastNewline < 0) return null
      byteOffset += lastNewline + 1
      chunkText = slice.subarray(0, lastNewline).toString('utf8')
    } catch {
      return null
    } finally {
      if (fd !== null) {
        try { closeSync(fd) } catch {}
      }
    }

    let inSum = 0, outSum = 0, readSum = 0, writeSum = 0
    let hasRead = false, hasWrite = false, matched = 0, rowModel = null
    for (const line of chunkText.split(/\r?\n/)) {
      if (!line) continue
      let row
      try { row = JSON.parse(line) } catch { continue }
      if (!row || typeof row !== 'object') continue
      const stepIdx = row.step_index
      if (Number.isSafeInteger(stepIdx) && seenSteps.has(stepIdx)) continue
      if (!isCount(row.input_tokens) || !isCount(row.output_tokens)) continue
      const readTok = isCount(row.cache_read_tokens) ? row.cache_read_tokens : undefined
      const writeTok = isCount(row.cache_write_tokens) ? row.cache_write_tokens : undefined
      if (row.input_tokens === 0 && row.output_tokens === 0 && (readTok ?? 0) === 0 && (writeTok ?? 0) === 0) continue
      if (Number.isSafeInteger(stepIdx)) seenSteps.add(stepIdx)
      inSum += row.input_tokens
      outSum += row.output_tokens
      if (readTok !== undefined) { readSum += readTok; hasRead = true }
      if (writeTok !== undefined) { writeSum += writeTok; hasWrite = true }
      if (typeof row.model === 'string' && row.model) rowModel = row.model
      matched += 1
    }
    if (!matched) return null

    emittedCalls += 1
    emitted.inputTokens += inSum
    emitted.outputTokens += outSum
    emitted.cacheReadTokens += readSum
    emitted.cacheWriteTokens += writeSum
    if (hasRead) emitted.hasCacheRead = true
    if (hasWrite) emitted.hasCacheWrite = true

    const modelName = typeof contextInfo?.model === 'string' && contextInfo.model ? contextInfo.model : rowModel
    return {
      inputTokens: inSum,
      outputTokens: outSum,
      totalTokens: inSum + readSum + writeSum + outSum,
      ...(hasRead ? { cacheReadTokens: readSum } : {}),
      ...(hasWrite ? { cacheWriteTokens: writeSum } : {}),
      ...(modelName ? { model: modelName } : {}),
      ...(typeof contextInfo?.provider === 'string' && contextInfo.provider ? { provider: contextInfo.provider } : {}),
    }
  }

  function reconcileFinal(wireUsage) {
    const mapped = (wireUsage && typeof wireUsage === 'object' && isCount(wireUsage.totalTokens) && isCount(wireUsage.inputTokens) && isCount(wireUsage.outputTokens))
      ? wireUsage
      : mapAcpUsage(wireUsage, contextInfo)
    if (!mapped) return takeStepUsage()
    if (emittedCalls === 0) return mapped

    const inputTokens = Math.max(0, mapped.inputTokens - emitted.inputTokens)
    const outputTokens = Math.max(0, mapped.outputTokens - emitted.outputTokens)
    const hasRead = mapped.cacheReadTokens !== undefined || emitted.hasCacheRead
    const cacheReadTokens = hasRead ? Math.max(0, (mapped.cacheReadTokens ?? 0) - emitted.cacheReadTokens) : undefined
    const hasWrite = mapped.cacheWriteTokens !== undefined || emitted.hasCacheWrite
    const cacheWriteTokens = hasWrite ? Math.max(0, (mapped.cacheWriteTokens ?? 0) - emitted.cacheWriteTokens) : undefined
    const reasoningTokens = mapped.reasoningTokens
    const totalTokens = inputTokens + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0) + outputTokens
    if (totalTokens === 0 && !reasoningTokens) return null

    return {
      inputTokens,
      outputTokens,
      totalTokens,
      ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
      ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
      ...(mapped.model ? { model: mapped.model } : {}),
      ...(mapped.provider ? { provider: mapped.provider } : {}),
    }
  }

  return { takeStepUsage, reconcileFinal }
}
