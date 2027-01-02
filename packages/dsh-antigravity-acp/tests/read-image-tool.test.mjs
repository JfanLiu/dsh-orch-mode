import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTurnRunner } from '../src/turn-runner.mjs'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])
const PNG_B64 = PNG_BYTES.toString('base64')
const text = value => ({ type: 'text', text: value })
const msg = (id, value, role = 'user') => ({ id, role, content: [text(value)] })
const imageToolResult = (callId, attId = 'att-1') => ({
  id: 'tr-' + callId,
  role: 'tool',
  toolCallId: callId,
  content: [
    { type: 'text', text: 'Read image sample.png (image/png, 64x64)' },
    { type: 'image', attachment: { attachmentId: attId, mediaType: 'image/png', name: 'sample.png' } },
  ],
})

async function runStream(runner, messages, opts = {}) {
  const out = []
  for await (const chunk of runner.stream({
    role: 'normal',
    sessionId: opts.sessionId ?? 's-img',
    model: opts.model ?? 'gemini-4-neon',
    messages,
    tools: opts.tools ?? [{ name: 'read_image', description: 'Read image', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }],
    signal: opts.signal ?? new AbortController().signal,
  })) out.push(chunk)
  return out
}

function makeFixture(t, { supportsImage = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'acp-read-img-'))
  const imgFile = join(dir, 'sample.png')
  writeFileSync(imgFile, PNG_BYTES)
  const prompts = []
  let seq = 0
  const bridge = {
    behavior: null,
    getCachedCatalog: () => ({ capabilities: { image: supportsImage } }),
    async resetSession() {},
    async prompt(options) {
      const id = options.acpSessionId ?? 'acp-' + ++seq
      const blocks = options.prepareContent ? await options.prepareContent(id) : options.contentBlocks
      prompts.push({ id, blocks, options })
      return await bridge.behavior(options, id, blocks)
    },
  }
  const attachments = { async imageHostPath(ref) { return ref?.attachmentId === 'att-1' ? imgFile : null } }
  const runner = createTurnRunner({ bridge, attachments, normalModeTools: true, storePath: join(dir, 'sessions.json') })
  t.after(async () => { await runner.dispose(); rmSync(dir, { recursive: true, force: true }) })
  return { runner, bridge, prompts }
}

async function callMcp(server, name, args = {}, signal) {
  const headers = { 'content-type': 'application/json', ...Object.fromEntries(server.headers.map(h => [h.name, h.value])) }
  const res = await fetch(server.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal,
  })
  return await res.json()
}

test('read_image MCP tool result forwards real ImageContent (data + mimeType)', async t => {
  const { runner, bridge } = makeFixture(t, { supportsImage: true })
  let mcpReply = null
  bridge.behavior = async (o, id) => {
    mcpReply = await callMcp(o.mcpServers[0], 'read_image', { file_path: 'sample.png' })
    o.onEvent({ sessionUpdate: 'agent_message_chunk', content: text('saw-image') })
    return { sessionId: id, text: 'saw-image', stopReason: 'end_turn' }
  }
  const m = [msg('u1', 'check image')]
  const first = await runStream(runner, m)
  const callBlock = first.find(c => c.block?.type === 'tool-call').block
  const second = await runStream(runner, [...m, { id: 'a1', role: 'assistant', content: [callBlock] }, imageToolResult(callBlock.id)])
  assert.equal(mcpReply.result.isError, undefined)
  const imgBlock = mcpReply.result.content.find(b => b.type === 'image')
  assert.ok(imgBlock, 'expected image block in MCP result')
  assert.equal(imgBlock.mimeType, 'image/png')
  assert.equal(imgBlock.data, PNG_B64)
  assert.deepEqual(second.filter(c => c.type === 'text-delta').map(c => c.text), ['saw-image'])
})

test('read_image degrades gracefully to text notice when ACP capabilities.image is false', async t => {
  const { runner, bridge } = makeFixture(t, { supportsImage: false })
  let mcpReply = null
  bridge.behavior = async (o, id) => {
    mcpReply = await callMcp(o.mcpServers[0], 'read_image', { file_path: 'sample.png' })
    o.onEvent({ sessionUpdate: 'agent_message_chunk', content: text('text-only') })
    return { sessionId: id, text: 'text-only', stopReason: 'end_turn' }
  }
  const m = [msg('u1', 'check image')]
  const first = await runStream(runner, m)
  const callBlock = first.find(c => c.block?.type === 'tool-call').block
  await runStream(runner, [...m, { id: 'a1', role: 'assistant', content: [callBlock] }, imageToolResult(callBlock.id)])
  assert.equal(mcpReply.result.content.some(b => b.type === 'image'), false)
  const combined = mcpReply.result.content.map(b => b.text).join('\n')
  assert.match(combined, /does not support image input/i)
})

test('detached prompt continuation preserves image blocks and formats toolReceiptText without undefined', async t => {
  const { runner, bridge, prompts } = makeFixture(t, { supportsImage: true })
  const dropped = Promise.withResolvers()
  let callNum = 0
  bridge.behavior = async (o, id) => {
    callNum++
    if (callNum === 1) {
      const pending = callMcp(o.mcpServers[0], 'read_image', { file_path: 'sample.png' }).catch(() => null)
      await dropped.promise
      void pending
      throw new Error('CLI disconnected before receipt')
    }
    o.onEvent({ sessionUpdate: 'agent_message_chunk', content: text('resumed-ok') })
    return { sessionId: id, text: 'resumed-ok', stopReason: 'end_turn' }
  }
  const m = [msg('u1', 'inspect detached')]
  const first = await runStream(runner, m)
  const callBlock = first.find(c => c.block?.type === 'tool-call').block
  dropped.resolve()
  await new Promise(r => setImmediate(r))
  const second = await runStream(runner, [...m, { id: 'a1', role: 'assistant', content: [callBlock] }, imageToolResult(callBlock.id)])
  assert.equal(prompts.length, 2)
  const resumed = prompts[1].blocks
  const textBlock = resumed.find(b => b.type === 'text')
  const imgBlock = resumed.find(b => b.type === 'image')
  assert.ok(textBlock)
  assert.match(textBlock.text, /\[image attached\]/)
  assert.doesNotMatch(textBlock.text, /undefined/)
  assert.ok(imgBlock, 'expected image block preserved on detached continuation')
  assert.equal(imgBlock.mimeType, 'image/png')
  assert.equal(imgBlock.data, PNG_B64)
  assert.deepEqual(second.filter(c => c.type === 'text-delta').map(c => c.text), ['resumed-ok'])
})

test('stalled retry continuation preserves image blocks and formats toolReceiptText without undefined', async t => {
  const { runner, bridge, prompts } = makeFixture(t, { supportsImage: true })
  let callNum = 0
  bridge.behavior = async (o, id) => {
    callNum++
    if (callNum === 1) {
      await callMcp(o.mcpServers[0], 'read_image', { file_path: 'sample.png' })
      throw Object.assign(new Error('stalled'), { code: 'ACP_PROMPT_TIMEOUT', retainedSessionId: id })
    }
    o.onEvent({ sessionUpdate: 'agent_message_chunk', content: text('retried-ok') })
    return { sessionId: id, text: 'retried-ok', stopReason: 'end_turn' }
  }
  const m = [msg('u1', 'inspect retry')]
  const first = await runStream(runner, m)
  const callBlock = first.find(c => c.block?.type === 'tool-call').block
  const history = [...m, { id: 'a1', role: 'assistant', content: [callBlock] }, imageToolResult(callBlock.id)]
  await assert.rejects(() => runStream(runner, history), /stalled/)
  const third = await runStream(runner, history)
  assert.equal(prompts.length, 2)
  const retried = prompts[1].blocks
  const textBlock = retried.find(b => b.type === 'text')
  const imgBlock = retried.find(b => b.type === 'image')
  assert.ok(textBlock)
  assert.match(textBlock.text, /\[image attached\]/)
  assert.doesNotMatch(textBlock.text, /undefined/)
  assert.ok(imgBlock, 'expected image block preserved on retry continuation')
  assert.equal(imgBlock.mimeType, 'image/png')
  assert.equal(imgBlock.data, PNG_B64)
  assert.deepEqual(third.filter(c => c.type === 'text-delta').map(c => c.text), ['retried-ok'])
})
