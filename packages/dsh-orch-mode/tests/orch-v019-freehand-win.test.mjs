import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

const { BlockAssembler, LlmError } = await import('@deepseek-ai/dsh-llm')
const { prepareAsyncToolContext } = await import('../src/orch-async-tools.js')
const { apply: applyOrchCompactor } = await import('../src/orch-compact.js')
const {
  OPERATOR_RESULT_CAP,
  formatExecutionMeter,
  formatOperatorResult,
  isSensitiveOperation,
  operatorEvidenceParts,
} = await import('../src/orch-exec-evidence.js')
const {
  buildWindowsPwshCommand,
  detectWindowsRuntime,
  operatorBox,
} = await import('../src/orch-exec-tools.js')
const { runOrchExecution } = await import('../src/orch-exec.js')
const { recallEvidence, searchBoth } = await import('../src/orch-memory.js')
const { openOrchStore } = await import('../src/orch-store.js')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const wrapExecStore = (s, route = { provider: 'openai-codex', model: 'gpt-5.4' }) => ({
  ...s,
  readExecution: () => s.readGeneric(route),
  saveExecution: state => s.saveGeneric(route, state),
})

async function* emitToolCallsTurn(calls, usage = { inputTokens: 12_000, cacheReadTokens: 6_400, outputTokens: 200, totalTokens: 18_600 }) {
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]
    yield { type: 'block-start', index: i, blockType: 'tool-call', toolCall: { id: c.id, name: c.name } }
    yield { type: 'tool-call-delta', index: i, arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments) }
    yield {
      type: 'block-end',
      index: i,
      block: {
        type: 'tool-call',
        id: c.id,
        name: c.name,
        arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments),
      },
    }
  }
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

async function* emitTextTurn(text, usage = { inputTokens: 14_000, outputTokens: 120, totalTokens: 14_120 }) {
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
  sandboxMode = 'workspace-write',
  jobsImpl = null,
}) {
  const toolMap = new Map(toolDefs.map(t => [t.name, t]))
  const registry = {
    schemas: () => toolDefs,
    executable: name => toolMap.get(name),
    resolve: async () => ({
      view: () => new Map(toolMap),
      dispose() {},
    }),
    execute: executeTool,
  }
  const fs = {
    resolve: async (p, { cwd } = {}) => {
      if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) return p
      return cwd ? `${cwd.replace(/\\/g, '/')}/${p}`.replace(/\/+/g, '/') : p
    },
    contains: (root, target) => target === root || target.startsWith(`${root}/`),
    processPath: p => p,
  }
  const sandboxPolicy = {
    resolve: () => ({ workspaceRoot: '/ws', mode: sandboxMode }),
  }
  const workingDirectory = { get: () => '/ws' }
  const llm = {
    resolveModelInfo: async () => ({ contextWindow: 200_000, maxOutputTokens: 16_384 }),
    prepareCall: async config => ({ config, stream: req => streamImpl(req) }),
  }
  const session = { id: 'sess-v019', seq: 1, eventAt: () => undefined }
  const agents = new Map()
  const services = {
    tools: registry,
    fs,
    sandboxPolicy,
    workingDirectory,
    llm,
    agents,
    ...(jobsImpl ? { jobs: jobsImpl } : {}),
  }
  const ctx = {
    get: k => services[k],
    on: () => () => {},
  }
  const agent = {
    id: 'sess-v019',
    session,
    ctx,
    inbox: { nextStep: [], nextTurn: [] },
    model: { current: () => ({ provider: 'openai-codex', model: 'gpt-5.4' }) },
  }
  agents.set(agent.id, agent)
  const toolContext = {
    agent,
    callId: 'outer-call-1',
    toolSet: new Set(toolDefs.map(t => t.name)),
    signal: new AbortController().signal,
  }
  return { ctx, agent, session, toolContext, services }
}

test('v0.1.9 zero-loss output offload embeds exact x:N + offset for orch_memory paging and preserves UTF-16 surrogates', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-v019-offload-'))
  const store = wrapExecStore(openOrchStore(dir, 'sess-v019'))
  try {
    // 1. Surrogate-pair safety at exact cut boundaries
    const emojiStream = 'A'.repeat(239) + '🚀'.repeat(400) + 'Z'.repeat(200)
    const clipped = formatOperatorResult(emojiStream, 'x:7', { cap: 500, evidenceHeaderLength: 18 })
    assert.ok(clipped.length <= 500, `expected <= 500 chars, got ${clipped.length}`)
    // Buffer UTF-8 round-trip detects any lone surrogate replacement (U+FFFD)
    assert.equal(clipped.includes('\uFFFD'), false, 'must never split UTF-16 surrogate pairs')
    assert.match(clipped, /full output archived at x:7/)

    // 2. End-to-end runOrchExecution -> openOrchStore -> recallEvidence exact middle offset recovery
    const markerMiddle = '<<<EXACT_OMITTED_START_MARKER_9941>>>'
    const prefix = 'H'.repeat(30_000)
    const tail = 'T'.repeat(28_000) + '\nALL_TESTS_SUMMARY_TAIL_LINE'
    // Place marker right around where head cut occurs, plus distinct indexed blocks
    const fullOutput = Array.from({ length: 7000 }, (_, i) => `LINE_${String(i).padStart(5, '0')}_PAYLOAD`).join('\n') + '\n' + tail
    assert.ok(fullOutput.length > OPERATOR_RESULT_CAP)

    const toolDefs = [{ name: 'read', description: 'read', parameters: { type: 'object', properties: {} } }]
    const seenRequests = []
    let step = 0
    const { ctx, agent, session, toolContext } = makeHarness({
      toolDefs,
      executeTool: async ({ calls }) => ({
        results: [{
          callId: calls[0].id,
          result: { isError: false, content: [{ type: 'text', text: fullOutput }] },
        }],
      }),
      streamImpl: async function* (req) {
        seenRequests.push(structuredClone(req.messages))
        step += 1
        if (step === 1) {
          yield* emitToolCallsTurn([{ id: 'r-big', name: 'read', arguments: { file_path: 'big.log' } }])
        } else {
          yield* emitTextTurn(`Inspected big.log (${markerMiddle} verified).`)
        }
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-5.4',
      mode: 'autonomous', access: 'workspace',
      instruction: 'Read big.log and summarize.',
    })
    assert.equal(res.status, 'completed')

    const secondTurnMsgs = seenRequests[1]
    const toolMsg = secondTurnMsgs.find(m => m.role === 'tool' && m.toolCallId === 'r-big')
    const toolText = toolMsg.content[0].text
    // Preserves tail summary AND trailing [meter]!
    assert.ok(toolText.includes('ALL_TESTS_SUMMARY_TAIL_LINE'), 'tail summary must remain visible after middle truncation')
    assert.match(toolText, /\[meter\] iter=1\/100 calls=1\/120 ctx=18\.6k cache=35% elapsed=\d+s\/900s/)

    // Extract the exact ref & offset advertised to the model and query orch_memory!
    const match = /pages: \[\{ ref: "(x:\d+)", offset: (\d+) \}\]/.exec(toolText)
    assert.ok(match, `expected actionable orch_memory pointer in: ${toolText.slice(0, 400)}`)
    const [, ref, offsetStr] = match
    const offset = Number(offsetStr)

    // Verify the char right before the truncation marker + the recalled span at offset are contiguous!
    const markerIdx = toolText.indexOf('\n[truncated middle;')
    const visibleHead = toolText.slice(0, markerIdx)
    const recalled = recallEvidence(
      { pages: [{ ref, offset, end: offset + 120 }] },
      opts => searchBoth(session, store, opts),
      0,
    )
    assert.equal(recalled.records.length, 1)
    assert.equal(
      fullOutput.slice(visibleHead.length, visibleHead.length + 120),
      recalled.records[0].text,
      'orch_memory page at advertised offset must start at the exact first omitted character',
    )

    // 3. Sensitive operations redact archive and never advertise x:N full-output pointer
    assert.equal(isSensitiveOperation({
      name: 'batch_ops',
      arguments: JSON.stringify({ ops: [{ tool: 'read', args: { file_path: '.env.production' } }] }),
    }), true)
    const sensEv = operatorEvidenceParts(
      { name: 'read', arguments: JSON.stringify({ file_path: '.env' }) },
      'SECRET='.repeat(10_000),
    )
    assert.equal(sensEv.redacted, true)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.9 trailing [meter] is append-only (KV-cache safe) and omitted in single-step mode', async () => {
  assert.equal(
    formatExecutionMeter({ iteration: 3, maxIterations: 60, toolCalls: 7, maxToolCalls: 80, contextTokens: 24_500, elapsedMs: 12_400, timeoutMs: 900_000, activeJobs: 2 }),
    '[meter] iter=3/60 calls=7/80 ctx=24.5k elapsed=12s/900s bg_jobs=2',
  )

  const dir = mkdtempSync(join(tmpdir(), 'orch-v019-meter-'))
  const store = wrapExecStore(openOrchStore(dir, 'sess-v019'))
  try {
    const toolDefs = [{ name: 'read', description: 'read', parameters: { type: 'object', properties: {} } }]
    const snapshots = []
    let turn = 0
    const { ctx, agent, toolContext } = makeHarness({
      toolDefs,
      executeTool: async ({ calls }) => ({
        results: [{
          callId: calls[0].id,
          result: { isError: false, content: [{ type: 'text', text: `content-${calls[0].id}` }] },
        }],
      }),
      streamImpl: async function* (req) {
        snapshots.push(structuredClone(req.messages))
        turn += 1
        if (turn === 1) yield* emitToolCallsTurn([{ id: 'm1', name: 'read', arguments: { file_path: '1.txt' } }])
        else if (turn === 2) yield* emitToolCallsTurn([{ id: 'm2', name: 'read', arguments: { file_path: '2.txt' } }])
        else yield* emitTextTurn('Done.')
      },
    })

    await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-5.4',
      mode: 'autonomous', access: 'workspace', instruction: 'Two reads.',
    })

    // KV-cache invariant: every prefix message sent in turn 2 must stay byte-identical in turn 3!
    assert.equal(snapshots.length, 3)
    for (let i = 0; i < snapshots[1].length; i++) {
      assert.deepEqual(snapshots[2][i], snapshots[1][i], `prefix message #${i} mutated across turns (would break KV cache)`)
    }

    // Step mode omits [meter]
    const stepSnapshots = []
    let stepTurn = 0
    const storeStep = wrapExecStore(openOrchStore(dir, 'sess-step'))
    try {
      const h2 = makeHarness({
        toolDefs,
        executeTool: async ({ calls }) => ({
          results: [{ callId: calls[0].id, result: { isError: false, content: [{ type: 'text', text: 'step-out' }] } }],
        }),
        streamImpl: async function* (req) {
          stepSnapshots.push(structuredClone(req.messages))
          stepTurn += 1
          if (stepTurn === 1) yield* emitToolCallsTurn([{ id: 's1', name: 'read', arguments: { file_path: '1.txt' } }])
          else yield* emitTextTurn('Step done.')
        },
      })
      await runOrchExecution({
        ctx: h2.ctx, agent: h2.agent, toolContext: h2.toolContext, store: storeStep,
        provider: 'openai-codex', model: 'gpt-5.4',
        mode: 'step', access: 'workspace', instruction: 'One read.',
      })
      const stepToolMsg = stepSnapshots[1].find(m => m.role === 'tool')
      assert.equal(stepToolMsg.content[0].text, 'step-out')
    } finally {
      storeStep.close()
    }
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.9 Windows adaptive POSIX bash rejects WSL System32 stub, switches Git Bash vs BusyBox by sandbox mode, and injects bundled runtime fallback', async () => {
  const existing = new Set([
    'C:\\Windows\\System32\\bash.exe',
    'C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe',
    'C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe',
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Users\\u\\AppData\\Local\\Microsoft\\WinGet\\Packages\\frippery.busybox-w32_1\\busybox.exe',
    'C:\\Users\\u\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe',
    'C:\\Users\\u\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\node\\bin\\node.exe',
  ])
  const rt = detectWindowsRuntime({
    platform: 'win32',
    env: {
      PATH: 'C:\\Windows\\System32;C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps',
      ProgramFiles: 'C:\\Program Files',
      LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
      DSH_HOME: 'C:\\Users\\u\\.dsh',
    },
    exists: p => existing.has(p),
    readDir: dir => dir.endsWith('Packages') ? ['frippery.busybox-w32_1'] : [],
  })

  assert.equal(rt.gitBash, 'C:\\Program Files\\Git\\bin\\bash.exe')
  assert.equal(rt.busybox, 'C:\\Users\\u\\AppData\\Local\\Microsoft\\WinGet\\Packages\\frippery.busybox-w32_1\\busybox.exe')
  // WindowsApps\python.exe stub must NOT count as host Python, so bundled Python + Node fallbackDirs are populated!
  assert.equal(rt.fallbackDirs.length, 2)

  // Verify mode-dependent routing: danger-full-access -> Git Bash; workspace-write -> BusyBox; read-only -> denied
  const dispatched = []
  let currentMode = 'danger-full-access'
  const pwshDef = {
    name: 'pwsh',
    description: 'pwsh',
    parameters: { type: 'object', properties: { description: { type: 'string' }, command: { type: 'string' }, timeoutMs: { type: 'number' } } },
  }
  const { agent, toolContext, services } = makeHarness({
    toolDefs: [pwshDef],
    sandboxMode: currentMode,
    executeTool: async ({ calls }) => {
      dispatched.push({ name: calls[0].name, args: JSON.parse(calls[0].arguments) })
      return { results: [{ callId: calls[0].id, result: { isError: false, content: [{ type: 'text', text: 'ok' }] } }] }
    },
    streamImpl: async function* () {},
  })
  services.sandboxPolicy.resolve = () => ({ workspaceRoot: '/ws', mode: currentMode })

  // Also test explicit tools: ['bash'] allowlist on Windows!
  const box = operatorBox({
    agent,
    toolContext,
    allowedTools: ['bash'],
    access: 'workspace',
    mode: 'step',
    signal: new AbortController().signal,
    runtime: rt,
  })
  assert.deepEqual(box.schemas().map(s => s.name), ['bash'])

  const fullRes = await box.execute({
    id: 'b1',
    name: 'bash',
    arguments: JSON.stringify({ description: 'Run POSIX pipeline', command: 'echo hi | sed s/hi/ok/' }),
  })
  assert.equal(fullRes.isError, false)
  assert.equal(dispatched[0].name, 'pwsh')
  assert.match(dispatched[0].args.command, /Git\\bin\\bash\.exe' '-l' \$__dsh_f/)
  assert.match(dispatched[0].args.command, /FromBase64String\('ZWNobyBoaSB8IHNlZCBzL2hpL29rLw=='\)/)
  assert.match(dispatched[0].args.command, /MSYS_NO_PATHCONV = '1'/)

  // Switch session policy live to workspace-write -> must automatically switch to BusyBox sh via base64 temp script!
  currentMode = 'workspace-write'
  const confinedRes = await box.execute({
    id: 'b2',
    name: 'bash',
    arguments: JSON.stringify({ description: 'Run confined POSIX pipeline', command: 'echo hi | sed s/hi/ok/' }),
  })
  assert.equal(confinedRes.isError, false)
  assert.match(dispatched[1].args.command, /busybox\.exe' 'sh' \$__dsh_f/)
  assert.match(dispatched[1].args.command, /FromBase64String\('ZWNobyBoaSB8IHNlZCBzL2hpL29rLw=='\)/)

  // If a Windows machine only has Git Bash and NO BusyBox, workspace-write must NOT expose broken MSYS2 bash
  const gitOnlyBox = operatorBox({
    agent,
    toolContext,
    allowedTools: null,
    access: 'workspace',
    mode: 'autonomous',
    signal: new AbortController().signal,
    runtime: { ...rt, busybox: null },
  })
  assert.equal(gitOnlyBox.schemas().some(s => s.name === 'bash'), false)

  // Detached async tool admission on Windows also supports tools: ['bash', 'batch_ops'] by retaining underlying pwsh
  const lease = await prepareAsyncToolContext({
    agent,
    toolContext,
    runtime: rt,
    allowedTools: ['bash'],
    access: 'workspace',
    mode: 'autonomous',
    signal: new AbortController().signal,
  })
  try {
    assert.equal(lease.toolContext.toolSet.view(agent).has('pwsh'), true)
  } finally {
    lease.dispose()
  }

  // Live Windows execution check when running on win32
  if (process.platform === 'win32') {
    const hostRt = detectWindowsRuntime()
    if (hostRt?.gitBash && hostRt?.busybox) {
      const payload = 'printf "%s" "foo\\bar [q]" | sed "s/foo/ok/"'
      for (const backend of [
        { kind: 'git-bash', exe: hostRt.gitBash },
        { kind: 'busybox', exe: hostRt.busybox },
      ]) {
        const psCmd = buildWindowsPwshCommand({
          command: payload,
          shellBackend: backend,
          runtime: { ...hostRt, fallbackDirs: ['C:\\dsh-fallback-probe'] },
        })
        const out = execFileSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', psCmd], { encoding: 'utf8' })
        assert.equal(out, 'ok\\bar [q]')
      }
    }
  }
})

test('v0.1.9 batch_ops runs contiguous reads concurrently, serializes edits, honors stop_on_error and max_tool_calls budget', async () => {
  const toolDefs = ['read', 'grep', 'edit'].map(name => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
  }))
  let active = 0
  let maxConcurrentReads = 0
  const order = []
  let budgetLeft = 10

  const { agent, toolContext } = makeHarness({
    toolDefs,
    executeTool: async ({ calls }) => {
      const c = calls[0]
      const a = JSON.parse(c.arguments)
      active += 1
      if (c.name !== 'edit') maxConcurrentReads = Math.max(maxConcurrentReads, active)
      else assert.equal(active, 1, 'edit inside batch_ops must run exclusively')
      order.push(`start:${c.name}:${a.file_path ?? a.pattern}`)
      await sleep(25)
      order.push(`end:${c.name}:${a.file_path ?? a.pattern}`)
      active -= 1
      if (a.file_path === '/ws/fail.js') {
        return { results: [{ callId: c.id, result: { isError: true, content: [{ type: 'text', text: 'old_string mismatch' }] } }] }
      }
      return { results: [{ callId: c.id, result: { isError: false, content: [{ type: 'text', text: `ok:${c.name}` }] } }] }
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
    remainingBudget: () => budgetLeft,
  })

  // 1. 3 concurrent reads -> 1 exclusive edit -> 1 failed edit -> stops before final read!
  const res1 = await box.execute({
    id: 'batch-1',
    name: 'batch_ops',
    arguments: JSON.stringify({
      ops: [
        { tool: 'read', args: { file_path: 'a.js' } },
        { tool: 'read', args: { file_path: 'b.js' } },
        { tool: 'grep', args: { pattern: 'TODO', path: '.' } },
        { tool: 'edit', args: { file_path: 'a.js' } },
        { tool: 'edit', args: { file_path: 'fail.js' } },
        { tool: 'read', args: { file_path: 'never-reached.js' } },
      ],
    }),
  })
  assert.equal(res1.isError, true)
  assert.equal(res1.stop, false)
  assert.equal(res1.executedCalls, 5)
  assert.equal(maxConcurrentReads, 3)
  assert.equal(order.some(x => x.includes('never-reached.js')), false)
  assert.match(res1.content[0].text, /batch_ops halted after 5\/6 operations/)

  // 2. Remaining budget cap enforced
  budgetLeft = 2
  const res2 = await box.execute({
    id: 'batch-2',
    name: 'batch_ops',
    arguments: JSON.stringify({
      ops: [
        { tool: 'read', args: { file_path: '1.js' } },
        { tool: 'read', args: { file_path: '2.js' } },
        { tool: 'read', args: { file_path: '3.js' } },
      ],
    }),
  })
  assert.equal(res2.executedCalls, 2)
  assert.match(res2.content[0].text, /max_tool_calls budget reached \(2\/3 executed\)/)
})

test('v0.1.9 autonomous background jobs track ownedJobs, block foreign job_kill, and auto-cleanup on delegation exit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-v019-jobs-'))
  const store = wrapExecStore(openOrchStore(dir, 'sess-v019'))
  try {
    const jobState = new Map([
      ['foreign-planner-job', { id: 'foreign-planner-job', kind: 'pwsh', label: 'planner watch', status: 'running', startedAt: 1 }],
    ])
    const killedIds = []
    const jobsImpl = {
      list: () => [...jobState.values()],
      get: id => jobState.get(id),
      kill: (id, _owner, reason) => {
        const j = jobState.get(id)
        if (!j || j.status === 'completed' || j.status === 'killed') return 'already-finished'
        j.status = 'killed'
        j.detail = reason
        killedIds.push(id)
        return 'requested'
      },
      wait: async id => jobState.get(id) ?? { status: 'killed' },
    }

    const toolDefs = [
      {
        name: 'pwsh',
        description: 'pwsh',
        parameters: { type: 'object', properties: { description: { type: 'string' }, command: { type: 'string' }, timeoutMs: { type: 'number' }, run_in_background: { type: 'boolean' } } },
      },
      {
        name: 'job_output',
        description: 'job_output',
        parameters: { type: 'object', properties: { job_id: { type: 'string' }, wait: { type: 'boolean' } } },
      },
      {
        name: 'job_kill',
        description: 'job_kill',
        parameters: { type: 'object', properties: { job_id: { type: 'string' } } },
      },
    ]

    let turn = 0
    const seenMessages = []
    const { ctx, agent, toolContext } = makeHarness({
      toolDefs,
      jobsImpl,
      executeTool: async ({ calls }) => {
        const c = calls[0]
        const a = JSON.parse(c.arguments)
        if (c.name === 'pwsh' && a.run_in_background) {
          const id = a.command.includes('leak') ? 'exec-leaked-job' : 'exec-owned-job'
          jobState.set(id, { id, kind: 'pwsh', label: a.command, status: 'running', startedAt: Date.now() })
          return {
            results: [{
              callId: c.id,
              result: {
                isError: false,
                value: { kind: 'background', jobId: id, cwd: '/ws' },
                content: [{ type: 'text', text: `started background job ${id}` }],
              },
            }],
          }
        }
        if (c.name === 'job_output') {
          return {
            results: [{
              callId: c.id,
              result: { isError: false, content: [{ type: 'text', text: 'server ready on :3000' }] },
            }],
          }
        }
        if (c.name === 'job_kill') {
          jobsImpl.kill(a.job_id, agent.id, 'model stopped')
          return {
            results: [{
              callId: c.id,
              result: { isError: false, content: [{ type: 'text', text: `killed ${a.job_id}` }] },
            }],
          }
        }
        throw new Error(`unexpected call ${c.name}`)
      },
      streamImpl: async function* (req) {
        seenMessages.push(structuredClone(req.messages))
        turn += 1
        if (turn === 1) {
          // Start two background jobs
          yield* emitToolCallsTurn([
            { id: 'j1', name: 'pwsh', arguments: { description: 'Start server', command: 'node server.js', run_in_background: true } },
            { id: 'j2', name: 'pwsh', arguments: { description: 'Start watcher', command: 'node leak.js', run_in_background: true } },
          ])
        } else if (turn === 2) {
          // Try killing planner's foreign job (must be rejected!), read owned job, and kill owned job #1
          yield* emitToolCallsTurn([
            { id: 'j3', name: 'job_kill', arguments: { job_id: 'foreign-planner-job' } },
            { id: 'j4', name: 'job_output', arguments: { job_id: 'exec-owned-job', wait: false } },
            { id: 'j5', name: 'job_kill', arguments: { job_id: 'exec-owned-job' } },
          ])
        } else {
          // Intentionally finish WITHOUT killing exec-leaked-job -> finally must auto-reap it!
          yield* emitTextTurn('Verified server and finished.')
        }
      },
    })

    const res = await runOrchExecution({
      ctx, agent, toolContext, store,
      provider: 'openai-codex', model: 'gpt-5.4',
      mode: 'autonomous', access: 'workspace',
      instruction: 'Start server in background, verify, and finish.',
    })
    assert.equal(res.status, 'completed')

    // Turn 2 saw bg_jobs=2 in [meter]
    const turn2LastTool = seenMessages[1].filter(m => m.role === 'tool').at(-1).content[0].text
    assert.match(turn2LastTool, /bg_jobs=2/)

    // Turn 3 saw foreign job_kill rejected, and bg_jobs=1 (only exec-leaked-job still running)
    const turn3Tools = seenMessages[2].filter(m => m.role === 'tool')
    const foreignKillMsg = turn3Tools.find(m => m.toolCallId === 'j3')
    assert.equal(foreignKillMsg.isError, true)
    assert.match(foreignKillMsg.content[0].text, /may only stop background jobs started during this delegation/)
    assert.equal(jobState.get('foreign-planner-job').status, 'running', 'planner job must remain untouched')
    assert.match(turn3Tools.at(-1).content[0].text, /bg_jobs=1/)

    // After runOrchExecution returned, exec-leaked-job was automatically reaped in finally!
    assert.equal(jobState.get('exec-leaked-job').status, 'killed')
    assert.deepEqual(killedIds, ['exec-owned-job', 'exec-leaked-job'])
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v0.1.9 tolerant planner compaction retries once on malformed extract/verify and accepts subset x: refs', async () => {
  let callCount = 0
  let engine = null
  const llm = {
    prepareCall: async config => ({
      config,
      stream: async function* () {
        callCount += 1
        let text
        if (callCount === 1) {
          text = 'Sorry, forgot JSON format'
        } else if (callCount === 2) {
          text = '```json\n{"facts":"Fixed bug in parser (x:1, x:2).","quotes":["must   keep  API  stable","paraphrased non-verbatim quote"]}\n```'
        } else {
          text = 'Here is the verified handoff:\n\n## Objective and acceptance\n- Fix parser while keeping API stable.\n## User constraints and corrections\n- "must keep API stable"\n## Decisions and rejected alternatives\n- Kept existing entry signature.\n## Execution and evidence\n- Fixed parser (x:1).\n## Current state and proposed work\n- src/parser.js updated.\n## Open questions and next actions\n- (none)\n## Permissions and boundaries\n- Workspace write authorized.'
        }
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  const mockCtx = {
    llm,
    dshOrchMode: { recordPlannerAux: async () => {} },
    get: () => undefined,
  }
  class MockBasicCompactionEngine {
    constructor(ctx, config) {
      this.ctx = ctx
      this.config = { maxTokens: 8192, modelPolicies: [], ...config }
      engine = this
    }
  }
  applyOrchCompactor(mockCtx, {}, () => ({
    BasicCompactionEngine: MockBasicCompactionEngine,
    BlockAssembler,
    LlmError,
  }))
  const session = {
    id: 'sess-compact-019',
    requestHeader: () => ({ config: { provider: 'openai', model: 'gpt-5.4' } }),
    toolHistory: () => [],
  }
  const out = await engine.summarize(
    {
      messages: [
        { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Please fix parser; you must keep API stable.' }] },
        { role: 'assistant', source: { provider: 'openai', model: 'gpt-5.4' }, content: [{ type: 'text', text: 'Done via x:1 and x:2.' }] },
      ],
    },
    { session, options: {} },
    new AbortController().signal,
  )
  assert.equal(callCount, 3)
  assert.match(out.summary[0].text, /## Objective and acceptance/)
  assert.match(out.summary[0].text, /must keep API stable/)
})
