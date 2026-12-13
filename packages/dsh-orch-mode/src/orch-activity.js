// A UI-only append log, separate from model memory. A cursor is the last row
// received, not a count: other delegations may have interleaved sequence IDs.
const PAGE = 64
const valid = n => Number.isSafeInteger(n) && n >= 0
const invalid = () => Object.assign(new Error('Invalid activity request'), { code: 'invalid-input' })

export function openActivityLog(db, scrub) {
  db.exec(`CREATE TABLE IF NOT EXISTS orch_activity (
    seq INTEGER PRIMARY KEY, run TEXT NOT NULL, event TEXT NOT NULL, evidence INTEGER
  ); CREATE INDEX IF NOT EXISTS orch_activity_cursor ON orch_activity(run,seq)`)
  const insert = db.prepare('INSERT INTO orch_activity(run,event,evidence) VALUES (?,?,?)')
  const page = db.prepare('SELECT seq,event FROM orch_activity WHERE run=? AND seq>? ORDER BY seq LIMIT ?')
  const last = db.prepare('SELECT seq,event FROM orch_activity WHERE run=? ORDER BY seq DESC LIMIT 1')
  // No user-supplied x:N lookup: only an action in this card can address its output.
  const details = db.prepare(`SELECT substr(e.text,?,32768) AS text, length(e.text) AS size FROM orch_activity a
    JOIN evidence e ON e.id=a.evidence WHERE a.run=? AND a.seq=? AND e.kind='evidence' AND e.run=a.run`)
  const recordedChild = db.prepare(`SELECT 1 FROM orch_activity WHERE json_extract(event,'$.kind')='child' AND json_extract(event,'$.childId')=? LIMIT 1`)
  const waiters = new Map()
  const running = new Set()
  // One admitted delegation per slot. Keep only non-sensitive counters and
  // tool identity for the planner; UI labels can contain literal commands.
  let progress
  const decode = row => ({ seq: row.seq, ...JSON.parse(row.event) })
  const wake = run => { for (const done of waiters.get(run) ?? []) done(true) }
  const append = (run, event) => {
    insert.run(run, JSON.stringify({ ...event, at: Date.now() }), event.ref ? Number(event.ref.slice(2)) : null)
    wake(run)
  }
  function wait(run, signal) {
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const group = waiters.get(run) ?? new Set()
      waiters.set(run, group)
      const abort = () => done(false)
      const done = ok => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        group.delete(done)
        if (!group.size) waiters.delete(run)
        if (ok) resolve()
        else reject(signal?.reason ?? new Error('Activity subscription closed'))
      }
      const timer = setTimeout(done, 25000, true)
      group.add(done)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }
  return {
    progress() { return progress ? {...progress} : undefined },
    ownsChild(id) { return !!recordedChild.get(id) },
    close() {
      for (const group of waiters.values()) for (const done of group) done(false)
    },
    async read({ callId, after = 0, follow, summary, detail, offset = 0 }, signal) {
      if (typeof callId !== 'string' || !callId || callId.length > 512 || !valid(after)) throw invalid()
      signal?.throwIfAborted()
      if (detail !== undefined) {
        if (!valid(detail) || !valid(offset) || offset >= Number.MAX_SAFE_INTEGER) throw invalid()
        const row = details.get(offset + 1, callId, detail)
        if (!row) throw invalid()
        return { text: row.text, next: offset + 32768 < row.size ? offset + 32768 : null }
      }
      const latest = last.get(callId)
      if (summary) {
        const end = latest && decode(latest)
        if (end?.kind !== 'finish') return { events: [] }
        const { text, ...header } = end
        return { events: [header] }
      }
      // During initial setup the tool/call can reach the browser before begin().
      if (follow && (!latest || (running.has(callId) && latest.seq <= after))) await wait(callId, signal)
      signal?.throwIfAborted()
      const events = page.all(callId, after, PAGE + 1)
      return { events: events.slice(0, PAGE).map(decode), more: events.length > PAGE, active: running.has(callId), known: !!latest || !!events.length }
    },
    begin(callId, model, executorName) {
      const text = (s, n = 512) => typeof s === 'string' ? scrub(s).slice(0, n) : undefined
      const actions = new Map(), requests = new Set()
      const start = Date.now()
      progress={toolCalls:0,modelCalls:0,lastActivityAt:start}
      let childId, tokens = 0, cached = 0, denominator = 0, contextTokens, contextWindow, route = model
      let cacheSamples = 0, usageCalls = 0, actualInput
      const emit = event => append(callId, executorName && ['start','finish'].includes(event.kind) ? { ...event, executorName } : event)
      emit({ kind: 'start', model: text(model) })
      running.add(callId)
      return {
        record(e) {
          if (!running.has(callId)) return
          // Never serialize the incoming object: private blocks, reasoning, raw
          // requests and provider-specific replay state must not cross this boundary.
          if (e.type === 'action' && ['started', 'succeeded', 'failed'].includes(e.phase)) {
            const id = e.callId
            if (typeof id !== 'string' || !id || id.length > 512) return
            const ref = typeof e.ref === 'string' && /^x:\d{1,12}$/.test(e.ref) ? e.ref : undefined
            const label = text(e.label) || actions.get(id)?.action || text(e.tool) || '—'
            actions.set(id, { action: label, status: e.phase, ...(ref ? { ref } : {}) })
            progress={...progress,toolCalls:actions.size,lastActivityAt:Date.now(),lastAction:{tool:text(e.tool,80),phase:e.phase}}
            emit({ kind: 'action', callId: id, phase: e.phase, label, tool: text(e.tool),
              input: text(e.input, 16384), output: text(e.output, ref ? 1800 : 16384), ref })
          } else if (e.type === 'compacted') {
            emit({ kind: 'compacted', messages: valid(e.replacedMessages) ? e.replacedMessages : 0,
              before: valid(e.beforeTokens) ? e.beforeTokens : undefined, after: valid(e.afterTokens) ? e.afterTokens : undefined })
          } else if (e.type === 'child' && typeof e.childId === 'string') {
            childId = e.childId
            emit({ kind: 'child', childId })
          } else if (e.type === 'route') {
            route = e.model
            contextWindow = contextTokens = actualInput = undefined
            emit({ kind: 'route', model: text(route) })
          } else if (e.type === 'meter' || e.type === 'usage') {
            if (e.type === 'usage') {
              const u = e.usage
              if (e.requestId && requests.has(e.requestId)) return
              if (e.requestId) requests.add(e.requestId)
              usageCalls++
              if(e.operation==='model') {progress.modelCalls++;progress.lastActivityAt=Date.now()}
              const read = valid(u?.cacheReadTokens) ? u.cacheReadTokens : 0
              const input = valid(u?.inputTokens) ? u.inputTokens + read + (valid(u.cacheWriteTokens) ? u.cacheWriteTokens : 0) : 0
              if (valid(u?.outputTokens)) tokens += input + u.outputTokens
              if (input && valid(u.cacheReadTokens)) { cacheSamples++; cached += read; denominator += input }
              if (e.operation === 'model') actualInput = contextTokens = input || undefined
            }
            if (!actualInput && valid(e.contextTokens)) contextTokens = e.contextTokens
            if (valid(e.contextWindow)) contextWindow = e.contextWindow
            emit({ kind: 'meter', tokens: tokens || undefined, contextTokens, contextWindow,
              contextEstimated: !!contextTokens && !actualInput, usageCalls, cacheSamples,
              cacheRatio: denominator ? cached / denominator : undefined })
          }
        },
        // Retain the small legacy handoff; the card never uses this as its log.
        process: () => [...actions.values()].slice(-10),
        finish(result) {
          if (!running.delete(callId)) return
          emit({ kind: 'finish', childId, status: text(result.status, 32) || 'error', model: text(result.model ?? route),
            calls: Math.max(actions.size, valid(result.toolCalls) ? result.toolCalls : 0), start, text: text(result.text, 24000) })
        },
      }
    },
  }
}
