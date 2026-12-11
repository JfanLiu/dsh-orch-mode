import assert from 'node:assert/strict'
import test from 'node:test'
import { decidePermission, DEFAULT_ALLOWED_SERVERS } from '../src/acp/protocol.mjs'

const OPTIONS = [
  { kind: 'allow_once', optionId: 'allow-once' },
  { kind: 'allow_always', optionId: 'allow-always' },
  { kind: 'reject_once', optionId: 'reject' },
]

const decide = (name, rawInput) =>
  decidePermission({ toolCall: { name, rawInput }, options: OPTIONS }, DEFAULT_ALLOWED_SERVERS, { turnActive: true })

const isAllowed = decision => decision?.outcome?.outcome === 'selected'
  && (decision.outcome.optionId === 'allow-once' || decision.outcome.optionId === 'allow-always')

test('legacy eager MCP tool names stay admitted', () => {
  assert.ok(isAllowed(decide('mcp_dsh_normal_read', { path: 'a.ts' })))
  const titled = decidePermission(
    { toolCall: { name: 'run_tool', title: 'Run mcp_dsh_exec_grep', rawInput: { pattern: 'x' } }, options: OPTIONS },
    DEFAULT_ALLOWED_SERVERS,
    { turnActive: true },
  )
  assert.ok(isAllowed(titled))
})

test('lazy call_mcp_tool resolves ServerName/ToolName from rawInput', () => {
  assert.ok(isAllowed(decide('call_mcp_tool', { ServerName: 'dsh_normal', ToolName: 'read', arguments: { path: 'a.ts' } })))
  assert.ok(isAllowed(decide('call_mcp_tool', { server_name: 'dsh_exec', tool_name: 'pwsh' })))
  assert.ok(isAllowed(decide('call_mcp_tool', JSON.stringify({ ServerName: 'dsh_orch', ToolName: 'orch_work' }))))
})

test('lazy call_mcp_tool still refuses unadmitted servers and native host tools', () => {
  assert.ok(!isAllowed(decide('call_mcp_tool', { ServerName: 'some_other_server', ToolName: 'read' })))
  assert.ok(!isAllowed(decide('call_mcp_tool', { ServerName: 'dsh_normal' })))
  assert.ok(!isAllowed(decide('read_file', { path: 'a.ts' })))
  assert.ok(!isAllowed(decidePermission({ toolCall: { name: 'call_mcp_tool', rawInput: { ServerName: 'dsh_normal', ToolName: 'read' } }, options: OPTIONS }, DEFAULT_ALLOWED_SERVERS, { turnActive: false })))
})
