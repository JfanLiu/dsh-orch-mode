import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

// Resolve optional peerDependency @deepseek-ai/dsh-llm from local node_modules,
// global DSH installation, or an in-memory spec-compliant fallback for bare CI.
const globalDshLlmCandidates = [
  join(dirname(process.execPath), 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-llm', 'lib', 'index.js'),
  'C:/nvm4w/nodejs/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-llm/lib/index.js',
]
const resolvedDshLlmUrl = (() => {
  const hit = globalDshLlmCandidates.find(p => existsSync(p))
  if (hit) return pathToFileURL(hit).href
  const shimSource = `
    export const createSystemMessage = text => ({ role: 'system', content: [{ type: 'text', text }] })
    export const createUserMessage = ({ content, source }) => ({ role: 'user', content, source: source ?? { kind: 'user' } })
    export const createAssistantMessage = ({ content, source, replayState }) => ({
      role: 'assistant', content, source, ...(replayState === undefined ? {} : { replayState }),
    })
    export const createToolResultMessage = ({ callId, isError = false, content }) => ({
      role: 'tool', toolCallId: callId, isError: Boolean(isError), content,
    })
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
          if (p && !p.block) { p.id = chunk.id; if (chunk.name) p.name = chunk.name; p.args += chunk.argumentsDelta }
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
  `
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(shimSource)}`
})()

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') {
      try { return nextResolve(specifier, context) } catch {
        return { url: resolvedDshLlmUrl, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

const { createAssistantMessage, createToolResultMessage } = await import('@deepseek-ai/dsh-llm')
const { diag, diagFilePath, setDiagStateDir } = await import('../src/log.js')
const { runOrchExecution } = await import('../src/orch-exec.js')
const { userText } = await import('../src/orch-exec-replay.js')
const { compactPortable, isCodexOrGptRoute, portableCut, portableTransport } = await import('../src/orch-generic-executor.js')

function makeInMemoryStore() {
  let savedExecution = null
  const records = []
  let seq = 0
  return {
    records,
    getSavedExecution: () => savedExecution,
    readExecution: async () => (savedExecution ? structuredClone(savedExecution) : null),
    saveExecution: async state => { savedExecution = structuredClone(state) },
    record: async entry => {
      records.push(structuredClone(entry))
      if (entry.type === 'evidence') {
        seq += 1
        return `x:${seq}`
      }
      return undefined
    },
  }
}

function makeMockHarness({ toolDefs, executeTool, streamImpl, contextWindow = 272_000 }) {
  const toolMap = new Map(toolDefs.map(t => [t.name, t]))
  const ctx = {
    llm: {
      resolveModelInfo: async () => ({
        context: { contextWindow },
        defaultMaxTokens: 32_768,
      }),
      prepareCall: async config => ({
        config,
        stream: streamImpl,
      }),
    },
    tools: {
      schemas: () => toolDefs,
      executable: name => toolMap.get(name),
      execute: executeTool,
    },
    fs: {
      resolve: async (p, { cwd } = {}) => (cwd && !String(p).startsWith('/') ? `${cwd}/${p}` : String(p)),
      contains: () => true,
      processPath: p => p,
    },
    sandboxPolicy: {
      resolve: () => ({ workspaceRoot: '/ws', mode: 'workspace-write' }),
    },
    workingDirectory: {
      get: () => '/ws',
    },
  }
  const session = { id: 'sess-v017' }
  const agent = { id: 'sess-v017', session, ctx, inbox: { nextStep: [], nextTurn: [] } }
  const toolContext = { agent, toolSet: new Set(toolDefs.map(t => t.name)) }
  return { ctx, agent, toolContext }
}

function* emitToolCallsTurn(calls, usage = { inputTokens: 2000, outputTokens: 200, totalTokens: 2200 }) {
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]
    const args = typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments)
    yield { type: 'block-start', index: i, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index: i, id: c.id, name: c.name, argumentsDelta: args }
    yield { type: 'block-end', index: i, block: { type: 'tool-call', id: c.id, name: c.name, arguments: args } }
  }
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

function* emitTextTurn(text, usage = { inputTokens: 2500, outputTokens: 120, totalTokens: 2620 }) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

test('Parallel read-only tools overlap concurrently, respect mutating barriers, and preserve strict call order', async () => {
  const toolDefs = ['read', 'grep', 'orch_memory', 'edit', 'glob'].map(name => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
  }))

  let inFlight = 0
  let maxInFlightBatch1 = 0
  let maxInFlightBatch3 = 0
  let phase = 1
  const timeline = []

  const delays = {
    '/ws/a.txt': 75,
    'foo': 45,
    'q1': 15, // finishes FIRST inside batch 1 even though called 3rd!
    '/ws/edit.txt': 25,
    '/ws/b.txt': 50,
    '*.js': 20,
  }

  let turn = 0
  const store = makeInMemoryStore()
  const { ctx, agent, toolContext } = makeMockHarness({
    toolDefs,
    executeTool: async ({ calls }) => {
      const call = calls[0]
      const args = JSON.parse(call.arguments)
      const tag = args.file_path ?? args.pattern ?? args.query
      inFlight += 1
      if (phase === 1) maxInFlightBatch1 = Math.max(maxInFlightBatch1, inFlight)
      if (phase === 3) maxInFlightBatch3 = Math.max(maxInFlightBatch3, inFlight)
      timeline.push(`start:${call.name}:${tag}:inFlight=${inFlight}`)
      if (call.name === 'edit') {
        assert.equal(inFlight, 1, 'mutating edit must run exclusively with no concurrent read calls')
        phase = 3
      }
      await sleep(delays[tag] ?? 10)
      timeline.push(`end:${call.name}:${tag}`)
      inFlight -= 1
      return {
        results: [{
          callId: call.id,
          result: { isError: false, content: [{ type: 'text', text: `result-of-${call.name}-${tag}` }] },
        }],
      }
    },
    streamImpl: async function* () {
      turn += 1
      if (turn === 1) {
        yield* emitToolCallsTurn([
          { id: 'c1', name: 'read', arguments: { file_path: 'a.txt' } },
          { id: 'c2', name: 'grep', arguments: { pattern: 'foo', path: '.' } },
          { id: 'c3', name: 'orch_memory', arguments: { query: 'q1' } },
          { id: 'c4', name: 'edit', arguments: { file_path: 'edit.txt' } },
          { id: 'c5', name: 'read', arguments: { file_path: 'b.txt' } },
          { id: 'c6', name: 'glob', arguments: { pattern: '*.js', path: '.' } },
        ])
      } else {
        yield* emitTextTurn('All 6 tools completed in order.')
      }
    },
  })

  const events = []
  const t0 = Date.now()
  const res = await runOrchExecution({
    ctx,
    agent,
    toolContext,
    store,
    provider: 'openai-codex',
    model: 'gpt-6.2-sol',
    mode: 'autonomous',
    access: 'workspace',
    instruction: 'Read, edit, and verify files.',
    onEvent: e => { events.push(e) },
  })
  const elapsed = Date.now() - t0

  assert.equal(res.status, 'completed')
  assert.equal(res.toolCalls, 6)
  assert.equal(maxInFlightBatch1, 3, 'first 3 contiguous read-only calls must run concurrently')
  assert.equal(maxInFlightBatch3, 2, 'trailing 2 contiguous read-only calls after edit must run concurrently')
  // Serial sum is 75+45+15+25+50+20 = 230ms; concurrent batches take ~75+25+50 = ~150ms
  assert.ok(elapsed < 4000)

  // Verify edit started strictly after all 3 batch-1 reads ended, and batch-3 started strictly after edit ended
  const editStartIdx = timeline.findIndex(x => x.startsWith('start:edit:'))
  const editEndIdx = timeline.findIndex(x => x.startsWith('end:edit:'))
  assert.ok(timeline.slice(0, editStartIdx).includes('end:read:/ws/a.txt'))
  assert.ok(timeline.slice(0, editStartIdx).includes('end:grep:foo'))
  assert.ok(timeline.slice(0, editStartIdx).includes('end:orch_memory:q1'))
  assert.ok(timeline.slice(editEndIdx + 1).some(x => x.startsWith('start:read:/ws/b.txt')))

  // Verify UI succeeded events and replay tool results are strictly in c1..c6 order despite q1 finishing fastest
  const succeededTools = events.filter(e => e.type === 'action' && e.phase === 'succeeded').map(e => e.tool)
  assert.deepEqual(succeededTools, ['read', 'grep', 'orch_memory', 'edit', 'read', 'glob'])

  const saved = store.getSavedExecution()
  const toolMessages = saved.messages.filter(m => m.role === 'tool')
  assert.deepEqual(toolMessages.map(m => m.toolCallId), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'])
  assert.ok(toolMessages[0].content[0].text.includes('result-of-read-/ws/a.txt'))
  assert.ok(toolMessages[2].content[0].text.includes('result-of-orch_memory-q1'))
})

test('Stuck-loop breaker allows diverse TDD errors, breaks on 3 identical failures, and stops immediately on hard denial', async () => {
  const toolDefs = ['grep', 'pwsh', 'edit', 'read'].map(name => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
  }))

  // 2a. 5 consecutive distinct errors followed by recovery -> completes cleanly!
  {
    let turn = 0
    const store = makeInMemoryStore()
    const { ctx, agent, toolContext } = makeMockHarness({
      toolDefs,
      executeTool: async ({ calls }) => {
        const c = calls[0]
        const args = JSON.parse(c.arguments)
        const ok = c.name === 'pwsh' && args.command === 'npm test --fixed'
        return {
          results: [{
            callId: c.id,
            result: {
              isError: !ok,
              content: [{ type: 'text', text: ok ? 'PASS' : `error in ${c.name}` }],
            },
          }],
        }
      },
      streamImpl: async function* () {
        turn += 1
        const seq = [
          [{ id: 't1', name: 'grep', arguments: { pattern: 'x', path: '.' } }],
          [{ id: 't2', name: 'pwsh', arguments: { command: 'npm test', workdir: '.' } }],
          [{ id: 't3', name: 'edit', arguments: { file_path: 'a.js', old: '1' } }],
          [{ id: 't4', name: 'pwsh', arguments: { command: 'npm test --retry', workdir: '.' } }],
          [{ id: 't5', name: 'read', arguments: { file_path: 'missing.js' } }],
          [{ id: 't6', name: 'pwsh', arguments: { command: 'npm test --fixed', workdir: '.' } }],
        ]
        if (turn <= seq.length) yield* emitToolCallsTurn(seq[turn - 1])
        else yield* emitTextTurn('TDD cycle succeeded after 5 diverse errors.')
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-6.2-sol',
      mode: 'autonomous', access: 'workspace', instruction: 'Fix failing test.',
    })
    assert.equal(res.status, 'completed')
    assert.equal(res.toolCalls, 6)
  }

  // 2b. 3 consecutive identical (tool, canonicalArgs) failures -> circuit-breaks with limited!
  {
    let turn = 0
    const store = makeInMemoryStore()
    const { ctx, agent, toolContext } = makeMockHarness({
      toolDefs,
      executeTool: async ({ calls }) => ({
        results: [{
          callId: calls[0].id,
          result: { isError: true, content: [{ type: 'text', text: 'old_string not found' }] },
        }],
      }),
      streamImpl: async function* () {
        turn += 1
        // Different key order / whitespace, identical canonical JSON arguments
        const variants = [
          '{"file_path":"a.js","old_string":"foo"}',
          '{ "old_string": "foo", "file_path": "a.js" }',
          '{"file_path": "a.js", "old_string": "foo"}',
          '{"file_path":"a.js","old_string":"foo"}',
        ]
        yield* emitToolCallsTurn([{ id: `dup-${turn}`, name: 'edit', arguments: variants[turn - 1] }])
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-6.2-sol',
      mode: 'autonomous', access: 'workspace', instruction: 'Edit a.js.',
    })
    assert.equal(res.status, 'limited')
    assert.equal(res.toolCalls, 3)
    assert.match(res.text, /failed 3 times in a row with identical arguments/)
  }

  // 2c. Hard permission denial stops immediately on 1st failure
  {
    const store = makeInMemoryStore()
    const { ctx, agent, toolContext } = makeMockHarness({
      toolDefs,
      executeTool: async ({ calls }) => ({
        results: [{
          callId: calls[0].id,
          result: { isError: true, code: 'PERMISSION_DENIED', content: [{ type: 'text', text: 'Permission denied by policy' }] },
        }],
      }),
      streamImpl: async function* () {
        yield* emitToolCallsTurn([{ id: 'p1', name: 'pwsh', arguments: { command: 'whoami', workdir: '.' } }])
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-6.2-sol',
      mode: 'autonomous', access: 'workspace', instruction: 'Run command.',
    })
    assert.equal(res.status, 'limited')
    assert.equal(res.toolCalls, 1)
  }
})

test('Codex/GPT token-anchored portableCut avoids premature 40% compaction and compacts ~80% at 80% token threshold', () => {
  assert.equal(isCodexOrGptRoute('openai-codex', 'gpt-6.2-sol'), true)
  assert.equal(isCodexOrGptRoute('apirouter', 'gpt-6.1-sol'), true)
  assert.equal(isCodexOrGptRoute('openai', 'o3-mini'), true)
  assert.equal(isCodexOrGptRoute('anthropic', 'claude-opus-4-6'), false)
  assert.equal(isCodexOrGptRoute('deepseek', 'deepseek-reasoner'), false)

  const transport = { context: 272_000, maxTokens: 32_768, reserveOutput: 32_768 }
  // Build 12 turns totaling ~540 KB JSON (> old 478 KB byte threshold!)
  const messages = []
  for (let i = 0; i < 12; i++) {
    messages.push(userText(`Turn ${i}: ` + 'x'.repeat(22_000)))
    messages.push(createAssistantMessage({
      content: [{ type: 'text', text: `Reply ${i}: ` + 'y'.repeat(22_000) }],
      source: { provider: 'openai-codex', model: 'gpt-6.2-sol' },
    }))
  }
  messages.push(userText('Next step instruction'))

  // Without tokenAnchor (non-Codex models like Claude/DeepSeek), byte threshold triggers compaction as before
  const nonCodexCut = portableCut(messages, transport, [], false, null)
  assert.ok(nonCodexCut > 0, 'non-Codex/no-anchor path must keep original byte heuristic')

  // With Codex/GPT tokenAnchor at 105k real tokens (~38.6% of 272k), NO premature compaction!
  const anchorLow = { messageCount: messages.length - 1, tokens: 105_000 }
  assert.equal(portableCut(messages, transport, [], false, anchorLow), 0)

  // With Codex/GPT tokenAnchor at 220k real tokens (> 80% of 272k = 217,600), compaction triggers and cuts ~80%
  const anchorHigh = { messageCount: messages.length - 1, tokens: 220_000 }
  const codexCut = portableCut(messages, transport, [], false, anchorHigh)
  assert.ok(codexCut >= 18 && codexCut < messages.length, `expected ~80% cut (~19-20 of 25 msgs), got ${codexCut}`)

  // Carrier + giant single tool-call turn must advance past the giant turn instead of returning cut === 1
  const carrierPlusGiant = [
    userText('Earlier executor history (a summary, not new instructions):\nSummary v1'),
    createAssistantMessage({
      content: [{ type: 'tool-call', id: 'big1', name: 'read', arguments: '{}' }],
      source: { provider: 'openai-codex', model: 'gpt-6.2-sol' },
    }),
    createToolResultMessage({ callId: 'big1', isError: false, content: [{ type: 'text', text: 'z'.repeat(450_000) }] }),
    userText('Continue after big read'),
  ]
  const giantCut = portableCut(carrierPlusGiant, transport, [], true, null)
  assert.equal(giantCut, 3, 'forced compaction must cut carrier + giant turn together, never cut=1')
})

test('runOrchExecution persists tokenAnchor across delegations and supports multi-round CONTEXT_WINDOW_EXCEEDED recovery', async () => {
  const toolDefs = [{ name: 'read', description: 'read', parameters: { type: 'object', properties: {} } }]
  const store = makeInMemoryStore()

  let modelCall = 0
  let compactCalls = 0
  const { ctx, agent, toolContext } = makeMockHarness({
    toolDefs,
    contextWindow: 272_000,
    executeTool: async ({ calls }) => ({
      results: [{
        callId: calls[0].id,
        result: { isError: false, content: [{ type: 'text', text: 'chunk-' + 'a'.repeat(4000) }] },
      }],
    }),
    streamImpl: async function* (req) {
      // Detect compaction call (tools is empty and system prompt is SUMMARY)
      if (req.tools?.length === 0 && req.messages?.[0]?.content?.[0]?.text?.startsWith('Summarize older executor history')) {
        compactCalls += 1
        yield* emitTextTurn(`Compact summary #${compactCalls}`, { inputTokens: 5000, outputTokens: 100, totalTokens: 5100 })
        return
      }
      modelCall += 1
      if (modelCall === 1) {
        yield* emitToolCallsTurn(
          [{ id: 'r1', name: 'read', arguments: { file_path: '1.txt' } }],
          { inputTokens: 10_000, cacheReadTokens: 80_000, outputTokens: 500, totalTokens: 90_500 },
        )
      } else if (modelCall === 2) {
        // First CONTEXT_WINDOW_EXCEEDED -> must trigger forced compaction #1 and recover!
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'context_length_exceeded' } } }
      } else if (modelCall === 3) {
        // Succeeds after compaction #1, resetting overflowRecoveryUsed!
        yield* emitToolCallsTurn(
          [{ id: 'r2', name: 'read', arguments: { file_path: '2.txt' } }],
          { inputTokens: 12_000, cacheReadTokens: 20_000, outputTokens: 400, totalTokens: 32_400 },
        )
      } else if (modelCall === 4) {
        // Second CONTEXT_WINDOW_EXCEEDED later in the same delegation -> must ALSO recover!
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'context_length_exceeded again' } } }
      } else {
        yield* emitTextTurn('Recovered twice across multi-round overflow!', {
          inputTokens: 8_000, cacheReadTokens: 10_000, outputTokens: 300, totalTokens: 18_300,
        })
      }
    },
  })

  const res = await runOrchExecution({
    ctx, agent, toolContext, store,
    provider: 'openai-codex', model: 'gpt-6.2-sol',
    mode: 'autonomous', access: 'workspace', instruction: 'Run multi-round overflow test.',
  })

  assert.equal(res.status, 'completed')
  assert.equal(compactCalls, 2, 'must recover from CONTEXT_WINDOW_EXCEEDED across multiple rounds in one delegation')
  const saved = store.getSavedExecution()
  assert.deepEqual(saved.tokenAnchor, {
    messageCount: saved.messages.length,
    tokens: 18_300,
  })
})

test('dsh-orch-mode diag writes [ORCH-DIAG] into dedicated dsh-orch-mode/diag.log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-diag-test-'))
  try {
    setDiagStateDir(dir)
    assert.equal(diagFilePath(), join(dir, 'dsh-orch-mode', 'diag.log'))
    diag('isolated diagnostic trail check')
    const content = readFileSync(join(dir, 'dsh-orch-mode', 'diag.log'), 'utf8')
    assert.match(content, /\[ORCH-DIAG\] isolated diagnostic trail check/)
    assert.equal(existsSync(join(dir, 'antigravity-acp', 'diag.log')), false)
  } finally {
    setDiagStateDir(null)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.7 portableTransport only sends explicit positive output budgets, bounded by context', async t => {
  const cases = [
    { name: '800k context alone', context: 800_000, expected: undefined, reserve: 16_384 },
    { name: 'no model limits', expected: undefined, reserve: 16_384 },
    { name: 'invalid output budgets', context: 800_000, defaultMaxTokens: 0, outputCap: -1, expected: undefined, reserve: 16_384 },
    { name: 'fractional budgets ignored', context: 800_000, defaultMaxTokens: 1.5, outputCap: NaN, expected: undefined, reserve: 16_384 },
    { name: 'default capped at half odd context', context: 100_001, defaultMaxTokens: 90_000, expected: 50_000, reserve: 25_000 },
    { name: 'outputCap capped at half context', context: 100_001, outputCap: 70_000, expected: 50_000, reserve: 25_000 },
    { name: 'both explicit caps use minimum', context: 800_000, defaultMaxTokens: 32_768, outputCap: 8_192, expected: 8_192, reserve: 8_192 },
    { name: 'default without context', defaultMaxTokens: 32_768, expected: 32_768, reserve: 32_768 },
    { name: 'minimum context cap is one', context: 1, outputCap: 10, expected: 1, reserve: 1 },
  ]
  for (const c of cases) await t.test(c.name, async () => {
    const preparedConfigs = [], requests = []
    const llm = {
      resolveModelInfo: async () => ({ context: { contextWindow: c.context }, defaultMaxTokens: c.defaultMaxTokens }),
      prepareCall: async config => {
        preparedConfigs.push(config)
        return { config, stream: async function* (request) { requests.push(request) } }
      },
    }
    const transport = await portableTransport(llm, 'deepseek', 'deepseek-reasoner', undefined, undefined, c.outputCap)
    assert.equal(transport.maxTokens, c.expected)
    assert.equal(transport.reserveOutput, c.reserve)
    for await (const _ of transport.stream({ messages: [], tools: [] })) {}
    assert.equal(Object.hasOwn(preparedConfigs[0], 'maxTokens'), c.expected !== undefined)
    assert.equal(preparedConfigs[0].maxTokens, c.expected)
    assert.equal(Object.hasOwn(requests[0], 'maxTokens'), c.expected !== undefined)
    assert.equal(requests[0].maxTokens, c.expected)
    // Both reserve paths (including fallback without reserveOutput) remain finite and safe.
    for (const shape of [transport, { context: transport.context, maxTokens: transport.maxTokens }]) {
      assert.equal(portableCut([userText('short history')], shape, [], false), 0)
      assert.equal(portableCut([userText('old'), userText('new')], shape, [], true), 1)
    }
  })
})

test('v0.1.7 compactPortable explicit 16384 budget respects configured and context caps', async t => {
  for (const c of [
    { name: 'context alone leaves 16384', context: 800_000, expected: 16_384 },
    { name: 'context alone truncates explicit summary budget', context: 20_001, expected: 10_000 },
    { name: 'default truncates summary budget', context: 800_000, defaultMaxTokens: 8_192, expected: 8_192 },
    { name: 'outputCap truncates summary budget', context: 800_000, outputCap: 4_096, expected: 4_096 },
    { name: 'no limits preserves explicit summary budget', expected: 16_384 },
  ]) await t.test(c.name, async () => {
    const calls = []
    const llm = {
      resolveModelInfo: async () => ({ context: { contextWindow: c.context }, defaultMaxTokens: c.defaultMaxTokens }),
      prepareCall: async config => {
        calls.push(config)
        return { config, stream: async function* (req) {
          assert.equal(req.maxTokens, calls.length === 1 ? c.expected : 128)
          yield* emitTextTurn('Short summary')
        } }
      },
    }
    const transport = await portableTransport(llm, 'deepseek', 'deepseek-reasoner', undefined, undefined, c.outputCap)
    const result = await compactPortable(transport.stream, { signal: new AbortController().signal }, [userText('old history '.repeat(100))])
    assert.ok(result.carrier)
    assert.equal(calls[0].maxTokens, c.expected)
    // A lower per-call override must not be increased to the configured default.
    for await (const _ of transport.stream({ maxTokens: 128 })) {}
    assert.equal(calls[1].maxTokens, 128)
  })
})

test('v0.1.7 executor normal and wrap-up calls omit maxTokens without a configured output budget', async () => {
  const store = makeInMemoryStore()
  const { ctx, agent, toolContext } = makeMockHarness({
    toolDefs: [{ name: 'read', description: 'read', parameters: { type: 'object', properties: {} } }],
    executeTool: async ({ calls }) => ({ results: [{ callId: calls[0].id, result: { isError: false, content: [{ type: 'text', text: 'ok' }] } }] }),
    streamImpl: async function* () {},
  })
  const configs = [], requests = []
  ctx.llm.resolveModelInfo = async () => ({ context: { contextWindow: 800_000 } })
  ctx.llm.prepareCall = async config => {
    configs.push(config)
    return { config, stream: async function* (req) {
      requests.push(req)
      if (requests.length === 1) yield* emitToolCallsTurn([{ id: 'read1', name: 'read', arguments: { file_path: 'a.txt' } }])
      else yield* emitTextTurn('Completed read; operation budget reached.')
    } }
  }
  const result = await runOrchExecution({
    ctx, agent, toolContext, store, provider: 'deepseek', model: 'deepseek-reasoner',
    mode: 'autonomous', access: 'workspace', instruction: 'Read one file.', limits: { maxIterations: 1 },
  })
  assert.equal(result.status, 'limited', result.text)
  assert.equal(result.toolCalls, 1)
  assert.equal(configs.length, 2, 'normal request followed by budget wrap-up')
  assert.ok(configs.every(c => !Object.hasOwn(c, 'maxTokens')))
  assert.ok(requests.every(r => !Object.hasOwn(r, 'maxTokens')))
})
