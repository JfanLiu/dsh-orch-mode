import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { isPlainObject } from './protocol.mjs'
import { diag } from '../log.mjs'

const SUPPORTED_VERSIONS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'])
const MAX_BODY_BYTES = 2 * 1024 * 1024
// Antigravity packs MCP tools into an ~20 KiB Eager budget smallest-first;
// compacting verbose descriptions keeps large core tools (orch_work, pwsh) eager.
const MCP_EAGER_TARGET_BYTES = 15_500
const MCP_OVERFLOW_CAP_BYTES = 16_384
const MCP_MAX_SINGLE_TOOL_BYTES = 1_900
const CORE_TOOLS = new Set(['orch_work', 'orch_memory', 'read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'bash'])
const PROTECTED_TOOLS = new Set([
  ...CORE_TOOLS,
  'working_directory', 'ask_user_question', 'todo_write', 'read_image', 'web_fetch', 'skill', 'present',
  'job_list', 'job_output', 'job_kill', 'create_goal', 'get_goal', 'update_goal',
])

function trimDescription(text, max) {
  if (typeof text !== 'string' || max <= 0) return ''
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const slice = clean.slice(0, max - 1)
  const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('。'))
  if (sentenceEnd >= Math.floor(max * 0.45)) return slice.slice(0, sentenceEnd + 1).trim()
  const clauseEnd = slice.lastIndexOf('; ')
  if (clauseEnd >= Math.floor(max * 0.55)) return slice.slice(0, clauseEnd).trim() + '.'
  const spaceEnd = slice.lastIndexOf(' ')
  return (spaceEnd >= Math.floor(max * 0.6) ? slice.slice(0, spaceEnd) : slice).replace(/[,;:\s]+$/, '') + '…'
}

function compactSchemaNode(node, maxPropDesc, inPropertiesMap = false) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(item => compactSchemaNode(item, maxPropDesc, false))
  const out = {}
  for (const [k, v] of Object.entries(node)) {
    if (!inPropertiesMap && k === 'description' && typeof v === 'string') {
      if (maxPropDesc > 0 && v.trim()) out[k] = trimDescription(v, maxPropDesc)
      continue
    }
    if (!inPropertiesMap && k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = compactSchemaNode(v, maxPropDesc, true)
      continue
    }
    out[k] = compactSchemaNode(v, maxPropDesc, false)
  }
  return out
}

function measureToolBytes(tool) {
  return Buffer.byteLength(JSON.stringify({
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  }), 'utf8')
}

function measureListBytes(list) {
  let total = 0
  let max = 0
  for (const tool of list) {
    const b = measureToolBytes(tool)
    total += b
    if (b > max) max = b
  }
  return { total, max }
}

export function compactMcpTools(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return []
  const initial = measureListBytes(rawList)
  if (initial.total <= MCP_EAGER_TARGET_BYTES) {
    return rawList
  }

  const passes = [
    { coreDesc: 200, coreProp: 96, otherDesc: 120, otherProp: 48 },
    { coreDesc: 200, coreProp: 90, otherDesc: 100, otherProp: 0 },
    { coreDesc: 160, coreProp: 56, otherDesc: 80, otherProp: 0 },
    { coreDesc: 140, coreProp: 0, otherDesc: 60, otherProp: 0 },
  ]

  let candidate = rawList
  for (const pass of passes) {
    candidate = rawList.map(tool => {
      const core = CORE_TOOLS.has(tool.name)
      return {
        name: tool.name,
        description: trimDescription(tool.description, core ? pass.coreDesc : pass.otherDesc),
        inputSchema: compactSchemaNode(tool.inputSchema, core ? pass.coreProp : pass.otherProp),
      }
    })
    const m = measureListBytes(candidate)
    if (m.total <= MCP_EAGER_TARGET_BYTES && m.max <= MCP_MAX_SINGLE_TOOL_BYTES) {
      return candidate
    }
  }

  // Extreme overflow guard (e.g. 60+ plugin tools): keep core & protected tools first.
  if (measureListBytes(candidate).total <= MCP_OVERFLOW_CAP_BYTES) return candidate
  const tier = tool => (CORE_TOOLS.has(tool.name) ? 0 : PROTECTED_TOOLS.has(tool.name) ? 1 : 2)
  const kept = []
  let used = 0
  for (const t of [0, 1, 2]) {
    for (const tool of candidate) {
      if (tier(tool) !== t) continue
      const b = measureToolBytes(tool)
      if (t === 0 || used + b <= MCP_OVERFLOW_CAP_BYTES) {
        kept.push(tool)
        used += b
      }
    }
  }
  return kept
}

function sendJson(res, status, value) {
  if (res.destroyed || res.writableEnded) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
    connection: 'close',
  })
  res.end(body)
}

function sendStatus(res, status) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { connection: 'close' })
  res.end()
}

function normalizeToolResult(result) {
  if (isPlainObject(result) && Array.isArray(result.content)) {
    const content = result.content
      .filter(item => isPlainObject(item) && typeof item.type === 'string')
      .map(item => (item.type === 'text' ? { type: 'text', text: String(item.text ?? '') } : { ...item }))
    return { content, ...(result.isError === true ? { isError: true } : {}) }
  }
  const text = typeof result === 'string' ? result : JSON.stringify(result ?? null)
  return { content: [{ type: 'text', text }] }
}

/**
 * Start an authenticated loopback HTTP JSON-RPC MCP server on `127.0.0.1:0`.
 * Compatible with Antigravity ACP `mcpServers: [{ type: 'http', name, url, headers }]`.
 */
export async function createMcpHttpServer({ name = 'dsh_mcp', version = '0.1.0', tools = [], onCall, captureScope } = {}) {
  const token = randomBytes(32).toString('hex')
  const expectedAuth = Buffer.from(`Bearer ${token}`)
  const sockets = new Set()
  let toolList = []
  let toolNames = new Set()

  let lists = 0
  function setTools(next = []) {
    const normalized = Array.isArray(next)
      ? next.filter(t => isPlainObject(t) && typeof t.name === 'string' && t.name.trim()).map(t => ({
          name: t.name.trim(),
          description: typeof t.description === 'string' ? t.description : '',
          inputSchema: isPlainObject(t.inputSchema) ? t.inputSchema : { type: 'object', properties: {} },
        }))
      : []
    toolList = compactMcpTools(normalized)
    toolNames = new Set(toolList.map(t => t.name))
  }
  setTools(tools)

  const isAuthorized = req => {
    const header = req.headers.authorization
    return typeof header === 'string' && Buffer.byteLength(header) === expectedAuth.length && timingSafeEqual(Buffer.from(header), expectedAuth)
  }

  const server = createServer({ maxHeaderSize: 16384, headersTimeout: 10000, connectionsCheckingInterval: 1000 }, (req, res) => {
    if (req.method === 'GET' && req.url?.startsWith('/.well-known/')) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }
    if (req.method !== 'POST' || req.url !== '/mcp' || req.headers.origin || !isAuthorized(req)) {
      sendJson(res, 403, { jsonrpc: '2.0', error: { code: -32003, message: 'Forbidden' }, id: null })
      return
    }
    const scope = captureScope?.()
    const chunks = []
    let size = 0
    let aborted = false
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableFinished) { aborted = true; controller.abort() } })
    req.on('error', () => { aborted = true; controller.abort() })
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) { aborted = true; req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', async () => {
      if (aborted) return
      let msg
      try {
        msg = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null })
        return
      }
      if (!isPlainObject(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
        sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request' }, id: msg?.id ?? null })
        return
      }
      const hasId = Object.hasOwn(msg, 'id') && msg.id !== undefined && msg.id !== null
      if (!hasId || msg.method.startsWith('notifications/')) {
        sendStatus(res, 202)
        return
      }

      const id = msg.id
      const params = isPlainObject(msg.params) ? msg.params : {}
      try {
        if (msg.method === 'server/discover') {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: { serverInfo: { name, version }, capabilities: { tools: { listChanged: false } } },
          })
          return
        }
        if (msg.method === 'initialize') {
          const reqVer = params.protocolVersion
          const protocolVersion = SUPPORTED_VERSIONS.has(reqVer) ? reqVer : '2025-06-18'
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version } },
          })
          return
        }
        if (msg.method === 'ping') {
          sendJson(res, 200, { jsonrpc: '2.0', id, result: {} })
          return
        }
        if (msg.method === 'tools/list') {
          lists++
          if (name === 'dsh_orch') {
            const { total, max } = measureListBytes(toolList)
            diag(`Planner MCP tools/list served (${toolList.length} tools, ${total} B, max ${max} B): ${toolList.map(t => t.name).join(', ')}`)
          }
          sendJson(res, 200, { jsonrpc: '2.0', id, result: { tools: toolList } })
          return
        }
        if (msg.method === 'tools/call') {
          const toolName = typeof params.name === 'string' ? params.name : ''
          if (!toolNames.has(toolName)) {
            sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${toolName}` } })
            return
          }
          if (typeof onCall !== 'function') {
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              result: { content: [{ type: 'text', text: 'Tool handler unavailable' }], isError: true },
            })
            return
          }
          try {
            const rawArgs = isPlainObject(params.arguments) ? params.arguments : {}
            const raw = await onCall({ name: toolName, args: rawArgs, meta: params._meta, signal: controller.signal }, scope)
            if (!aborted) sendJson(res, 200, { jsonrpc: '2.0', id, result: normalizeToolResult(raw) })
          } catch (err) {
            if (aborted) return
            if (Number.isInteger(err?.rpcCode)) {
              sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: err.rpcCode, message: err.message || 'Tool call error' } })
            } else {
              sendJson(res, 200, {
                jsonrpc: '2.0',
                id,
                result: { content: [{ type: 'text', text: err?.message || 'Tool execution failed' }], isError: true },
              })
            }
          }
          return
        }
        sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${msg.method}` } })
      } catch (err) {
        if (!aborted) {
          sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || 'Internal error' } })
        }
      }
    })
  })

  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('clientError', (_err, socket) => socket.destroy())

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, resolve)
  })

  const port = server.address().port
  const url = `http://127.0.0.1:${port}/mcp`

  return {
    name,
    port,
    url,
    token,
    setTools,
    get lists() { return lists },
    acpConfig(serverName = name) {
      return {
        type: 'http',
        name: serverName,
        url,
        headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
      }
    },
    close() {
      return new Promise(resolve => {
        server.close(() => resolve())
        server.closeAllConnections?.()
        for (const socket of sockets) socket.destroy()
      })
    },
  }
}
