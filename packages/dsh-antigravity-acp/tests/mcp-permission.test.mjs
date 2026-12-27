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

test('Tier A: host read_file allows media/images and Antigravity step offloads with allow_once only', () => {
  const brainRoot = process.platform === 'win32'
    ? 'C:\\Users\\demo\\.gemini\\agy-acp-probe\\brain'
    : '/home/demo/.gemini/agy-acp-probe/brain'
  const imgPath = process.platform === 'win32' ? 'C:\\work\\chart.png' : '/work/chart.png'
  const pdfPath = process.platform === 'win32' ? 'C:\\work\\report.PDF' : '/work/report.PDF'
  const offloadTxt = `${brainRoot}${process.platform === 'win32' ? '\\' : '/'}conv-123${process.platform === 'win32' ? '\\.system_generated\\steps\\67\\output.txt' : '/.system_generated/steps/67/output.txt'}`
  const offloadUri = `file:///${offloadTxt.replace(/\\/g, '/').replace(/^\/+/, '')}`
  const transcriptPath = `${brainRoot}${process.platform === 'win32' ? '\\' : '/'}conv-123${process.platform === 'win32' ? '\\.system_generated\\logs\\transcript.jsonl' : '/.system_generated/logs/transcript.jsonl'}`
  const traversalPath = `${brainRoot}${process.platform === 'win32' ? '\\' : '/'}conv-123${process.platform === 'win32' ? '\\.system_generated\\steps\\67\\..\\..\\..\\..\\secret.env' : '/.system_generated/steps/67/../../../../secret.env'}`
  const codePath = process.platform === 'win32' ? 'C:\\work\\secret.env' : '/work/secret.env'

  const decideTierA = (toolCall, opts = {}) => decidePermission(
    { toolCall, options: OPTIONS },
    DEFAULT_ALLOWED_SERVERS,
    { turnActive: true, preferAlways: true, allowedOffloadRoots: [brainRoot], ...opts },
  )

  // Media / image reads allowed ONLY as allow_once (never allow_always)
  assert.equal(decideTierA({ name: 'read_file', rawInput: { Path: imgPath } }).outcome.optionId, 'allow-once')
  assert.equal(decideTierA({ name: 'default_api:read_file', rawInput: { Path: pdfPath } }).outcome.optionId, 'allow-once')
  assert.equal(decideTierA({ kind: 'read', title: 'Read chart.png', rawInput: { Path: imgPath } }).outcome.optionId, 'allow-once')
  assert.equal(decideTierA({ name: 'read_file', locations: [{ path: imgPath }] }).outcome.optionId, 'allow-once')

  // Antigravity .system_generated/steps/<N>/* offload files allowed ONLY as allow_once
  assert.equal(decideTierA({ name: 'read_file', rawInput: { Path: offloadTxt } }).outcome.optionId, 'allow-once')
  assert.equal(decideTierA({ name: 'read_file', rawInput: { Path: offloadUri } }).outcome.optionId, 'allow-once')

  // Non-media arbitrary files, logs outside steps/, traversal, relative paths, write tools stay refused
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: codePath } })))
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: transcriptPath } })))
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: traversalPath } })))
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: 'relative.png' } })))
  assert.ok(!isAllowed(decideTierA({ name: 'write_file', rawInput: { Path: imgPath, Content: 'x' } })))
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: imgPath, Content: 'x' } })))
  assert.ok(!isAllowed(decideTierA({ name: 'run_command', rawInput: { CommandLine: 'echo hi' } })))
  assert.ok(!isAllowed(decideTierA({ name: 'read_file', rawInput: { Path: offloadTxt } }, { allowedOffloadRoots: [] })))
})
