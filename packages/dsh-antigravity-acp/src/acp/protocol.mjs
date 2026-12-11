import { StringDecoder } from 'node:string_decoder'

export const DEFAULT_ALLOWED_SERVERS = Object.freeze(['dsh_orch', 'dsh_exec', 'dsh_normal'])
const MCP_TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,128}$/
const CANCELLED_OUTCOME = Object.freeze({ outcome: { outcome: 'cancelled' } })

export const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export const isIdString = value =>
  typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value)

// DSH's foreground agent loop always supplies these fields. A background task
// may inherit the agent through async context, but that does not qualify it as chat.
export function isDshConversationRequest(request) {
  return request?.purpose === undefined && isIdString(request?.sessionId) &&
    Boolean(request.signal) && Array.isArray(request.toolHistory?.tools) && Array.isArray(request.toolHistory?.updates)
}

export function safeError(code, message) {
  return Object.assign(new Error(message), { code })
}

export function bounded(promise, ms, error) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(error), ms)
      timer.unref?.()
    }),
  ]).finally(() => clearTimeout(timer))
}

/** Bounded NDJSON reader for ACP JSON-RPC 2.0 over stdio. */
export function jsonLines(stream, { onMessage, onError, maxBytes = 2 * 1024 * 1024 }) {
  const utf8 = new StringDecoder('utf8')
  let fragments = []
  let size = 0
  let failed = false

  const fail = err => {
    if (failed) return
    failed = true
    onError?.(err)
  }

  stream.on('data', bytes => {
    if (failed) return
    let start = 0
    while (start < bytes.length && !failed) {
      const nl = bytes.indexOf(10, start)
      const end = nl === -1 ? bytes.length : nl
      size += end - start
      if (size > maxBytes) { fail(safeError('ACP_FRAME_LIMIT', 'ACP frame exceeded size limit')); return }
      if (end > start) fragments.push(utf8.write(bytes.subarray(start, end)))
      if (nl === -1) break
      const line = fragments.join('') + utf8.end()
      fragments = []
      size = 0
      start = nl + 1
      if (!line.trim()) continue
      try {
        const msg = JSON.parse(line)
        if (!isPlainObject(msg) || msg.jsonrpc !== '2.0') { fail(safeError('ACP_PROTOCOL', 'Invalid JSON-RPC frame')); return }
        onMessage(msg)
      } catch (err) {
        fail(err)
      }
    }
  })
  stream.on('error', fail)
  stream.on('end', () => { if (size) fail(safeError('ACP_PROTOCOL', 'Truncated ACP JSON-RPC frame')) })
}

export function writeLine(stream, message, callback) {
  if (!stream || stream.destroyed || stream.writableEnded) return false
  try {
    const frame = message.jsonrpc === '2.0' ? message : { jsonrpc: '2.0', ...message }
    stream.write(`${JSON.stringify(frame)}\n`, callback)
    return true
  } catch {
    return false
  }
}

/** Extract prompt/session/Antigravity capabilities from ACP `initialize` result. */
export function parseCapabilities(hello) {
  const caps = isPlainObject(hello?.agentCapabilities)
    ? hello.agentCapabilities
    : isPlainObject(hello?.capabilities) ? hello.capabilities : {}
  const prompt = isPlainObject(caps.promptCapabilities) ? caps.promptCapabilities : {}
  const antigravity = isPlainObject(caps._meta?.antigravity) ? { ...caps._meta.antigravity } : null
  return {
    protocolVersion: hello?.protocolVersion ?? null,
    loadSession: Boolean(caps.loadSession ?? caps.load_session),
    image: Boolean(prompt.image),
    audio: Boolean(prompt.audio),
    embeddedContext: Boolean(prompt.embeddedContext),
    antigravity,
  }
}

/** Parse ACP `session/new` or `session/load` `configOptions` by category (`model`, `thought_level`, `mode`). */
export function parseConfigOptions(options) {
  const out = {}
  if (!Array.isArray(options)) return out
  for (const option of options) {
    if (!isPlainObject(option) || !isIdString(option.id) || option.type !== 'select' || !Array.isArray(option.options)) continue
    const category = typeof option.category === 'string' && option.category ? option.category : option.id
    const values = option.options
      .filter(item => isIdString(item?.value))
      .map(item => ({
        value: item.value,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.value,
        ...(typeof item.description === 'string' && item.description.trim() ? { description: item.description.trim() } : {}),
      }))
    if (!values.length) continue
    out[category] = {
      id: option.id,
      name: typeof option.name === 'string' && option.name.trim() ? option.name.trim() : option.id,
      current: isIdString(option.currentValue) ? option.currentValue : null,
      values,
    }
  }
  return out
}

/**
 * Antigravity 1.5.28+ loads client-configured MCP servers lazily: every call arrives as
 * a single `call_mcp_tool` whose `rawInput` names the real server and tool, instead of
 * one `mcp_<server>_<tool>` per tool. Resolve that target so the same admission rules
 * still apply. Older clients never take this path.
 */
function lazyMcpTarget(toolCall) {
  const raw = toolCall?.rawInput
  let input = raw
  if (typeof raw === 'string') {
    try { input = JSON.parse(raw) } catch { return null }
  }
  if (!isPlainObject(input)) return null
  const read = wanted => {
    for (const [key, value] of Object.entries(input)) {
      if (typeof value !== 'string') continue
      if (key.replace(/[^a-z0-9]/gi, '').toLowerCase() === wanted) return value.trim()
    }
    return null
  }
  const server = read('servername') ?? read('server') ?? read('mcpserver') ?? read('serverid')
  const tool = read('toolname') ?? read('tool') ?? read('toolid')
  return server && tool ? { server, tool } : null
}

function admitsServer(admitted, server) {
  return admitted instanceof Set ? admitted.has(server) : admitted.includes(server)
}

function matchAdmittedMcpTool(toolCall, admitted) {
  if (!isPlainObject(toolCall)) return null
  const candidates = []
  if (typeof toolCall.name === 'string') candidates.push(toolCall.name.trim())
  if (typeof toolCall.title === 'string') {
    const title = toolCall.title.trim()
    candidates.push(title.startsWith('Run ') ? title.slice(4).trim() : title)
  }
  for (const raw of candidates) {
    for (const server of admitted) {
      const prefix = `mcp_${server}_`
      if (!raw.startsWith(prefix)) continue
      const tool = raw.slice(prefix.length)
      if (MCP_TOOL_NAME_RE.test(tool)) return { server, tool, fullName: raw }
    }
  }
  // Lazy dispatcher: the concrete target lives in rawInput.
  const lazy = candidates.some(raw => /(?:^|[^a-z0-9])call_mcp_tool$/i.test(raw)) ? lazyMcpTarget(toolCall) : null
  if (lazy && admitsServer(admitted, lazy.server) && MCP_TOOL_NAME_RE.test(lazy.tool)) {
    return { server: lazy.server, tool: lazy.tool, fullName: `call_mcp_tool:${lazy.server}/${lazy.tool}` }
  }
  return null
}

/**
 * Decide an ACP `session/request_permission` request.
 * Selects `allow_always` or `allow_once` for admitted MCP servers (`dsh_orch`, `dsh_exec`, `dsh_normal`)
 * while a turn is active, and denies all non-admitted / native host tools.
 */
export function decidePermission(
  request,
  allowedServers = DEFAULT_ALLOWED_SERVERS,
  { turnActive = true, preferAlways = false, isToolAllowed } = {},
) {
  const options = Array.isArray(request?.options) ? request.options : []
  const reject = options.find(o => (o?.kind === 'reject_once' || o?.kind === 'reject_always') && isIdString(o.optionId))
  const refusal = reject ? { outcome: { outcome: 'selected', optionId: reject.optionId } } : CANCELLED_OUTCOME
  if (!turnActive) return refusal

  const admitted = allowedServers instanceof Set ? allowedServers : new Set(allowedServers)
  const identity = matchAdmittedMcpTool(request?.toolCall, admitted)
  if (!identity) return refusal
  if (typeof isToolAllowed === 'function' && !isToolAllowed({ ...identity, toolCall: request.toolCall, rawInput: request.toolCall?.rawInput })) {
    return refusal
  }

  const order = preferAlways ? ['allow_always', 'allow_once'] : ['allow_once', 'allow_always']
  for (const kind of order) {
    const match = options.find(o => o?.kind === kind && isIdString(o.optionId))
    if (match) return { outcome: { outcome: 'selected', optionId: match.optionId } }
  }
  return refusal
}
