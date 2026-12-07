import { addUsage, newUsage, scrub, usageSample } from './orch-store.js'

export const ORCH_PRESET = 'orchestrator'
const readable = b => b.type === 'text' ? b.text : b.type === 'image' || b.type === 'file' ? `[${b.type}: ${b.attachment?.name ?? b.attachment?.attachmentId ?? 'attachment'}]` : ''
function messageText(content) { return scrub((content ?? []).map(readable).filter(Boolean).join('\n')) }

function row(e) {
  const d = e.data
  if (e.type === 'user/message' && d?.source?.kind === 'user') return { kind: 'user', text: messageText(d.content) }
  if (e.type === 'assistant/message') return { kind: 'answer', text: messageText(d.message?.content) }
  if (e.type === 'tool/call') return { kind: 'operation', text: scrub(`${d.name}: ${d.arguments ?? ''}`) }
  if (e.type === 'tool/result') return { kind: 'evidence', text: messageText(d.message?.content) }
  if (e.type === 'compaction/summary') return { kind: 'checkpoint', text: messageText(d.summary) }
}

function page(e, offset, width) {
  const r = e && row(e)
  if (!r?.text) return
  return { ref: `p:${e.seq}`, role: 'planner', kind: r.kind, at: e.time, offset, length: r.text.length, text: r.text.slice(offset, offset + width) }
}

export function humanDelta(session, after = -1) {
  const parts = [], budget = 96_000
  let chars = 0, throughSeq = after, omitted = 0, earliest, latest
  for (let seq = session.seq - 1; seq > after; seq--) {
    const event = session.eventAt(seq)
    if (event?.type !== 'user/message' || event.data.source?.kind !== 'user') continue
    if (throughSeq === after) throughSeq = seq
    if (chars >= budget || omitted) { earliest = seq; latest ??= seq; omitted++; continue }
    let text = messageText(event.data.content)
    if (!text) continue
    const space = budget - chars
    if (text.length > space) {
      if (parts.length) { earliest = latest = seq; omitted++; continue }
      const half = Math.floor(space / 2) - 80
      text = `${text.slice(0, half)}\n[Long original: ${text.length} characters; page p:${seq} for the middle.]\n${text.slice(-half)}`
    }
    parts.push(`[p:${seq}] ${text}`)
    chars += text.length + 20
  }
  if (omitted) parts.push(`[${omitted} older human message(s), p:${earliest} through p:${latest}; search orch_memory for the original wording when needed.]`)
  return { text: parts.reverse().join('\n\n'), throughSeq }
}

export const MAX_RECALL_PAGES = 8
const MAX_RECALL_CHARS = 12_000
const DEFAULT_EXCERPT_CHARS = 3_000
const PLANNER_RANGE_SCAN = 256
const isEvidenceRef = ref => typeof ref === 'string' && /^[px]:\d{1,12}$/.test(ref)
const isOffset = offset => Number.isSafeInteger(offset) && offset >= 0

function parseRange(value) {
  const m = typeof value === 'string' && /^([px]):(\d{1,12})\.\.\1:(\d{1,12})$/.exec(value)
  if (!m || Number(m[2]) > Number(m[3])) throw new Error('Use an ascending, inclusive range in one namespace, e.g. x:25..x:28.')
  return { prefix: m[1], start: Number(m[2]), end: Number(m[3]) }
}

export function searchBoth(session, store, input = {}) {
  const { scope = 'both', ref, range, query = '', offset = 0 } = input
  if (!['both', 'planner', 'executor'].includes(scope) || typeof query !== 'string' || query.length > 512 || (ref != null && !isEvidenceRef(ref)) || !isOffset(offset)) throw new Error('Invalid memory query or reference')
  const limit = input.limit ?? 5, width = input.width ?? 1400
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 12 || !Number.isSafeInteger(width) || width < 1 || width > MAX_RECALL_CHARS) throw new Error('Invalid memory window')
  const hits = []
  if (range !== undefined) {
    const { prefix, start, end } = parseRange(range)
    if (prefix === 'x') return scope === 'planner' ? [] : store.recallRange({ start, end, limit, width })
    if (scope === 'executor') return []
    const last = Math.min(end, start + PLANNER_RANGE_SCAN - 1, session.seq - 1)
    for (let seq = start; seq <= last && hits.length < limit; seq++) {
      const hit = page(session.eventAt(seq), 0, width)
      if (hit) hits.push(hit)
    }
    return hits
  }
  if (scope !== 'planner' && !ref?.startsWith('p:')) hits.push(...store.recall({ query, ref, limit, width, offset }))
  if (scope !== 'executor' && !ref?.startsWith('x:')) {
    if (ref) {
      const seq = Number(ref.slice(2))
      if (seq < session.seq) { const r = page(session.eventAt(seq), offset, width); if (r) hits.push(r) }
    } else {
      const term = query.toLowerCase()
      let n = 0
      for (let seq = session.seq - 1; seq >= 0 && n < limit; seq--) {
        const e = session.eventAt(seq), r = e && row(e)
        if (!r?.text) continue
        const where = r.text.toLowerCase().indexOf(term)
        if (where < 0) continue
        const start = Math.max(0, where - 120)
        hits.push({ ref: `p:${seq}`, role: 'planner', kind: r.kind, at: e.time, offset: start, length: r.text.length, text: r.text.slice(start, start + width) })
        n++
      }
    }
  }
  return hits.sort((a, b) => b.at - a.at).slice(0, limit)
}

function withNextOffset(hit, end = hit.length) {
  const nextOffset = hit.offset + hit.text.length
  return nextOffset < Math.min(end, hit.length) ? { ...hit, nextOffset } : hit
}

export function recallEvidence(input, search, plannerEnd) {
  const { range, refs, pages, query, scope, limit } = input
  if (['ref', 'offset', 'end'].some(key => Object.hasOwn(input, key))) throw new Error('Use a reference range or the pages array, not a top-level ref, offset or end.')
  if (range !== undefined) {
    if ([refs, pages, query].some(value => value !== undefined)) throw new Error('Use range by itself, optionally with limit or scope.')
    const { prefix, start, end: rangeEnd } = parseRange(range)
    const count = limit ?? MAX_RECALL_PAGES
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_RECALL_PAGES) throw new Error(`Range limit must be 1 through ${MAX_RECALL_PAGES}.`)
    const last = prefix === 'p' && Number.isSafeInteger(plannerEnd) ? Math.min(rangeEnd, plannerEnd) : rangeEnd
    if (last < start || (prefix === 'x' && scope === 'planner') || (prefix === 'p' && scope === 'executor')) return { records: [] }
    const width = Math.min(DEFAULT_EXCERPT_CHARS, Math.floor(MAX_RECALL_CHARS / Math.min(count, last - start + 1)))
    const windowEnd = prefix === 'p' ? Math.min(last, start + PLANNER_RANGE_SCAN - 1) : last
    const hits = search({ scope, range, limit: count + 1, width })
    const next = hits.length > count ? Number(hits[count].ref.slice(2)) : windowEnd + 1
    return { records: hits.slice(0, count).map(hit => withNextOffset(hit)), ...(next <= last ? { nextRange: `${prefix}:${next}..${prefix}:${last}` } : {}) }
  }
  if (refs === undefined && pages === undefined) return { records: search(input) }
  if (query !== undefined || (refs !== undefined && !Array.isArray(refs)) || (pages !== undefined && !Array.isArray(pages))) throw new Error('Use refs and/or pages without a query.')
  const count = (refs?.length ?? 0) + (pages?.length ?? 0)
  if (count < 1 || count > MAX_RECALL_PAGES) throw new Error(`Request 1 through ${MAX_RECALL_PAGES} evidence pages per call.`)
  const selected = [...(refs ?? []).map(ref => ({ ref })), ...(pages ?? [])]
  if (selected.some(page => !page || !isEvidenceRef(page.ref) || (page.offset !== undefined && !isOffset(page.offset)) || (page.end !== undefined && (!isOffset(page.end) || page.end <= (page.offset ?? 0))))) {
    throw new Error('Each page needs a p: or x: reference, a nonnegative offset, and an optional end greater than offset.')
  }
  if (count === 1 && !selected[0].offset && selected[0].end === undefined) {
    const { ref } = selected[0]
    throw new Error(`Use range ${ref}..${ref} for one whole record; batch other known references in the same call.`)
  }
  const records = [], missing = []
  const budget = Math.floor(MAX_RECALL_CHARS / count)
  for (const { ref, offset = 0, end } of selected) {
    const width = Math.min(budget, end === undefined ? DEFAULT_EXCERPT_CHARS : end - offset)
    const hit = search({ scope, ref, offset, width, limit: 1 })[0]
    if (!hit) { missing.push({ ref, offset }); continue }
    records.push(withNextOffset(hit, end))
  }
  return { records, ...(missing.length ? { missing } : {}) }
}

export function createPlannerMeter() {
  const memo = new WeakMap()
  return session => {
    let m = memo.get(session)
    if (!m || m.cursor > session.seq) { m = { cursor: 0, usage: newUsage(), last: null, preset: session.header?.agentPreset }; memo.set(session, m) }
    for (; m.cursor < session.seq; m.cursor++) {
      const e = session.eventAt(m.cursor)
      if (!e) continue
      const d = e.data
      if (e.type === 'agent-preset/selected') { m.preset = d.agentPreset; continue }
      if (m.preset !== ORCH_PRESET || e.seq < (session.inheritedEventCount ?? 0)) continue
      if (e.type === 'llm/retry-started') { if (m.last?.key === `${d.turn}/${d.step}`) m.last = null; continue }
      if (e.type !== 'assistant/message' && e.type !== 'assistant/attempt') continue
      const key = `${d.turn}/${d.step}`
      const raw = d.usage ?? d.stream?.findLast(value => value.type === 'chunk' && value.chunk?.type === 'usage')?.chunk?.usage
      if (!raw && m.last?.key === key) continue
      const sample = usageSample(raw)
      if (m.last?.key === key) addUsage(m.usage, m.last.sample, -1)
      addUsage(m.usage, sample)
      m.last = { key, sample }
    }
    return { ...m.usage }
  }
}
