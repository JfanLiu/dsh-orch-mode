import { addUsage, newUsage, sampleTotalTokens, scrub, usageSample } from './orch-store.js'
import { taskMeta } from './orch-task-index.js'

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
  const trimmed = typeof value === 'string' ? value.trim() : ''
  const m = /^([px]):(\d{1,12})(?:\s*\.\.\s*(?:\1:)?(\d{1,12}))?$/.exec(trimmed)
  const start = m ? Number(m[2]) : 0, end = m ? Number(m[3] ?? m[2]) : -1
  if (!m || start > end) throw new Error('Use an ascending, inclusive range in one namespace, e.g. x:25..x:28 (or x:25 for one record).')
  return { prefix: m[1], start, end }
}

export function normalizeMemoryInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Memory input must be a JSON object.')
  if (['ref', 'offset', 'end'].some(key => Object.hasOwn(input, key) && input[key] != null && input[key] !== '')) {
    throw new Error('Use a reference range (e.g. {"range":"x:25..x:25"}) or the pages array (e.g. {"pages":[{"ref":"x:25","offset":0}]}), not a top-level ref, offset or end.')
  }
  const range = input.range == null ? undefined : typeof input.range === 'string' ? (input.range.trim() || undefined) : input.range
  const refs = input.refs == null ? undefined : Array.isArray(input.refs)
    ? (input.refs.length ? input.refs.map(r => typeof r === 'string' ? r.trim() : r) : undefined)
    : input.refs
  const pages = input.pages == null ? undefined : Array.isArray(input.pages)
    ? (input.pages.length ? input.pages.map(p => {
        if (!p || typeof p !== 'object' || Array.isArray(p)) return p
        const next = { ...p }
        if (typeof next.ref === 'string') next.ref = next.ref.trim()
        if (next.offset == null) delete next.offset
        if (next.end == null) delete next.end
        return next
      }) : undefined)
    : input.pages
  const query = input.query == null ? undefined : typeof input.query === 'string' ? (input.query.trim() === '' ? undefined : input.query) : input.query
  const scope = input.scope == null ? undefined : typeof input.scope === 'string' ? (input.scope.trim() || undefined) : input.scope
  const limit = input.limit == null ? undefined : input.limit
  return { range, refs, pages, query, scope, limit }
}

export function searchBoth(session, store, input = {}) {
  const scope = input.scope == null || input.scope === '' ? 'both' : input.scope
  const ref = input.ref == null || input.ref === '' ? undefined : (typeof input.ref === 'string' ? input.ref.trim() : input.ref)
  const range = input.range == null || (typeof input.range === 'string' && !input.range.trim()) ? undefined : input.range
  const query = input.query ?? ''
  const offset = input.offset ?? 0
  if (!['both', 'planner', 'executor'].includes(scope) || typeof query !== 'string' || query.length > 512 || (ref != null && !isEvidenceRef(ref)) || !isOffset(offset)) throw new Error('Invalid memory query or reference')
  const rawLimit = input.limit ?? 5, width = input.width ?? 1400
  if (!Number.isSafeInteger(rawLimit) || rawLimit < 1 || !Number.isSafeInteger(width) || width < 1 || width > MAX_RECALL_CHARS) throw new Error('Invalid memory window')
  const limit = Math.min(rawLimit, 12)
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
  const { range, refs, pages, query, scope, limit } = normalizeMemoryInput(input)
  if (range !== undefined) {
    if ([refs, pages, query].some(value => value !== undefined)) {
      throw new Error('Pass only one selector per orch_memory call: {"range":"x:25..x:28"} OR {"refs":["x:25","x:30"]} OR {"query":"keyword"} (optional: scope, limit). Do not combine range with refs, pages, or query.')
    }
    const { prefix, start, end: rangeEnd } = parseRange(range)
    const canonicalRange = `${prefix}:${start}..${prefix}:${rangeEnd}`
    const rawCount = limit ?? MAX_RECALL_PAGES
    if (!Number.isSafeInteger(rawCount) || rawCount < 1) throw new Error(`Range limit must be an integer from 1 through ${MAX_RECALL_PAGES}.`)
    const count = Math.min(rawCount, MAX_RECALL_PAGES)
    const last = prefix === 'p' && Number.isSafeInteger(plannerEnd) ? Math.min(rangeEnd, plannerEnd) : rangeEnd
    if (last < start || (prefix === 'x' && scope === 'planner') || (prefix === 'p' && scope === 'executor')) return { records: [] }
    const width = Math.min(DEFAULT_EXCERPT_CHARS, Math.floor(MAX_RECALL_CHARS / Math.min(count, last - start + 1)))
    const windowEnd = prefix === 'p' ? Math.min(last, start + PLANNER_RANGE_SCAN - 1) : last
    const hits = search({ scope, range: canonicalRange, limit: count + 1, width })
    const next = hits.length > count ? Number(hits[count].ref.slice(2)) : windowEnd + 1
    return { records: hits.slice(0, count).map(hit => withNextOffset(hit)), ...(next <= last ? { nextRange: `${prefix}:${next}..${prefix}:${last}` } : {}) }
  }
  if (refs === undefined && pages === undefined) {
    return { records: search({ ...(scope !== undefined ? { scope } : {}), ...(query !== undefined ? { query } : {}), ...(limit !== undefined ? { limit } : {}) }) }
  }
  if (query !== undefined || (refs !== undefined && !Array.isArray(refs)) || (pages !== undefined && !Array.isArray(pages))) {
    throw new Error('Pass only one selector per orch_memory call: {"refs":["x:25","x:30"]} / {"pages":[{"ref":"x:25","offset":0}]} OR {"query":"keyword"}. Do not combine refs/pages with query.')
  }
  const count = (refs?.length ?? 0) + (pages?.length ?? 0)
  if (count < 1 || count > MAX_RECALL_PAGES) throw new Error(`Request 1 through ${MAX_RECALL_PAGES} evidence pages per call.`)
  const selected = [...(refs ?? []).map(ref => ({ ref })), ...(pages ?? [])]
  if (selected.some(page => !page || !isEvidenceRef(page.ref) || (page.offset !== undefined && !isOffset(page.offset)) || (page.end !== undefined && (!isOffset(page.end) || page.end <= (page.offset ?? 0))))) {
    throw new Error('Each page needs a p: or x: reference, a nonnegative offset, and an optional end greater than offset.')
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

// The caller resolves one named executor against the current parent roster.
// Never fall back to the generic notebook, activity payloads or child JSONL.
export function recallTask(db, args = {}) {
  const fail = error => ({ok:false,error})
  const {action,query,ref,range,offset=0,limit=6} = args ?? {}
  if (!['recent','search','read'].includes(action)) return fail('Use recent, search or read.')
  if (!isOffset(offset) || !Number.isSafeInteger(limit) || limit<1 || limit>12) return fail('Use a nonnegative offset and a limit from 1 to 12.')
  if (action === 'search' ? typeof query !== 'string' || !query.trim() || query.length>256 : query !== undefined) return fail('Only search takes a query (1–256 characters).')
  let first,last
  if (action === 'read') {
    if ((ref === undefined) === (range === undefined)) return fail('Supply one x: reference or x: range.')
    if (ref !== undefined) {
      if (typeof ref !== 'string' || !/^x:[1-9]\d{0,11}$/.test(ref)) return fail('Expected x: reference.')
      first=last=Number(ref.slice(2))
    } else {
      if (typeof range !== 'string' || !/^x:[1-9]\d{0,11}\.\.(?:x:)?[1-9]\d{0,11}$/.test(range) || offset) return fail('Expected x:1..x:3; use ref for a character offset.')
      ;[first,last]=range.split('..').map(value=>Number(value.replace(/^x:/,'')))
      if (last<first) return fail('Use an ascending x: range.')
    }
  } else if (ref !== undefined || range !== undefined) return fail('Only read takes ref or range.')
  const rows = db.taskRows({action,query,first,last,offset,limit:limit+1})
  const width = action==='search' ? 420 : Math.min(6000, Math.floor(MAX_RECALL_CHARS / Math.max(1, Math.min(rows.length,limit))))
  const entries = rows.slice(0,limit).map(row=>{
    const meta = taskMeta(row)
    if (action==='recent') return meta
    const start = action==='search' ? Math.max(0,row.text.toLowerCase().indexOf(query.toLowerCase())-100) : offset
    let end = start + width
    if (end < row.text.length && /[\uD800-\uDBFF]/.test(row.text[end-1])) end--
    return withNextOffset({...meta,offset:start,length:row.text.length,text:row.text.slice(start,end).toWellFormed()})
  })
  const result={ok:true,entries}
  if (rows.length>limit) {
    if (range) result.nextRange=`x:${rows[limit].id}..x:${last}`
    else result.nextOffset=offset+limit
  }
  return result
}

export function createPlannerMeter() {
  const memo = new WeakMap()
  const scan = session => {
    let m = memo.get(session)
    if (!m || m.cursor > session.seq) {
      m = { cursor: 0, usage: newUsage(), last: null, preset: session.header?.agentPreset, points: [] }
      memo.set(session, m)
    }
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
      const tokens = sampleTotalTokens(sample)
      const at = Number.isSafeInteger(e.time) && e.time > 0 ? e.time : 0
      if (m.last?.key === key) {
        addUsage(m.usage, m.last.sample, -1)
        if (m.last.pointIndex >= 0) {
          m.points[m.last.pointIndex] = {
            role: 'planner', at: at || m.points[m.last.pointIndex].at, tokens,
            input: sample.uncachedInput, output: sample.output, cacheRead: sample.cacheRead, cacheWrite: sample.cacheWrite,
          }
        } else if (tokens > 0) {
          m.last.pointIndex = m.points.push({
            role: 'planner', at, tokens,
            input: sample.uncachedInput, output: sample.output, cacheRead: sample.cacheRead, cacheWrite: sample.cacheWrite,
          }) - 1
        }
        addUsage(m.usage, sample)
        m.last = { key, sample, pointIndex: m.last.pointIndex }
      } else {
        addUsage(m.usage, sample)
        const pointIndex = tokens > 0
          ? m.points.push({
              role: 'planner', at, tokens,
              input: sample.uncachedInput, output: sample.output, cacheRead: sample.cacheRead, cacheWrite: sample.cacheWrite,
            }) - 1
          : -1
        m.last = { key, sample, pointIndex }
      }
    }
    return m
  }
  const read = session => ({ ...scan(session).usage })
  read.series = session => scan(session).points.filter(p => p.tokens > 0).map(p => ({ ...p }))
  return read
}

/** Merge planner + executor usage samples into a bounded cumulative time series. */
export function buildUsageSeries(plannerPoints = [], storePoints = [], maxPoints = 120) {
  const combined = []
  let seq = 0
  for (const p of plannerPoints) {
    if (p && p.tokens > 0) combined.push({ role: 'planner', at: Number.isSafeInteger(p.at) ? p.at : 0, tokens: p.tokens, order: seq++ })
  }
  for (const p of storePoints) {
    if (p && p.tokens > 0 && (p.role === 'planner' || p.role === 'executor')) {
      combined.push({ role: p.role, at: Number.isSafeInteger(p.at) ? p.at : 0, tokens: p.tokens, order: seq++ })
    }
  }
  if (!combined.length) return []
  combined.sort((a, b) => (a.at - b.at) || (a.order - b.order))
  let planner = 0, executor = 0
  const cumulative = []
  for (const item of combined) {
    if (item.role === 'planner') planner += item.tokens
    else executor += item.tokens
    cumulative.push({ at: item.at, planner, executor, total: planner + executor })
  }
  if (cumulative.length <= maxPoints) return cumulative
  const cap = Math.max(2, maxPoints)
  const sampled = []
  const last = cumulative.length - 1
  for (let i = 0; i < cap; i++) {
    const idx = i === cap - 1 ? last : Math.round((i * last) / (cap - 1))
    sampled.push(cumulative[idx])
  }
  return sampled
}
