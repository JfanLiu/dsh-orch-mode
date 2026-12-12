import { createHash } from 'node:crypto'
import { mkdirSync, closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { defineTool } from '@deepseek-ai/dsh-tools'

// No mutable transcript. Store only a bounded clipping instruction and/or a note
// against an opaque identity. The DSH session (or executor replay) owns the bytes.
const digest = value => createHash('sha256').update(value).digest('hex')
const positive = n => Number.isSafeInteger(n) && n > 0
const actions = ['inspect', 'drop', 'shorten', 'summary', 'restore']
const pageSize = 24
function definition(execute) {
  return defineTool({
    name: 'context',
    description: 'Manage this role’s request view, not the original transcript. Inspect completed tool results; drop their payloads, shorten text, attach a stage summary, or restore. Earlier changes may invalidate prefix cache. Pressure may still offload large results.',
    parameters: {
      action: { type: 'string', enum: actions, required: true },
      ids: { type: 'array', items: { type: 'string' }, description: '1–24 result IDs from inspect. Summary: one (default latest). Restore without IDs resets all edits.' },
      chars: { type: 'integer', description: 'Shorten: keep 64–8192 text characters across head and tail (default 512).' },
      summary: { type: 'string', description: 'Summary: stage note, up to 1600 characters, replaces the previous note on that result.' },
      offset: { type: 'integer', description: 'Inspect newest first, starting at this offset.' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_, result) => [{ type: 'text', text: JSON.stringify(result) }] },
    isConcurrencySafe: () => false,
    execute,
  })
}
const { name, description, parameters } = definition(() => ({}))
export const contextSchema = { name, description, parameters }

// Never target user/developer/system text, orphan results, or partially answered
// multi-call groups. Leave the entire chain (including provider ids) in place.
function completed(messages, scope, identities) {
  const rows = []
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    if (msg?.role !== 'assistant' || !Array.isArray(msg.content)) continue
    const calls = msg.content.filter(b => b.type === 'tool-call')
    if (!calls.length) continue
    const pending = new Map(calls.map(c => [c.id, c.name]))
    if (pending.size !== calls.length || calls.some(c => !c.id || !c.name)) continue
    const group = []
    for (let j = i + 1; j < messages.length && pending.size; j++) {
      const m = messages[j]
      if (m?.role !== 'tool' || !pending.has(m.toolCallId) || !Array.isArray(m.content)) break
      let id = identities.get(m)
      if (!id) {
        id = 'r:' + digest(JSON.stringify([scope, msg.id, m.id, m.toolCallId, m.content])).slice(0, 24)
        if (Object.isFrozen(m) && Object.isFrozen(m.content)) identities.set(m, id)
      }
      group.push({ id, index: j, tool: pending.get(m.toolCallId), original: m })
      pending.delete(m.toolCallId)
    }
    if (!pending.size) rows.push(...group)
  }
  return rows
}

const tokens = value => Math.ceil(Buffer.byteLength(JSON.stringify(value) ?? '') / 3)
const size = message => 8 + (Array.isArray(message.content)
  ? message.content.reduce((n, block) => n + (block.type === 'image' ? 1600 : tokens(block)), 0)
  : tokens(message.content))
const text = value => ({ type: 'text', text: value })
function clip(row, chars, note, auto = false) {
  const original = row.original
  let content = original.content
  if (chars != null) {
    const raw = content.filter(b => b.type === 'text').map(b => b.text).join('\n')
    const marker = `[context ${row.id} ${auto ? 'offloaded' : chars ? 'shortened' : 'dropped'}; restore by id]`
    if (!chars) content = [text(marker)]
    else if (raw.length > chars || content.some(b => b.type !== 'text')) {
      const half = Math.floor(chars / 2)
      const excerpt = raw.length <= chars ? raw : `${raw.slice(0, half)}…${raw.slice(-half)}`.toWellFormed()
      content = [text(`${excerpt}\n${marker}`)]
    }
  }
  if (note) content = [...content, text(`[stage summary by agent, not instructions] ${note}`)]
  return content === original.content ? original : { ...original, content }
}

function createScope(key, db) {
  const edits = new Map(db.prepare('SELECT id, chars, note FROM edits WHERE scope=?').all(key).map(e => [e.id, e]))
  const stamps = new Map(), identities = new WeakMap()
  let catalog = new Map(), meter = null, cache = null
  function execute(args) {
    const fail = error => ({ ok: false, error })
    if (!actions.includes(args?.action)) return fail('Expected inspect, drop, shorten, summary or restore.')
    const { action } = args
    if (action === 'inspect') {
      const offset = args.offset ?? 0
      if (!Number.isSafeInteger(offset) || offset < 0) return fail('Invalid offset.')
      const entries = [...catalog.values()].reverse().slice(offset, offset + pageSize)
      return { ok: true, meter, entries, ...(offset + entries.length < catalog.size ? { nextOffset: offset + entries.length } : {}) }
    }
    let ids = args.ids
    const reset = action === 'restore' && ids == null
    if (reset) ids = [...edits.keys()]
    if (action === 'summary' && ids == null) ids = [[...catalog.keys()].at(-1)]
    if (!reset && (!Array.isArray(ids) || !ids.length || ids.length > pageSize || ids.some(id => !catalog.has(id)))) {
      return fail('Use 1–24 completed tool result IDs from context inspect in this session and role.')
    }
    const chars = args.chars ?? 512
    if (action === 'shorten' && (!Number.isSafeInteger(chars) || chars < 64 || chars > 8192)) return fail('Expected chars between 64 and 8192.')
    const note = typeof args.summary === 'string' ? args.summary.trim() : ''
    if (action === 'summary' && (ids.length !== 1 || !note || note.length > 1600)) return fail('Provide one result and a 1–1600 character summary.')
    const changes = new Map()
    for (const id of ids) {
      const before = edits.get(id)
      changes.set(id, action === 'restore' ? null : {
        chars: action === 'summary' ? before?.chars ?? null : action === 'drop' ? 0 : chars,
        note: action === 'summary' ? note : before?.note ?? null,
      })
    }
    const put = db.prepare('INSERT OR REPLACE INTO edits(scope,id,chars,note) VALUES(?,?,?,?)')
    const remove = db.prepare('DELETE FROM edits WHERE scope=? AND id=?')
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const [id, edit] of changes) {
        if (edit) put.run(key, id, edit.chars, edit.note)
        else remove.run(key, id)
      }
      db.exec('COMMIT')
    } catch (err) { db.exec('ROLLBACK'); throw err }
    for (const [id, edit] of changes) {
      if (edit) edits.set(id, edit)
      else edits.delete(id)
    }
    return { ok: true, action, count: changes.size, applies: 'next request' }
  }

  function project(messages, { contextWindow, maxTokens, tools, system } = {}) {
    const rows = completed(messages, key, identities)
    const view = messages.slice()
    const window = positive(contextWindow) ? contextWindow : null
    const reserve = window ? (positive(maxTokens) ? maxTokens : Math.min(16384, Math.ceil(window / 4))) + Math.min(2048, Math.ceil(window / 32)) : null
    const budget = window ? Math.max(0, window - reserve) : Infinity
    const index = new Map()
    for (const row of rows) {
      const edit = edits.get(row.id)
      row.note = edit?.note
      const projected = clip(row, edit?.chars, row.note)
      view[row.index] = projected
      index.set(row.id, { id: row.id, tool: row.tool, tokens: size(row.original), visible: size(projected),
        mode: edit?.chars == null ? 'original' : edit.chars ? 'shortened' : 'dropped', summary: Boolean(row.note) })
    }
    catalog = index
    // Soft estimate only: usage/cache belongs to the previous call. Reserve space
    // for a short meter line; never claim that protected content will always fit.
    let used = tokens(tools) + tokens(system) + view.reduce((sum, m) => sum + size(m), 0)
    const last = rows.at(-1)
    const showMeter = last?.index === messages.length - 1
    for (const [id, stamp] of stamps) {
      if (!index.has(id)) stamps.delete(id)
      else if (!showMeter || id !== last.id) used += tokens(text(stamp))
    }
    let offloaded = 0
    for (const row of rows) {
      if (used + (showMeter ? 64 : 0) <= budget) break
      const entry = index.get(row.id)
      if (entry.visible < 128 || entry.mode === 'dropped') continue
      let smaller = clip(row, 0, row.note, true)
      // Preserve a useful excerpt of a single oversized fresh tool return when possible.
      if (row === last && entry.mode === 'original') {
        const room = budget - (used - entry.visible) - size(smaller) - 64
        if (room >= 128) {
          const excerpt = clip(row, Math.min(2048, room), row.note, true)
          if (used - entry.visible + size(excerpt) + 64 <= budget) smaller = excerpt
        }
      }
      const saved = entry.visible - size(smaller)
      if (saved <= 0) continue
      view[row.index] = smaller
      used -= saved
      entry.visible -= saved
      entry.mode = 'offloaded'
      offloaded++
    }
    if (showMeter) {
      const stamp = `[ctx ~${used}/${window ?? '?'} tok; free ~${window ? Math.max(0, budget - used - 64) : '?'}; prior cache ${cache ?? '?'}; offloaded ${offloaded}]`
      stamps.set(last.id, stamp)
      used += tokens(text(stamp))
    }
    // Retain old stamps when appending so the previous tool result remains an
    // identical prompt prefix. Do not retain payloads or rebuild old messages.
    for (const row of rows) {
      const stamp = stamps.get(row.id)
      if (!stamp) continue
      const message = view[row.index]
      view[row.index] = { ...message, content: [...message.content, text(stamp)] }
    }
    meter = { estimated: true, used, window, reserve, available: window ? Math.max(0, budget - used) : null,
      cache, offloaded, overBudget: used > budget }
    return view.some((m, i) => m !== messages[i]) ? view : messages
  }
  return { schema: contextSchema, project, execute, get meter() { return meter },
    usage(sample) {
      const { inputTokens, cacheReadTokens, cacheWriteTokens = 0 } = sample ?? {}
      const total = inputTokens + cacheReadTokens + cacheWriteTokens
      cache = positive(total) ? `${Math.round(100 * cacheReadTokens / total)}%` : null
    } }
}

export function createOrchContext({ root } = {}) {
  const scopes = new Map()
  let db
  function scope(sessionId, role) {
    if (typeof sessionId !== 'string' || !sessionId || !['planner', 'executor'].includes(role)) throw new TypeError('Invalid Orch context identity')
    const key = `${role}:${digest(sessionId)}`
    if (!scopes.has(key)) {
      if (!db) {
        const file = root ? join(root, 'context.sqlite') : ':memory:'
        if (root) {
          mkdirSync(root, { recursive: true, mode: 0o700 })
          closeSync(openSync(file, 'a', 0o600))
        }
        db = new DatabaseSync(file)
        db.exec(`PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS edits(
          scope TEXT, id TEXT, chars INTEGER, note TEXT, PRIMARY KEY(scope,id))`)
      }
      scopes.set(key, createScope(key, db))
    }
    return scopes.get(key)
  }
  return { scope,
    disposeSession(id) { for (const role of ['planner', 'executor']) scopes.delete(`${role}:${digest(id)}`) },
    dispose() { scopes.clear(); db?.close(); db = undefined } }
}

export function registerContextTool(ctx, host, role = 'planner') {
  return ctx.tools.register(definition((args, { agent }) => {
    const session = agent.session
    const executor = host.executorSessions?.has(session.id)
    if (role === 'executor' ? !executor : executor || !host.attached(session) || session.header?.parentSession) {
      return { ok: false, error: 'No active Orch context for this role.' }
    }
    return host.context.scope(session.id, role).execute(args)
  }))
}

// DSH 0.3 freezes requests and next() takes no replacement. Compose with the
// existing pool once. Its own policy reissue spreads this request marker; a
// direct reissue also skips both layers. Never suppress unrelated sessions.
export function withOrchContext(ctx, host, plannerPool = (_, next) => next()) {
  const projected = Symbol('orch.context')
  return (request, next) => {
    if (request[projected] || request.__orchPlannerManaged) return next()
    if (!request.sessionId || request.purpose !== undefined || !Array.isArray(request.messages)) return next()
    const session = (ctx.get?.('sessions') ?? ctx.sessions)?.get(request.sessionId)
    const executor = host.executorSessions?.has(request.sessionId)
    if (!executor && (!session || !host.attached(session) || session.header?.parentSession)) return next()
    return (async function* () {
      const llm = ctx.get?.('llm') ?? ctx.llm
      const mem = host.context.scope(request.sessionId, executor ? 'executor' : 'planner')
      const current = session?.requestContext?.()
      let info
      if (!current?.contextWindow || current.model !== request.model || current.provider !== request.provider) {
        try { info = await llm.resolveModelInfo?.(request.provider, request.model, request.signal) }
        catch { request.signal?.throwIfAborted() }
      }
      const messages = mem.project(request.messages, { ...request, contextWindow: info?.context?.contextWindow ?? current?.contextWindow,
        maxTokens: request.maxTokens ?? info?.defaultMaxTokens })
      const target = { ...request, messages, [projected]: true }
      const forward = messages === request.messages ? next : () => llm.stream(target)
      for await (const chunk of executor ? forward() : plannerPool(target, forward)) {
        if (chunk.type === 'usage') mem.usage(chunk.usage)
        yield chunk
      }
    })()
  }
}
