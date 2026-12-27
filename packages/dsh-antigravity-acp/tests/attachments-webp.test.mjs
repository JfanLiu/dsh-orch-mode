import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractPromptBlocks } from '../src/acp/attachments.mjs'
import { createTurnRunner } from '../src/turn-runner.mjs'
import { setDiagStateDir } from '../src/log.mjs'

// Complete 1x1 images encoded with Pillow, not just file headers.
const webp = 'UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoBAAEAAUAmJZgCdAFAAAD+934v/ggv4gv4gsNXBskU12AA'
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mPQtSgEAAFsANezzqAIAAAAAElFTkSuQmCC'
const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdALYz/9k='
const gif = 'R0lGODdhAQABAIEAAC04cQAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw=='
const bmp = 'Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAADEDgAAxA4AAAAAAAAAAAAAcTgtAA=='
const image = (data, mimeType) => ({ type:'image', data, mimeType })
const expected = image(webp, 'image/webp')

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'acp-upload-'))
  t.after(() => rm(dir, { recursive:true, force:true }))
  const file = join(dir, 'private-screenshot.png')
  await writeFile(file, Buffer.from(webp, 'base64'))
  const attachment = { name:'private-screenshot.png', mimeType:'image/png' }
  const attachments = { imageHostPath: async ref => { assert.equal(ref, attachment); return file } }
  return { dir, attachments, block:{ type:'image', attachment } }
}

test('WebP bytes override PNG metadata in inline base64, data URLs and attachment-backed uploads', async t => {
  const { attachments, block } = await fixture(t)
  const inputs = [image(webp, 'image/png'), { type:'image', data:webp },
    { type:'image', url:`data:image/png;base64,${webp.slice(0, 8)}\r\n${webp.slice(8)}` },
    image(`data:image/jpeg;base64,${webp}`, 'image/png'), block, { type:'image', ref:block.attachment }]
  assert.deepEqual(await extractPromptBlocks(inputs, { attachments }), inputs.map(() => expected))
})

test('native and mislabeled PNG/JPEG/GIF/BMP preserve their original bytes; other formats retain fallback MIME', async () => {
  for (const [data, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [gif, 'image/gif'], [bmp, 'image/bmp']]) {
    const valid = image(data, mime)
    assert.deepEqual(await extractPromptBlocks([valid, image(data, 'image/webp')]), [valid, valid])
  }
  const svg = image(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'), 'image/svg+xml')
  const other = image(Buffer.from('RIFF0000WAVE').toString('base64'), 'image/custom')
  assert.deepEqual(await extractPromptBlocks([svg, other]), [svg, other])
})

test('decoded byte limits include exact boundary, unsupported routes skip paths, errors stay private', async t => {
  const { block, attachments } = await fixture(t)
  assert.deepEqual(await extractPromptBlocks([block, expected], { attachments, maxImageBytes:60 }), [expected, expected])
  const padded = image(gif, 'image/gif')
  assert.deepEqual(await extractPromptBlocks(padded, { maxBytes:43 }), [padded])
  for (const part of await extractPromptBlocks([block, expected], { attachments, maxImageBytes:59 })) {
    assert.equal(part.type, 'text'); assert.match(part.text, /exceeds/); assert.doesNotMatch(part.text, /private|acp-upload|UklG/)
  }
  let calls = 0
  const broken = { imageHostPath() { calls++; throw Object.assign(Error('private path'), { code:'private' }) } }
  const [skip] = await extractPromptBlocks(block, { attachments:broken, supportsImage:false })
  assert.equal(calls, 0); assert.match(skip.text, /does not support/)
  const [failed] = await extractPromptBlocks(block, { attachments:broken })
  assert.equal(calls, 1); assert.equal(failed.type, 'text'); assert.doesNotMatch(failed.text, /private/)
})

test('turn runner passes corrected WebP to both initial and prepared ACP prompt, not upload metadata', async t => {
  const { dir, block, attachments } = await fixture(t)
  setDiagStateDir(dir)
  const seen = []
  const bridge = { resetSession:async () => {}, async prompt(o) {
    seen.push(o.contentBlocks, await o.prepareContent('remote'))
    o.onEvent({ sessionUpdate:'agent_message_chunk', content:{ type:'text', text:'ok' } })
    return { stopReason:'end_turn', text:'ok', sessionId:'remote' }
  } }
  const runner = createTurnRunner({ bridge, attachments, normalModeTools:false, stateRoot:dir })
  try {
    await Array.fromAsync(runner.stream({ sessionId:'upload', model:'test', messages:[{ id:'u', role:'user', content:[{ type:'text', text:'image' }, block] }] }))
    assert.equal(seen.length, 2)
    for (const blocks of seen) assert.deepEqual(blocks.filter(b => b.type==='image'), [expected])
  } finally { await runner.dispose() }
})

test('turn runner converts attachment-backed tool-result images into standard MCP base64 image blocks', async t => {
  const { dir, block, attachments } = await fixture(t)
  setDiagStateDir(dir)
  let mcpToolResult = null
  const bridge = { resetSession:async () => {}, async prompt(o) {
    const server = o.mcpServers[0]
    const req = fetch(server.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...Object.fromEntries(server.headers.map(h => [h.name, h.value])) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_image', arguments: { file_path: 'a.png' } } }),
    }).then(r => r.json())
    mcpToolResult = await req
    o.onEvent({ sessionUpdate:'agent_message_chunk', content:{ type:'text', text:'seen' } })
    return { stopReason:'end_turn', text:'seen', sessionId:'remote' }
  } }
  const runner = createTurnRunner({ bridge, attachments, normalModeTools:true, stateRoot:dir })
  try {
    const tools = [{ name: 'read_image', description: 'read image', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } }]
    const first = await Array.fromAsync(runner.stream({
      sessionId: 'tool-img', model: 'test', tools,
      messages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'check image' }] }],
    }))
    const call = first.find(c => c.type === 'block-end' && c.block?.type === 'tool-call')?.block
    assert.ok(call)
    await Array.fromAsync(runner.stream({
      sessionId: 'tool-img', model: 'test', tools,
      messages: [
        { id: 'u1', role: 'user', content: [{ type: 'text', text: 'check image' }] },
        { id: 'a1', role: 'assistant', content: [call] },
        { id: 't1', role: 'tool', toolCallId: call.callId ?? call.id, content: [{ type: 'text', text: 'Read image a.png' }, block] },
      ],
    }))
    assert.deepEqual(mcpToolResult?.result?.content, [{ type: 'text', text: 'Read image a.png' }, expected])
  } finally { await runner.dispose() }
})
