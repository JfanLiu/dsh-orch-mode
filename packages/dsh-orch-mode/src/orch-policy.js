/**
 * Planner tool policy for Orchestrator sessions: `readonly` (default) hides and
 * rejects file-writing/command tools and external MCP tools for the planner while
 * orch_work / orch_memory and DSH's own read-only or interactive tools stay
 * available; `full` keeps the historical all-tools behavior. Shared by the native
 * planner request gate, the ACP planner MCP catalog, the execution fallback guard
 * and the host RPC.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const POLICY_MODES = Object.freeze(['readonly', 'full'])

/** Normalize a policy value: 'readonly'|'full', null when unset/invalid-empty, undefined when invalid. */
export function normalizePolicyMode(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if (!normalized) return null
  return POLICY_MODES.includes(normalized) ? normalized : undefined
}

// Exact (lowercase) names of write/command-capable tools the planner may not
// call directly under readonly. Read-only, planning and interactive tools are
// never listed, so everything else stays available without an allowlist.
const BLOCKED_TOOLS = Object.freeze(new Set([
  'write', 'edit', 'apply_patch', 'create_file',
  'delete_file', 'remove_file', 'rm', 'move_file', 'rename_file',
  'create_worktree',
  'pwsh', 'bash', 'shell', 'run_command', 'run_shell_command', 'execute_command', 'exec',
]))
// MCP-projected names arrive with a server prefix, e.g. mcp__server__write / mcp:server:write / mcp_dsh_orch_write.
const MCP_PREFIX = /^mcp(?:__|:|[-_])[a-z0-9_.-]*?(?:__|:)/
const DSH_ORCH_MCP_PREFIX = /^mcp_dsh_orch_/

/** Case-insensitive, MCP-prefix-compatible membership test for the planner deny list. */
export function isPlannerBlockedTool(name) {
  const raw = String(name ?? '').trim().toLowerCase()
  if (!raw) return false
  if (BLOCKED_TOOLS.has(raw)) return true
  const stripped = raw.replace(MCP_PREFIX, '').replace(DSH_ORCH_MCP_PREFIX, '')
  return stripped !== raw && BLOCKED_TOOLS.has(stripped)
}

// External MCP tools are projected by DSH as `mcp__<server>__<tool>` (or the
// rare `mcp:<server>:<tool>`); the ACP loopback projects DSH's own session tools
// as `mcp_dsh_orch_<tool>`, which is this plugin's server, never an external one.
const EXTERNAL_MCP_PREFIX = /^mcp(?:__|:)/i

/** Whether a tool name belongs to an external MCP server (not DSH's own tools). */
export function isExternalMcpTool(name) {
  const raw = String(name ?? '').trim()
  if (!raw) return false
  if (EXTERNAL_MCP_PREFIX.test(raw)) return true
  // Defensive: a projected name that still carries an external prefix after
  // stripping our loopback server stays classified as external.
  const stripped = raw.replace(DSH_ORCH_MCP_PREFIX, '')
  return stripped !== raw && EXTERNAL_MCP_PREFIX.test(stripped)
}

export function plannerBlockedErrorText(name) {
  return `[Orchestrator read-only constraint] Direct call to "${name}" is blocked in readonly mode. Delegate file edits, shell commands and external MCP tools via orch_work, or switch Planner Policy to Free mode.`
}

/** Remove blocked and external-MCP tools from a model-facing tool schema list. */
export function filterPlannerTools(tools = []) {
  const kept = [], removed = []
  for (const tool of Array.isArray(tools) ? tools : []) {
    const name = tool?.name
    if (typeof name === 'string' && (isPlannerBlockedTool(name) || isExternalMcpTool(name))) removed.push(name)
    else kept.push(tool)
  }
  return { tools: kept, removed }
}

export const POLICY_NOTICE = '[Orchestrator read-only constraint active] The planner in this session is under a read-only hard constraint: file-writing, command-execution and external MCP tools are hidden, and any direct call to them is rejected without running. Inspect freely (read/glob/grep and equivalents), plan, and answer the user directly; route every edit, write, command, external tool call, build or test through orch_work — the executor performs it there.'

const noticeText = message => typeof message?.content === 'string' ? message.content
  : Array.isArray(message?.content)
    ? message.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n')
    : ''

/** Keep the notice with the stable system prefix, never after a tool result.
 * Enforcement remains in tool admission/guards, independent of the notice. */
export function appendPolicyNotice(messages = [], notice = POLICY_NOTICE) {
  if (!Array.isArray(messages) || !notice) return messages
  let i = 0
  while (messages[i]?.role === 'system') {
    if (noticeText(messages[i]) === notice) return messages
    i++
  }
  const policy = { role: 'system', content: [{ type: 'text', text: notice }] }
  return [...messages.slice(0, i), policy, ...messages.slice(i)]
}

/**
 * Global default policy persisted as one JSON document beside the pools file.
 * Corrupt or unknown documents fall back to the safe `readonly` default.
 */
export function createPolicyDefaults(root) {
  const file = join(root, 'policy.json')
  const empty = () => ({ version: 1, plannerTools: 'readonly' })
  const read = () => {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      if (raw?.version !== 1) return empty()
      return { version: 1, plannerTools: normalizePolicyMode(raw.plannerTools) === 'full' ? 'full' : 'readonly' }
    } catch { return empty() }
  }
  return {
    file,
    read,
    save(mode) {
      if (mode !== 'readonly' && mode !== 'full') throw new TypeError('Expected readonly or full')
      const next = { version: 1, plannerTools: mode }
      mkdirSync(root, { recursive: true, mode: 0o700 })
      const scratch = `${file}.${randomUUID()}.tmp`
      try { writeFileSync(scratch, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 }); renameSync(scratch, file) }
      finally { try { unlinkSync(scratch) } catch {} }
      return next
    },
  }
}
