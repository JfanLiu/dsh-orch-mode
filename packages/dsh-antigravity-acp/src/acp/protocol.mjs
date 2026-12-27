import { extname, isAbsolute, relative, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { fileURLToPath } from 'node:url'

export const DEFAULT_ALLOWED_SERVERS = Object.freeze(['dsh_orch', 'dsh_exec', 'dsh_normal'])
const MCP_TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,128}$/
const HOST_READ_MEDIA_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.svg',
  '.pdf', '.mp4', '.mov', '.webm', '.avi', '.mkv', '.mp3', '.wav', '.ogg', '.m4a', '.flac',
])
const HOST_WRITE_INPUT_KEYS = new Set([
  'content', 'replacement', 'target', 'edits', 'commandline', 'command', 'overwrite', 'append', 'newstring', 'oldstring',
])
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

function parseToolInput(raw) {
  let input = raw
  if (typeof raw === 'string') {
    try { input = JSON.parse(raw) } catch { return null }
  }
  return isPlainObject(input) ? input : null
}

function normalizeHostPath(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes('\0')) return null
  let candidate = trimmed
  if (/^file:\/\//i.test(candidate)) {
    try { candidate = fileURLToPath(candidate) } catch { return null }
  }
  if (!isAbsolute(candidate)) return null
  return resolve(candidate)
}

function isAllowedOffloadPath(resolvedPath, allowedOffloadRoots) {
  if (!Array.isArray(allowedOffloadRoots) || !allowedOffloadRoots.length) return false
  const win = process.platform === 'win32'
  const target = win ? resolvedPath.toLowerCase() : resolvedPath
  for (const root of allowedOffloadRoots) {
    if (typeof root !== 'string' || !root.trim()) continue
    const base = resolve(root)
    const rel = relative(win ? base.toLowerCase() : base, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue
    const parts = rel.split(/[\\/]+/).filter(Boolean)
    if (parts.length >= 5
      && parts[0] !== '.' && parts[0] !== '..'
      && parts[1] === '.system_generated'
      && parts[2] === 'steps'
      && /^\d+$/.test(parts[3])) {
      return true
    }
  }
  return false
}

function matchAdmittedHostReadFile(toolCall, allowedOffloadRoots) {
  if (!isPlainObject(toolCall)) return null
  const name = typeof toolCall.name === 'string' ? toolCall.name.trim() : ''
  const title = typeof toolCall.title === 'string' ? toolCall.title.trim() : ''
  const isReadFileTool = /^(?:default_api:)?read_file$/i.test(name)
    || (!name && /^(?:Run\s+)?read_file\b/i.test(title))
    || (!name && toolCall.kind === 'read' && /^Read\b/i.test(title))
  if (!isReadFileTool) return null

  const input = parseToolInput(toolCall.rawInput)
  if (input) {
    for (const key of Object.keys(input)) {
      if (HOST_WRITE_INPUT_KEYS.has(key.replace(/[^a-z0-9]/gi, '').toLowerCase())) return null
    }
  }

  let rawPath = null
  if (input) {
    for (const [key, value] of Object.entries(input)) {
      if (typeof value !== 'string') continue
      const norm = key.replace(/[^a-z0-9]/gi, '').toLowerCase()
      if (norm === 'path' || norm === 'filepath' || norm === 'file' || norm === 'absolutepath' || norm === 'uri') {
        rawPath = value
        break
      }
    }
  }
  if (!rawPath && Array.isArray(toolCall.locations) && toolCall.locations.length === 1 && typeof toolCall.locations[0]?.path === 'string') {
    rawPath = toolCall.locations[0].path
  }
  const resolvedPath = normalizeHostPath(rawPath)
  if (!resolvedPath) return null

  const ext = extname(resolvedPath).toLowerCase()
  if (HOST_READ_MEDIA_EXTS.has(ext) || isAllowedOffloadPath(resolvedPath, allowedOffloadRoots)) {
    return { server: 'host', tool: 'read_file', fullName: 'host:read_file', hostRead: true, path: resolvedPath }
  }
  return null
}

/**
 * Decide an ACP `session/request_permission` request.
 * Selects `allow_always` or `allow_once` for admitted MCP servers (`dsh_orch`, `dsh_exec`, `dsh_normal`)
 * while a turn is active, allows single-use (`allow_once`) host `read_file` strictly for media/image
 * files or Antigravity `.system_generated/steps/*` offload files, and denies all other host tools.
 */
export function decidePermission(
  request,
  allowedServers = DEFAULT_ALLOWED_SERVERS,
  { turnActive = true, preferAlways = false, isToolAllowed, allowedOffloadRoots = [] } = {},
) {
  const options = Array.isArray(request?.options) ? request.options : []
  const reject = options.find(o => (o?.kind === 'reject_once' || o?.kind === 'reject_always') && isIdString(o.optionId))
  const refusal = reject ? { outcome: { outcome: 'selected', optionId: reject.optionId } } : CANCELLED_OUTCOME
  if (!turnActive) return refusal

  const admitted = allowedServers instanceof Set ? allowedServers : new Set(allowedServers)
  const identity = matchAdmittedMcpTool(request?.toolCall, admitted)
    ?? matchAdmittedHostReadFile(request?.toolCall, allowedOffloadRoots)
  if (!identity) return refusal
  if (typeof isToolAllowed === 'function' && !isToolAllowed({ ...identity, toolCall: request.toolCall, rawInput: request.toolCall?.rawInput })) {
    return refusal
  }

  // Never grant `allow_always` to native host `read_file`: every call must be path-checked.
  const order = identity.hostRead
    ? ['allow_once']
    : preferAlways ? ['allow_always', 'allow_once'] : ['allow_once', 'allow_always']
  for (const kind of order) {
    const match = options.find(o => o?.kind === kind && isIdString(o.optionId))
    if (match) return { outcome: { outcome: 'selected', optionId: match.optionId } }
  }
  return refusal
}
