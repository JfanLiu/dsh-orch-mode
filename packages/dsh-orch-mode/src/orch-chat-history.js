import { scrub } from './orch-store.js'

const WINDOW = 512, ROWS = 48, PAGE = 96 * 1024, ROW = 16 * 1024
const offset = n => Number.isSafeInteger(n) && n >= 0
const unavailable = () => new Error('Executor history is unavailable for this session.')

function verify(header, parentId, childId) {
  if (header?.id !== childId || header.parentSession !== parentId || header.origin !== 'subagent') throw unavailable()
}

function publicText(message) {
  if (!Array.isArray(message?.content)) return ''
  return message.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
}

function row({ seq, type, data }, tools) {
  let role, tool, text, isError
  switch (type) {
    case 'user/message':
      // Unlike assistant and tool events, user/message stores the message itself.
      if (data.source?.kind === 'user') role = 'user'
      else if (data.source?.kind === 'orch-planner') role = 'planner'
      else return
      text = publicText(data)
      break
    case 'assistant/message':
      role = 'assistant'
      text = publicText(data.message)
      break
    case 'tool/call':
      role = 'tool'
      tool = data.name
      text = data.arguments
      break
    case 'tool/result':
      role = 'tool'
      tool = tools.get(data.message?.toolCallId) ?? 'tool'
      isError = data.message?.isError === true
      text = publicText(data.message) || (isError ? '[Tool failed]' : '[No text output]')
      break
    default: return
  }
  if (typeof text !== 'string' || !text.trim()) return
  text = scrub(text)
  if (text.length > ROW) text = text.slice(0, ROW - 20).toWellFormed() + '\n[truncated]'
  return { seq, role, text, ...(typeof tool === 'string' ? { tool: tool.slice(0, 128) } : {}),
    ...(isError === undefined ? {} : { isError }) }
}

function page(events, start, inherited) {
  const tools = new Map()
  for (const event of events) if (event.type === 'tool/call') tools.set(event.data.callId, event.data.name)
  const messages = []
  let remaining = PAGE, before = start
  for (let i = events.length - 1; i >= 0; i--) {
    const item = row(events[i], tools)
    if (!item) continue
    if (messages.length === ROWS || item.text.length > remaining) {
      before = messages.at(-1).seq
      break
    }
    messages.push(item)
    remaining -= item.text.length
  }
  return { messages: messages.reverse(), ...(before > inherited ? { before } : {}) }
}

// Use only read leases. In particular, opening the viewer must not claim a
// writer or recreate a child outside the parent's scoped tool admission.
export async function chatHistory(ctx, parentId, childId, before, ownBranch = false) {
  if (before !== undefined && !offset(before)) throw new TypeError('Invalid history cursor.')
  if (!parentId || !childId || parentId === childId) throw unavailable()
  const live = ctx.get('sessions')?.get(childId)
  if (live) {
    verify(live.header, parentId, childId)
    const inherited = ownBranch ? 0 : live.inheritedEventCount ?? 0
    const end = Math.min(before ?? live.seq, live.seq)
    if (end <= inherited) return { messages: [] }
    const start = Math.max(inherited, end - WINDOW)
    return page(await live.readEvents(start, end), start, inherited)
  }
  const store = ctx.get('sessionPersistence')
  if (!store) throw unavailable()
  const snapshot = await store.stat(childId)
  verify(snapshot?.header, parentId, childId)
  const handle = await store.open(childId, 'read')
  try {
    verify(handle.header, parentId, childId)
    const inherited = ownBranch ? 0 : handle.inheritedEventCount ?? 0
    // JSONL stat may omit eventCount. A single tail discovery read avoids
    // repeated decompression of the same session for offset probes.
    const count = snapshot.eventCount
    if (!offset(count) && before === undefined) {
      const { events } = await handle.read(inherited)
      const tail = events.slice(-WINDOW)
      return page(tail, inherited + events.length - tail.length, inherited)
    }
    const end = offset(count) ? Math.min(before ?? count, count) : before
    if (end <= inherited) return { messages: [] }
    const start = Math.max(inherited, end - WINDOW)
    const { events } = await handle.read(start, end - start)
    if (!events.length && start > inherited) throw new TypeError('Invalid history cursor.')
    return page(events, start, inherited)
  } finally { await handle.close() }
}
