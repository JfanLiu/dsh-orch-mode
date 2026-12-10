import { isExternalMcpTool } from './orch-policy.js'
import { readable } from './orch-exec-evidence.js'

export const MCP_GATEWAY_NAME = 'mcp_gateway'

/** Parse `mcp__<server>__<tool>` or `mcp:<server>:<tool>` into server + short tool name. */
export function parseExternalMcpName(fullName) {
  const raw = String(fullName ?? '').trim()
  if (!isExternalMcpTool(raw)) return null
  const normalized = raw.replace(/^mcp_dsh_orch_/, '')
  const dunder = /^mcp__([a-z0-9_.-]+?)__(.+)$/i.exec(normalized)
  if (dunder) return { server: dunder[1], tool: dunder[2], fullName: raw }
  const colon = /^mcp:([a-z0-9_.-]+?):(.+)$/i.exec(normalized)
  if (colon) return { server: colon[1], tool: colon[2], fullName: raw }
  return { server: 'external', tool: normalized, fullName: raw }
}

/** Index admitted external MCP tool schemas so they can be hidden upfront and queried lazily. */
export function collectExternalMcpCatalog(schemas = []) {
  const byFullName = new Map()
  const byServer = new Map()
  for (const schema of Array.isArray(schemas) ? schemas : []) {
    if (!schema || typeof schema.name !== 'string') continue
    const parsed = parseExternalMcpName(schema.name)
    if (!parsed) continue
    const entry = { ...parsed, schema }
    byFullName.set(parsed.fullName, entry)
    let list = byServer.get(parsed.server)
    if (!list) byServer.set(parsed.server, list = [])
    list.push(entry)
  }
  return { count: byFullName.size, byFullName, byServer }
}

export function buildMcpGatewaySchema(catalog) {
  const servers = [...catalog.byServer.entries()]
    .slice(0, 12)
    .map(([srv, items]) => `${srv} (${items.length})`)
    .join(', ')
  const more = catalog.byServer.size > 12 ? `, +${catalog.byServer.size - 12} more` : ''
  return {
    name: MCP_GATEWAY_NAME,
    description: `Discover and call external MCP server tools on demand without loading every schema upfront (available servers: ${servers}${more}). Use action="list" to browse tools, action="describe" to inspect full JSON parameter schemas before calling, and action="call" to invoke a tool.`,
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'describe', 'call'],
          description: 'list: list tools (optional server/query filter); describe: view full parameter schema of one tool; call: execute one tool.',
        },
        server: {
          type: 'string',
          description: 'Optional MCP server name (e.g. "feishu").',
        },
        tool: {
          type: 'string',
          description: 'Target tool for describe/call: short name (with server), "server/tool", or full "mcp__server__tool".',
        },
        query: {
          type: 'string',
          description: 'Optional case-insensitive keyword filter for action="list".',
        },
        args: {
          type: 'object',
          description: 'JSON object arguments for the target MCP tool when action="call".',
        },
      },
      required: ['action'],
    },
  }
}

export function resolveMcpToolEntry(catalog, { server, tool } = {}) {
  const rawTool = typeof tool === 'string' ? tool.trim() : ''
  const rawServer = typeof server === 'string' ? server.trim().toLowerCase() : ''
  if (!rawTool) return { error: 'Specify a non-empty "tool" name (use action="list" first to discover available tools).' }

  if (catalog.byFullName.has(rawTool)) return { entry: catalog.byFullName.get(rawTool) }

  let targetServer = rawServer
  let shortTool = rawTool
  if (!targetServer && rawTool.includes('/')) {
    const slash = rawTool.indexOf('/')
    targetServer = rawTool.slice(0, slash).trim().toLowerCase()
    shortTool = rawTool.slice(slash + 1).trim()
  }

  const matches = []
  for (const entry of catalog.byFullName.values()) {
    if (targetServer && entry.server.toLowerCase() !== targetServer) continue
    if (entry.tool === shortTool || entry.tool.toLowerCase() === shortTool.toLowerCase() || entry.fullName.toLowerCase() === rawTool.toLowerCase()) {
      matches.push(entry)
    }
  }
  if (matches.length === 1) return { entry: matches[0] }
  if (matches.length > 1) {
    return {
      error: `Ambiguous MCP tool "${rawTool}"; disambiguate with server or full name: ${matches.slice(0, 6).map(m => m.fullName).join(', ')}.`,
    }
  }
  const availableServers = [...catalog.byServer.keys()].join(', ') || 'none'
  return {
    error: `MCP tool "${rawTool}" not found${targetServer ? ` on server "${targetServer}"` : ''} (available servers: ${availableServers}). Call mcp_gateway with action="list" to inspect tool names.`,
  }
}

const oneLineDesc = desc => {
  const clean = String(desc ?? '').replace(/\s+/g, ' ').trim()
  return clean ? readable(clean, 140) : '(no description)'
}

export async function executeMcpGateway({ rawArguments, catalog, dispatchNative }) {
  let args
  try { args = JSON.parse(rawArguments) } catch {
    return { isError: true, stop: false, content: [{ type: 'text', text: 'Not executed: mcp_gateway arguments were not valid JSON.' }] }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { isError: true, stop: false, content: [{ type: 'text', text: 'Not executed: mcp_gateway arguments must be a JSON object.' }] }
  }
  const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : ''
  if (!['list', 'describe', 'call'].includes(action)) {
    return { isError: true, stop: false, content: [{ type: 'text', text: 'Not executed: mcp_gateway action must be "list", "describe", or "call".' }] }
  }

  if (action === 'list') {
    const srvFilter = typeof args.server === 'string' ? args.server.trim().toLowerCase() : ''
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
    const hits = []
    for (const entry of catalog.byFullName.values()) {
      if (srvFilter && entry.server.toLowerCase() !== srvFilter) continue
      if (q) {
        const hay = `${entry.server} ${entry.tool} ${entry.fullName} ${entry.schema?.description ?? ''}`.toLowerCase()
        if (!hay.includes(q)) continue
      }
      hits.push(entry)
    }
    if (!hits.length) {
      return {
        isError: false,
        stop: false,
        content: [{ type: 'text', text: `No external MCP tools matched${srvFilter ? ` server="${srvFilter}"` : ''}${q ? ` query="${q}"` : ''}. Available servers: ${[...catalog.byServer.keys()].join(', ') || '(none)'}.` }],
      }
    }
    const shown = hits.slice(0, 80).map(e => `- ${e.server}/${e.tool} (${e.fullName}): ${oneLineDesc(e.schema?.description)}`)
    if (hits.length > 80) shown.push(`… (${hits.length - 80} more tools omitted; narrow with server or query)`)
    return {
      isError: false,
      stop: false,
      content: [{ type: 'text', text: `External MCP tools (${hits.length}):\n${shown.join('\n')}` }],
    }
  }

  const resolved = resolveMcpToolEntry(catalog, { server: args.server, tool: args.tool })
  if (resolved.error) {
    return { isError: true, stop: false, content: [{ type: 'text', text: `Not executed: ${resolved.error}` }] }
  }
  const { entry } = resolved

  if (action === 'describe') {
    const payload = {
      server: entry.server,
      tool: entry.tool,
      fullName: entry.fullName,
      description: entry.schema?.description ?? '',
      parameters: entry.schema?.parameters ?? { type: 'object', properties: {} },
    }
    return {
      isError: false,
      stop: false,
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    }
  }

  const callArgs = args.args === undefined || args.args === null ? {} : args.args
  if (typeof callArgs !== 'object' || Array.isArray(callArgs)) {
    return { isError: true, stop: false, content: [{ type: 'text', text: 'Not executed: mcp_gateway action="call" requires args to be a JSON object.' }] }
  }
  return dispatchNative(entry.fullName, callArgs)
}
