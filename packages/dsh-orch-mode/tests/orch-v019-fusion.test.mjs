import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'

const dshLlmShim = `data:text/javascript;charset=utf-8,${encodeURIComponent(`
  export const createSystemMessage = text => ({ role: 'system', content: [{ type: 'text', text }] })
  export const createUserMessage = ({ content, source }) => ({ role: 'user', content, source: source ?? { kind: 'user' } })
  export const createAssistantMessage = ({ content, source, replayState }) => ({
    role: 'assistant', content, source, ...(replayState === undefined ? {} : { replayState }),
  })
  export const createToolResultMessage = ({ callId, isError = false, content }) => ({
    role: 'tool', toolCallId: callId, isError: Boolean(isError), content, source: { kind: 'tool', callId },
  })
  export class LlmError extends Error {
    static fromFailure(f) { return Object.assign(new LlmError(f?.message ?? 'llm error'), { code: f?.code }) }
  }
  export class BlockAssembler {
    partials = new Map(); order = []; usage = undefined; replayState = undefined
    push(chunk) {
      if (chunk.type === 'block-start') {
        if (!this.partials.has(chunk.index)) {
          this.order.push(chunk.index)
          this.partials.set(chunk.index, { type: chunk.blockType, text: '', args: '' })
        }
      } else if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
        const p = this.partials.get(chunk.index); if (p && !p.block) p.text += chunk.text
      } else if (chunk.type === 'tool-call-delta') {
        const p = this.partials.get(chunk.index)
        if (p && !p.block) { p.id = chunk.id ?? p.id; if (chunk.name) p.name = chunk.name; p.args += chunk.arguments ?? chunk.argumentsDelta ?? '' }
      } else if (chunk.type === 'block-end') {
        const p = this.partials.get(chunk.index); if (p && !p.block) p.block = chunk.block
      } else if (chunk.type === 'usage') { this.usage = chunk.usage }
      else if (chunk.type === 'finish') { this.replayState = chunk.replayState }
    }
    blocks() {
      return this.order.map(i => {
        const p = this.partials.get(i)
        if (p.block) return p.block
        if (p.type === 'tool-call') return { type: 'tool-call', id: p.id, name: p.name, arguments: p.args }
        return { type: p.type, text: p.text }
      })
    }
    message(source) {
      const { replayState, ...rest } = source ?? {}
      return createAssistantMessage({ content: this.blocks(), source: rest, replayState })
    }
  }
`)}`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') {
      try { return nextResolve(specifier, context) } catch { return { url: dshLlmShim, shortCircuit: true } }
    }
    return nextResolve(specifier, context)
  },
})

const { prepareAsyncToolContext } = await import('../src/orch-async-tools.js')
const { formatExecutionMeter, longContextCliffForModel } = await import('../src/orch-exec-evidence.js')
const { operatorBox } = await import('../src/orch-exec-tools.js')
const {
  FOLD_HEADER,
  classifyExecutorTier,
  executorSystemMessage,
  runOrchExecution,
} = await import('../src/orch-exec.js')
const { createOrchHost } = await import('../src/orch-host.js')
const { shadowStoreDir } = await import('../src/orch-snapshots.js')
const { openOrchStore } = await import('../src/orch-store.js')

const wrapExecStore = (s, route = { provider: 'openai-codex', model: 'gpt-5.4' }) => ({
  ...s,
  readExecution: () => s.readGeneric(route),
  saveExecution: state => s.saveGeneric(route, state),
})

async function* emitToolCallsTurn(calls, usage = { inputTokens: 15_000, cacheReadTokens: 135_000, outputTokens: 300, totalTokens: 150_300 }) {
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]
    const rawArgs = typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments)
    yield { type: 'block-start', index: i, blockType: 'tool-call', toolCall: { id: c.id, name: c.name } }
    yield { type: 'tool-call-delta', index: i, arguments: rawArgs }
    yield { type: 'block-end', index: i, block: { type: 'tool-call', id: c.id, name: c.name, arguments: rawArgs } }
  }
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

async function* emitTextTurn(text, usage = { inputTokens: 12_000, cacheReadTokens: 48_000, outputTokens: 120, totalTokens: 60_120 }) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

function makeHarness({
  toolDefs,
  executeTool,
  streamImpl,
  workdir = '/ws',
  modelInfo = { context: { contextWindow: 400_000 }, defaultMaxTokens: 16_384, inputModalities: ['text', 'image'] },
  attachmentsImpl = null,
  fsReadBytes = null,
}) {
  const toolMap = new Map(toolDefs.map(t => [t.name, t]))
  const registry = {
    schemas: () => toolDefs,
    executable: name => toolMap.get(name),
    resolve: async () => ({ view: () => new Map(toolMap), dispose() {} }),
    execute: executeTool,
  }
  const fs = {
    resolve: async (p, { cwd } = {}) => {
      if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) return p
      return cwd ? join(cwd, p) : p
    },
    contains: (root, target) => {
      const r = root.replace(/\\/g, '/').toLowerCase()
      const t = target.replace(/\\/g, '/').toLowerCase()
      return t === r || t.startsWith(`${r}/`)
    },
    processPath: p => p,
    ...(fsReadBytes ? { readBytes: fsReadBytes } : {}),
  }
  const sandboxPolicy = { resolve: () => ({ workspaceRoot: workdir, mode: 'workspace-write' }) }
  const workingDirectory = { get: () => workdir }
  const llm = {
    listProviders: () => [{ id: 'openai-codex', name: 'OpenAI Codex' }],
    listModels: async () => [{ id: 'gpt-5.4', name: 'GPT-5.4' }],
    resolveModelInfo: async () => modelInfo,
    prepareCall: async config => ({ config, stream: req => streamImpl(req) }),
  }
  const session = {
    id: 'sess-fusion-019',
    seq: 1,
    header: { agentPreset: 'orchestrator' },
    requestHeader: () => ({ config: { provider: 'openai-codex', model: 'gpt-5.4' } }),
    eventAt: () => undefined,
    events: () => [],
  }
  const agents = new Map()
  const sessions = new Map([[session.id, session]])
  const services = {
    tools: registry,
    fs,
    sandboxPolicy,
    workingDirectory,
    llm,
    agents,
    sessions,
    ...(attachmentsImpl ? { attachments: attachmentsImpl } : {}),
  }
  const ctx = { get: k => services[k], on: () => () => {} }
  const agent = {
    id: session.id,
    session,
    ctx,
    status: 'idle',
    inbox: { nextStep: [], nextTurn: [] },
    model: { current: () => ({ provider: 'openai-codex', model: 'gpt-5.4' }), select: () => {} },
  }
  agents.set(agent.id, agent)
  const toolContext = {
    agent,
    callId: 'call-fusion-1',
    toolSet: new Set(toolDefs.map(t => t.name)),
    signal: new AbortController().signal,
  }
  return { ctx, agent, session, toolContext, services }
}

test('v0.1.9 mcp_gateway hides bulky external MCP schemas upfront and supports list, describe, call, and async lease', async () => {
  const mcpDefs = Array.from({ length: 20 }, (_, i) => ({
    name: `mcp__feishu__tool_${i}`,
    description: `Feishu enterprise workspace tool #${i} with rich schema`,
    parameters: {
      type: 'object',
      properties: { doc_id: { type: 'string', description: 'Document token' }, page: { type: 'integer' } },
      required: ['doc_id'],
    },
  }))
  mcpDefs.push(
    {
      name: 'mcp__github__get_issue',
      description: 'Read a GitHub issue by number',
      parameters: { type: 'object', properties: { issue_number: { type: 'integer' } }, required: ['issue_number'] },
    },
    {
      name: 'mcp:linear:tool_0',
      description: 'Colliding short tool_0 on Linear server',
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
    },
  )
  const nativeDefs = [
    { name: 'read', description: 'read', parameters: { type: 'object', properties: {} } },
    ...mcpDefs,
  ]

  const invoked = []
  const { agent, toolContext } = makeHarness({
    toolDefs: nativeDefs,
    executeTool: async ({ calls }) => {
      const c = calls[0]
      invoked.push({ name: c.name, args: JSON.parse(c.arguments) })
      return {
        results: [{
          callId: c.id,
          result: { isError: false, content: [{ type: 'text', text: `mcp-ok:${c.name}` }] },
        }],
      }
    },
    streamImpl: async function* () {},
  })

  const box = operatorBox({
    agent,
    toolContext,
    allowedTools: null,
    access: 'workspace',
    mode: 'autonomous',
    signal: new AbortController().signal,
  })

  const offered = box.schemas().map(s => s.name)
  // Zero external mcp__* schemas sent upfront; single mcp_gateway exposed instead!
  assert.equal(offered.some(n => n.startsWith('mcp__') || n.startsWith('mcp:')), false)
  assert.equal(offered.includes('mcp_gateway'), true)
  const gwSchema = box.schemas().find(s => s.name === 'mcp_gateway')
  assert.ok(gwSchema.description.includes('feishu (20)'))
  assert.ok(gwSchema.description.includes('github (1)'))

  // 1. list filtered by server & query
  const listRes = await box.execute({
    id: 'g1',
    name: 'mcp_gateway',
    arguments: JSON.stringify({ action: 'list', server: 'feishu', query: 'tool_19' }),
  })
  assert.equal(listRes.isError, false)
  assert.ok(listRes.content[0].text.includes('feishu/tool_19 (mcp__feishu__tool_19)'))

  // 2. Ambiguous short name across feishu & linear is caught with helpful disambiguation
  const ambigRes = await box.execute({
    id: 'g2',
    name: 'mcp_gateway',
    arguments: JSON.stringify({ action: 'describe', tool: 'tool_0' }),
  })
  assert.equal(ambigRes.isError, true)
  assert.match(ambigRes.content[0].text, /Ambiguous MCP tool "tool_0"/)

  // 3. describe via "server/tool" returns full JSON parameter schema
  const descRes = await box.execute({
    id: 'g3',
    name: 'mcp_gateway',
    arguments: JSON.stringify({ action: 'describe', tool: 'feishu/tool_3' }),
  })
  assert.equal(descRes.isError, false)
  const described = JSON.parse(descRes.content[0].text)
  assert.equal(described.fullName, 'mcp__feishu__tool_3')
  assert.ok(described.parameters.properties.doc_id)

  // 4. call invokes underlying native MCP tool
  const callRes = await box.execute({
    id: 'g4',
    name: 'mcp_gateway',
    arguments: JSON.stringify({ action: 'call', server: 'github', tool: 'get_issue', args: { issue_number: 42 } }),
  })
  assert.equal(callRes.isError, false)
  assert.equal(callRes.content[0].text, 'mcp-ok:mcp__github__get_issue')
  assert.deepEqual(invoked[0], { name: 'mcp__github__get_issue', args: { issue_number: 42 } })

  // 5. Explicit planner allowlist tools: ['mcp__github__get_issue'] keeps direct schema
  const directBox = operatorBox({
    agent,
    toolContext,
    allowedTools: ['mcp__github__get_issue'],
    access: 'workspace',
    mode: 'step',
    signal: new AbortController().signal,
  })
  assert.deepEqual(directBox.schemas().map(s => s.name), ['mcp__github__get_issue'])

  // 6. Detached async lease retains external MCP definitions behind mcp_gateway
  const lease = await prepareAsyncToolContext({
    agent,
    toolContext,
    allowedTools: null,
    access: 'workspace',
    mode: 'autonomous',
    signal: new AbortController().signal,
  })
  try {
    assert.equal(lease.toolContext.toolSet.view(agent).has('mcp__github__get_issue'), true)
  } finally {
    lease.dispose()
  }
})

test('v0.1.9 multimodal read_image preserves image blocks across [meter], rescues cross-route text-planner vision, and recovers IMAGE_OFFLOAD_REQUIRED', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-v019-vision-'))
  const store = wrapExecStore(openOrchStore(dir, 'sess-fusion-019'))
  try {
    const toolDefs = [{ name: 'read_image', description: 'read_image', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } }]
    const fakeAttachment = {
      attachmentId: 'sha256:' + 'a'.repeat(64),
      mediaType: 'image/png',
      bytes: 1234,
      width: 800,
      height: 600,
      name: 'ui.png',
    }

    let step = 0
    const seenRequests = []
    const { ctx, agent, toolContext } = makeHarness({
      toolDefs,
      // Simulate text-only planner causing native read_image to fail with IMAGE_UNSUPPORTED_MODEL,
      // while executor route declares inputModalities: ['text', 'image'] -> triggers cross-route rescue!
      executeTool: async ({ calls }) => ({
        results: [{
          callId: calls[0].id,
          result: {
            isError: true,
            error: { code: 'IMAGE_UNSUPPORTED_MODEL' },
            content: [{ type: 'text', text: 'model "deepseek-reasoner" does not declare image input' }],
          },
        }],
      }),
      fsReadBytes: async () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      attachmentsImpl: {
        imageLimits: { maxImageBytes: 10_000_000, maxMessageImageBytes: 10_000_000 },
        saveImage: async () => fakeAttachment,
      },
      streamImpl: async function* (req) {
        seenRequests.push(structuredClone(req.messages))
        step += 1
        if (step === 1) {
          yield* emitToolCallsTurn([{ id: 'img-1', name: 'read_image', arguments: { file_path: 'ui.png' } }])
        } else if (step === 2) {
          // Verify image block survived alongside trailing [meter] on turn 2, then simulate IMAGE_OFFLOAD_REQUIRED!
          yield { type: 'finish', reason: { kind: 'error', failure: { code: 'IMAGE_OFFLOAD_REQUIRED', message: 'too many images' } } }
        } else {
          yield* emitTextTurn('Inspected UI screenshot and recovered after image offload.')
        }
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-5.4',
      mode: 'autonomous', access: 'workspace',
      instruction: 'Inspect ui.png and verify layout.',
    })
    assert.equal(res.status, 'completed')
    assert.equal(seenRequests.length, 3)

    // Step 2 request had BOTH the text+[meter] block AND the rescued image attachment block!
    const step2ToolMsg = seenRequests[1].find(m => m.role === 'tool' && m.toolCallId === 'img-1')
    assert.equal(step2ToolMsg.content.some(b => b.type === 'image' && b.attachment.attachmentId === fakeAttachment.attachmentId), true)
    assert.match(step2ToolMsg.content[0].text, /\[meter\]/)

    // Step 3 request (after IMAGE_OFFLOAD_REQUIRED) automatically offloaded the image block to a placeholder!
    const step3ToolMsg = seenRequests[2].find(m => m.role === 'tool' && m.toolCallId === 'img-1')
    assert.equal(step3ToolMsg.content.some(b => b.type === 'image'), false)
    assert.equal(step3ToolMsg.content.some(b => b.type === 'text' && b.text.includes('offloaded')), true)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.9 shadow-Git snapshots borrow alternates zero-copy, emit verified changedFiles on orch_work, guard conflicts, and revert cleanly via mode="undo"', async () => {
  const wsDir = mkdtempSync(join(tmpdir(), 'orch-v019-ws-'))
  const stateDir = mkdtempSync(join(tmpdir(), 'orch-v019-state-'))
  let host = null
  try {
    // Initialize real Git repo in wsDir with one committed file + one pre-existing dirty file
    execFileSync('git', ['init', '-q'], { cwd: wsDir })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: wsDir })
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: wsDir })
    writeFileSync(join(wsDir, 'tracked.js'), 'export const v = 1\n', 'utf8')
    writeFileSync(join(wsDir, 'dirty-untouched.txt'), 'initial\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: wsDir })
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: wsDir })
    // Pre-existing uncommitted user modification BEFORE delegation starts!
    writeFileSync(join(wsDir, 'dirty-untouched.txt'), 'user uncommitted before orch_work\n', 'utf8')
    const headBefore = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wsDir, encoding: 'utf8' }).trim()
    const indexStatBefore = execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: wsDir, encoding: 'utf8' })

    const toolDefs = [{ name: 'write', description: 'write', parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } } } }]
    let delegCount = 0
    let turnInDeleg = 0
    const receivedInstructions = []

    const { ctx, toolContext } = makeHarness({
      toolDefs,
      workdir: wsDir,
      executeTool: async ({ calls }) => {
        const a = JSON.parse(calls[0].arguments)
        mkdirSync(join(wsDir, 'sub'), { recursive: true })
        writeFileSync(a.file_path, a.content, 'utf8')
        return {
          results: [{ callId: calls[0].id, result: { isError: false, content: [{ type: 'text', text: 'written' }] } }],
        }
      },
      streamImpl: async function* (req) {
        const lastUser = [...req.messages].reverse().find(m => m.role === 'user')
        if (lastUser) receivedInstructions.push(lastUser.content.map(b => b.text ?? '').join('\n'))
        turnInDeleg += 1
        if (delegCount === 1 && turnInDeleg === 1) {
          // Modify tracked.js and create sub/added.js
          yield* emitToolCallsTurn([
            { id: 'w1', name: 'write', arguments: { file_path: 'tracked.js', content: 'export const v = 2\nexport const extra = true\n' } },
            { id: 'w2', name: 'write', arguments: { file_path: 'sub/added.js', content: 'export const added = 1\n' } },
          ])
        } else {
          yield* emitTextTurn('Applied edits.')
        }
      },
    })

    host = createOrchHost({ ctx, root: stateDir })
    delegCount = 1
    turnInDeleg = 0
    const runRes = await host.run({
      args: { mode: 'autonomous', access: 'workspace', instruction: 'Update tracked.js and add sub/added.js.' },
      toolContext,
      context: ctx,
      runExecutor: runOrchExecution,
    })

    assert.equal(runRes.status, 'completed', `unexpected runRes: ${JSON.stringify(runRes)}`)
    assert.equal(runRes.checkpoint, 'cp:1', `missing checkpoint in runRes: ${JSON.stringify(runRes)}`)
    assert.ok(Array.isArray(runRes.changedFiles))
    const byPath = new Map(runRes.changedFiles.map(f => [f.path, f]))
    assert.equal(byPath.get('tracked.js')?.status, 'M')
    assert.equal(byPath.get('sub/added.js')?.status, 'A')
    assert.equal(byPath.has('dirty-untouched.txt'), false, 'pre-existing untouched dirty file must not appear in delegation diff')

    // Project's own .git HEAD and staged index were NEVER touched, and shadow repo borrowed alternates!
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wsDir, encoding: 'utf8' }).trim(), headBefore)
    assert.equal(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: wsDir, encoding: 'utf8' }), indexStatBefore)
    const shadowDir = shadowStoreDir(stateDir, wsDir)
    assert.equal(existsSync(join(shadowDir, 'objects', 'info', 'alternates')), true)

    // Simulate user manually editing tracked.js AFTER cp:1 -> undo without force MUST detect conflict and refuse!
    writeFileSync(join(wsDir, 'tracked.js'), 'export const v = 999 // manual user edit\n', 'utf8')
    const conflictUndo = await host.run({
      args: { mode: 'undo', instruction: 'Try reverting cp:1' },
      toolContext,
      context: ctx,
      runExecutor: runOrchExecution,
    })
    assert.equal(conflictUndo.status, 'conflict')
    assert.deepEqual(conflictUndo.conflictingFiles, ['tracked.js'])
    assert.match(readFileSync(join(wsDir, 'tracked.js'), 'utf8'), /999/)

    // Undo with undo_force: true (or clean state) reverts tracked.js to v = 1, removes sub/added.js & empty sub/, and keeps dirty-untouched.txt!
    const forcedUndo = await host.run({
      args: { mode: 'undo', checkpoint: 'cp:1', undo_force: true, instruction: 'Force revert cp:1' },
      toolContext,
      context: ctx,
      runExecutor: runOrchExecution,
    })
    assert.equal(forcedUndo.status, 'reverted')
    assert.equal(readFileSync(join(wsDir, 'tracked.js'), 'utf8'), 'export const v = 1\n')
    assert.equal(existsSync(join(wsDir, 'sub', 'added.js')), false)
    assert.equal(existsSync(join(wsDir, 'sub')), false, 'empty newly created directory should be pruned')
    assert.equal(readFileSync(join(wsDir, 'dirty-untouched.txt'), 'utf8'), 'user uncommitted before orch_work\n')

    // Next delegation automatically receives the [workspace note] informing the executor that cp:1 was reverted!
    delegCount = 2
    turnInDeleg = 0
    receivedInstructions.length = 0
    const afterUndoRes = await host.run({
      args: { mode: 'consult', instruction: 'Check current state.' },
      toolContext,
      context: ctx,
      runExecutor: runOrchExecution,
    })
    assert.equal(afterUndoRes.status, 'completed', `afterUndoRes: ${JSON.stringify(afterUndoRes)}`)
    assert.ok(receivedInstructions.some(t => t.includes('[workspace note]') && t.includes('cp:1')), `receivedInstructions: ${JSON.stringify(receivedInstructions)}`)
  } finally {
    host?.dispose?.()
    try { rmSync(wsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch {}
    try { rmSync(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch {}
  }
})

test('v0.1.9 fold_context skips tiny prefixes (cache guard) and atomically folds noisy turns while preserving active brief', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-v019-fold-'))
  const store = wrapExecStore(openOrchStore(dir, 'sess-fusion-019'))
  try {
    const toolDefs = [{ name: 'read', description: 'read', parameters: { type: 'object', properties: {} } }]
    const seenRequests = []
    let step = 0
    const { ctx, agent, toolContext } = makeHarness({
      toolDefs,
      executeTool: async ({ calls }) => {
        const fp = basename(JSON.parse(calls[0].arguments).file_path)
        return {
          results: [{
            callId: calls[0].id,
            result: { isError: false, content: [{ type: 'text', text: `LOG_${fp}_` + 'x '.repeat(6_000) }] },
          }],
        }
      },
      streamImpl: async function* (req) {
        seenRequests.push(structuredClone(req.messages))
        step += 1
        if (step === 1) yield* emitToolCallsTurn([{ id: 'f1', name: 'read', arguments: { file_path: 'trace1.log' } }])
        else if (step === 2) yield* emitToolCallsTurn([{ id: 'f2', name: 'read', arguments: { file_path: 'trace2.log' } }])
        else if (step === 3) yield* emitToolCallsTurn([{ id: 'f3', name: 'read', arguments: { file_path: 'trace3.log' } }])
        else if (step === 4) {
          yield* emitToolCallsTurn([{
            id: 'fold-1',
            name: 'fold_context',
            arguments: { summary: 'Turns 1-2 confirmed trace1/trace2 unrelated; root cause isolated in trace3.log (x:3).', keep_recent_turns: 1 },
          }])
        } else {
          yield* emitTextTurn('Completed fix with folded clean context.')
        }
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-5.4',
      mode: 'autonomous', access: 'workspace',
      instruction: 'UNIQUE_ORIGINAL_BRIEF_TOKEN: isolate root cause in logs.',
    })
    assert.equal(res.status, 'completed')

    // Inspect step 5 request (after fold_context ran on step 4):
    const postFoldMsgs = seenRequests[4]
    const allTexts = postFoldMsgs.map(m => m.content.map(b => b.text ?? '').join('\n')).join('\n')
    assert.ok(allTexts.includes('UNIQUE_ORIGINAL_BRIEF_TOKEN'), 'active delegation brief must never be lost during fold_context')
    assert.ok(allTexts.includes(FOLD_HEADER), 'folded carrier header must be present')
    assert.equal(allTexts.includes('LOG_trace1.log_'), false, 'turn 1 noisy output must be folded away')
    assert.equal(allTexts.includes('LOG_trace2.log_'), false, 'turn 2 noisy output must be folded away')
    assert.equal(allTexts.includes('LOG_trace3.log_'), true, 'kept recent turn (turn 3) must stay intact verbatim')
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.9 Bitter-Lesson dual-tier prompts, 2x long-context cliff [meter], and foreground shell timing footers', async () => {
  // 1. Tier classification & ~150-word minimal frontier prompt vs structured standard prompt
  for (const [prov, mod] of [
    ['openai-codex', 'gpt-5.4'],
    ['openai', 'gpt-6.2-astra'],
    ['anthropic', 'claude-opus-4-6'],
    ['antigravity', 'gemini-4-carbon'],
    ['deepseek', 'deepseek-reasoner'],
  ]) {
    assert.equal(classifyExecutorTier(prov, mod), 'frontier', `expected frontier for ${prov}/${mod}`)
  }
  for (const [prov, mod] of [
    ['openai', 'gpt-6.2-sol'],
    ['openai', 'gpt-5.4-mini'],
    ['anthropic', 'claude-sonnet-4-5'],
    ['google', 'gemini-2.5-flash'],
    ['deepseek', 'deepseek-flash'],
  ]) {
    assert.equal(classifyExecutorTier(prov, mod), 'standard', `expected standard for ${prov}/${mod}`)
  }
  const frontierWords = executorSystemMessage('openai-codex', 'gpt-5.4').content[0].text.split(/\s+/).length
  const standardWords = executorSystemMessage('deepseek', 'deepseek-flash').content[0].text.split(/\s+/).length
  assert.ok(frontierWords < 190, `frontier prompt should stay concise (~150 words), got ${frontierWords}`)
  assert.ok(standardWords > frontierWords + 60, 'standard prompt retains fuller step-by-step guardrails')

  // 2. Enhanced [meter] with window %, cache %, and 272k / 200k 2x pricing cliff alerts
  assert.equal(longContextCliffForModel('openai-codex', 'gpt-5.4', 400_000), 272_000)
  assert.equal(longContextCliffForModel('anthropic', 'claude-opus-4-6', 1_000_000), 200_000)
  assert.equal(
    formatExecutionMeter({
      iteration: 4, maxIterations: 60, toolCalls: 10, maxToolCalls: 80,
      contextTokens: 250_000, contextWindow: 400_000,
      cacheReadTokens: 225_000, uncachedInputTokens: 25_000,
      pricingCliffTokens: 272_000, elapsedMs: 35_000, timeoutMs: 900_000,
    }),
    '[meter] iter=4/60 calls=10/80 ctx=250k/400k(63%) cache=90% cliff=NEAR_2X(272k) elapsed=35s/900s',
  )
  assert.match(
    formatExecutionMeter({
      iteration: 5, maxIterations: 60, toolCalls: 12, maxToolCalls: 80,
      contextTokens: 280_000, contextWindow: 400_000, pricingCliffTokens: 272_000,
    }),
    /cliff=OVER_2X\(>272k\)/,
  )

  // 3. Foreground shell exit & duration footer ([exit 0, X.Xs] and [duration: X.Xs])
  const pwshDef = { name: 'pwsh', description: 'pwsh', parameters: { type: 'object', properties: { command: { type: 'string' } } } }
  const { agent, toolContext } = makeHarness({
    toolDefs: [pwshDef],
    executeTool: async ({ calls }) => {
      const a = JSON.parse(calls[0].arguments)
      const fail = a.command.includes('fail')
      return {
        results: [{
          callId: calls[0].id,
          result: {
            isError: fail,
            value: { kind: 'foreground', exitCode: fail ? 2 : 0 },
            content: [{ type: 'text', text: fail ? 'bad flag\n[exit code: 2]' : 'build ok' }],
          },
        }],
      }
    },
    streamImpl: async function* () {},
  })
  const box = operatorBox({ agent, toolContext, allowedTools: null, access: 'workspace', mode: 'autonomous', signal: new AbortController().signal })
  const okOut = await box.execute({ id: 's1', name: 'pwsh', arguments: JSON.stringify({ command: 'npm run build' }) })
  assert.match(okOut.content[0].text, /build ok\n\[exit 0, \d+\.\ds\]$/)
  const failOut = await box.execute({ id: 's2', name: 'pwsh', arguments: JSON.stringify({ command: 'npm fail' }) })
  assert.match(failOut.content[0].text, /\[exit code: 2\]\n\[duration: \d+\.\ds\]$/)
})
