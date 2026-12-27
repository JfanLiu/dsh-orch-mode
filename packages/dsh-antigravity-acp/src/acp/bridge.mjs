import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { diag, wire } from '../log.mjs'
import { access } from 'node:fs/promises'
import { constants, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { throwIfAborted } from '../abort.mjs'
import {
  bounded,
  decidePermission,
  DEFAULT_ALLOWED_SERVERS,
  isIdString,
  isPlainObject,
  jsonLines,
  parseCapabilities,
  parseConfigOptions,
  safeError,
  writeLine,
} from './protocol.mjs'
import { mapAcpUsage } from './usage.mjs'
import { childEnv, spawnSpec } from './process.mjs'

const STOP_REASONS = new Set(['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled'])
const STDERR_CAP = 200
const isProgress = update => (
  (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') &&
    update.content?.type === 'text' && Boolean(update.content.text)
) || update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update'
const AGENT_ID = 'dsh-acp'
const AGENT_DEFINITION = `---
name: ${AGENT_ID}
description: DSH Antigravity ACP host agent
mainAgent: true
subagent: false
tools: []
commandExecutionPolicy: 'off'
---
You are an AI assistant integrated into DeepSeek Harness (DSH). Respond directly using the conversation context and any explicitly provided MCP tools. Do not attempt to run shell commands or use built-in local IDE tools.
`

function buildCatalog(capabilities, configOptions) {
  const models = configOptions.model?.values?.map(v => ({ id: v.value, name: v.name })) ?? []
  const thoughtLevels = configOptions.thought_level?.values?.map(v => ({ id: v.value, name: v.name })) ?? []
  return {
    capabilities,
    configOptions,
    models,
    thoughtLevels,
    defaultModel: configOptions.model?.current ?? models[0]?.id ?? null,
    defaultEffort: configOptions.thought_level?.current ?? thoughtLevels[0]?.id ?? null,
    fetchedAt: Date.now(),
  }
}

// A waiter does not own the shared handshake/probe. Always observe the
// underlying promise, even when the caller has already cancelled.
function waitWithSignal(promise, signal) {
  if (!signal) return promise
  return new Promise((resolvePromise, rejectPromise) => {
    const onAbort = () => rejectPromise(signal.reason ?? safeError('ABORT_ERR', 'Aborted'))
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolvePromise, rejectPromise).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

function normalizeMcpServers(mcpServers) {
  if (!Array.isArray(mcpServers)) return []
  return mcpServers.map(entry => (typeof entry?.acpConfig === 'function' ? entry.acpConfig() : entry)).filter(Boolean)
}

function startProcess(executable, args, { cwd, env, onRequest, onNotification, onStderrLine, onExit }) {
  const spec = spawnSpec(executable, args)
  const child = spawn(spec.file, spec.args, {
    cwd, env, shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    windowsVerbatimArguments: spec.windowsVerbatimArguments,
  })
  let seq = 0
  let failure = null
  let closing = false
  let closePromise = null
  const pending = new Map()
  let stderrRemainder = ''

  function fail(code, message) {
    if (failure) return
    failure = safeError(code, message)
    for (const slot of pending.values()) slot.reject(failure)
    pending.clear()
    if (!closing) onExit?.(failure)
  }

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => {
    const text = stderrRemainder + chunk
    const lines = text.split(/\r?\n/)
    stderrRemainder = lines.pop() ?? ''
    for (const line of lines) {
      if (line) onStderrLine?.(line)
    }
  })

  const closed = new Promise(resolveClosed => {
    child.on('close', () => {
      if (stderrRemainder) { onStderrLine?.(stderrRemainder); stderrRemainder = '' }
      fail('ACP_CLOSED', 'Antigravity ACP exited.')
      resolveClosed()
    })
  })
  child.on('error', () => fail('ACP_START', 'Could not start Antigravity ACP.'))
  child.stdin.on('error', () => fail('ACP_PIPE', 'Antigravity ACP input closed.'))
  child.stderr.on('error', () => fail('ACP_PIPE', 'Antigravity ACP diagnostics closed.'))

  function emit(msg) {
    wire('->', msg)
    if (failure || !writeLine(child.stdin, msg)) {
      fail('ACP_PIPE', 'Antigravity ACP input closed.')
      return false
    }
    return true
  }

  jsonLines(child.stdout, {
    onError: () => fail('ACP_PROTOCOL', 'Invalid Antigravity ACP wire data.'),
    onMessage(msg) {
      wire('<-', msg)
      if (failure) return
      if (typeof msg.method !== 'string') {
        const slot = pending.get(msg.id)
        if (!slot) return
        pending.delete(msg.id)
        if (Object.hasOwn(msg, 'error')) {
          const code = msg.error?.code
          // ACP reserves -32002 for Resource not found. Only session/load
          // translates it into session absence, never generic server failures.
          slot.reject(Object.assign(safeError(
            code === -32000 ? 'ACP_AUTH_REQUIRED' : 'ACP_REJECTED',
            msg.error?.message || (code === -32000 ? 'Antigravity sign-in required.' : 'ACP request rejected.'),
          ), { rpcCode: code }))
        } else if (Object.hasOwn(msg, 'result')) {
          slot.resolve(msg.result)
        } else {
          slot.reject(safeError('ACP_PROTOCOL', 'Malformed ACP response.'))
        }
        return
      }
      if (Object.hasOwn(msg, 'id')) {
        if (!(typeof msg.id === 'string' || Number.isSafeInteger(msg.id))) return
        Promise.resolve()
          .then(() => onRequest(msg.method, msg.params))
          .then(result => {
            if (result === undefined) emit({ id: msg.id, error: { code: -32601, message: 'Method not handled' } })
            else emit({ id: msg.id, result })
          }, () => emit({ id: msg.id, error: { code: -32603, message: 'Host handler failed' } }))
      } else {
        onNotification?.(msg.method, msg.params)
      }
    },
  })

  // A worker may lose stdout while its process remains alive. Treat EOF as
  // terminal even if the child has not emitted the process close event yet.
  child.stdout.once('end', () => fail('ACP_CLOSED', 'Antigravity ACP output closed.'))
  child.stdout.once('close', () => fail('ACP_CLOSED', 'Antigravity ACP output closed.'))

  return {
    get failed() { return Boolean(failure) },
    get failure() { return failure },
    request(method, params, signal, timeoutMs) {
      if (failure) return Promise.reject(failure)
      if (signal?.aborted) return Promise.reject(signal.reason)
      const id = ++seq
      return new Promise((resolveReq, rejectReq) => {
        let timer
        const onAbort = () => pending.get(id)?.reject(signal.reason)
        const settle = callback => value => {
          pending.delete(id)
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          callback(value)
        }
        pending.set(id, { resolve: settle(resolveReq), reject: settle(rejectReq) })
        signal?.addEventListener('abort', onAbort, { once: true })
        if (timeoutMs != null) {
          timer = setTimeout(() => pending.get(id)?.reject(safeError('ACP_TIMEOUT', `ACP ${method} timed out.`)), timeoutMs)
          timer.unref?.()
        }
        emit({ id, method, params })
      })
    },
    notify(method, params) { return emit({ method, params }) },
    close() {
      if (closePromise) return closePromise
      closing = true
      fail('ACP_CLOSED', 'Antigravity ACP closing.')
      child.stdin.end()
      closePromise = (async () => {
        try {
          await bounded(closed, 350, safeError('ACP_TIMEOUT', 'ACP graceful exit timeout'))
        } catch {
          child.kill('SIGTERM')
          try {
            await bounded(closed, 700, safeError('ACP_TIMEOUT', 'ACP SIGTERM timeout'))
          } catch {
            child.kill('SIGKILL')
            await bounded(closed, 1200, safeError('ACP_TIMEOUT', 'ACP SIGKILL timeout')).catch(() => {})
          }
        }
      })()
      return closePromise
    },
  }
}

/**
 * Single long-lived multi-session Antigravity ACP bridge.
 * Multiplexes `probeCatalog()`, persistent sessions, and `oneShotPrompt()` over one resident OS process.
 */
export function createAcpBridge(options = {}) {
  const agyPath = isAbsolute(options.agyPath ?? '') ? resolve(options.agyPath) : null
  const fallbackHome = process.env.HOME || process.env.USERPROFILE || tmpdir()
  const homeDir = isAbsolute(options.homeDir ?? '') ? resolve(options.homeDir) : resolve(fallbackHome)
  const appDataDir = typeof options.appDataDir === 'string' && options.appDataDir ? options.appDataDir : 'agy-acp-probe'
  const geminiDir = typeof options.geminiDir === 'string' && options.geminiDir ? options.geminiDir : '.gemini'
  const geminiRoot = isAbsolute(geminiDir) ? resolve(geminiDir) : resolve(homeDir, geminiDir)
  const appDataRoot = isAbsolute(appDataDir) ? resolve(appDataDir) : resolve(geminiRoot, appDataDir)

  function transcriptPathFor(acpSessionId) {
    if (typeof acpSessionId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(acpSessionId) || acpSessionId === '.' || acpSessionId === '..') {
      return null
    }
    return join(appDataRoot, 'brain', acpSessionId, '.system_generated', 'logs', 'transcript.jsonl')
  }
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? 25_000
  const cancelTimeoutMs = options.cancelTimeoutMs ?? 2_000
  const promptTimeoutMs = options.promptTimeoutMs ?? 600_000
  const firstEventTimeoutMs = options.firstEventTimeoutMs ?? 300_000
  const env = childEnv(homeDir)

  const CHAT_PROFILE = 'chat'
  const TOOLS_PROFILE = 'tools'
  const baseArgs = [
    'acp', '--stdio', '--disable-telemetry', '--include-default-customizations=false',
    '--app-data-dir', appDataDir, '--gemini-dir', geminiDir,
  ]

  const bindings = new Map()
  const sessionById = new Map()
  const queues = new Map()
  const stderrRing = []

  const workers = new Map()
  const startingWorkers = new Map()
  const lifetime = new AbortController()
  const retiring = new Set()
  let disposePromise
  let workerGen = 0
  let catalogCache = null
  let catalogPending = null
  let agentHostDir = null
  let disposed = false

  function ensureAgentHostDir() {
    if (agentHostDir) return agentHostDir
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-antigravity-acp-host-')))
    const agentsDir = join(dir, '.agents', 'agents')
    mkdirSync(agentsDir, { recursive: true, mode: 0o700 })
    writeFileSync(join(agentsDir, `${AGENT_ID}.md`), AGENT_DEFINITION, { mode: 0o600 })
    agentHostDir = dir
    return dir
  }

  function pushStderr(line) {
    stderrRing.push(line)
    if (stderrRing.length > STDERR_CAP) stderrRing.shift()
  }

  function getStderrTail() {
    return [...stderrRing]
  }

  function enqueue(key, fn) {
    const prev = queues.get(key) ?? Promise.resolve()
    const next = prev.then(fn, fn)
    const settled = next.catch(() => {})
    queues.set(key, settled)
    settled.finally(() => { if (queues.get(key) === settled) queues.delete(key) })
    return next
  }

  async function assertBinary() {
    if (!agyPath) throw safeError('ACP_EXECUTABLE', 'Antigravity binary path is not configured.')
    // Windows has no executable bit; existence is all that can be checked there.
    const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
    await access(agyPath, mode).catch(() => {
      throw safeError('ACP_EXECUTABLE', `Antigravity binary is not executable: ${agyPath}`)
    })
  }

  function anyActiveWorker() {
    for (const profile of [CHAT_PROFILE, TOOLS_PROFILE]) {
      const w = workers.get(profile)
      if (w && !w.proc.failed) return w
    }
    return null
  }

  function invalidateWorker(target) {
    if (workers.get(target.profile) === target) {
      workers.delete(target.profile)
      if (!anyActiveWorker()) catalogCache = null
    }
    for (const b of bindings.values()) {
      if (b.generation === target.generation) {
        sessionById.delete(b.sessionId)
        bindings.delete(b.key)
        b.turn = null
      }
    }
    // Protocol/pipe failure does not imply that the child has exited. Keep
    // it owned until close (including SIGTERM/KILL escalation) completes.
    const cleanup = target.proc.close().catch(() => {})
    retiring.add(cleanup)
    cleanup.then(() => retiring.delete(cleanup))
  }

  async function ensureWorker(profile = CHAT_PROFILE, signal) {
    if (disposed) throw safeError('ACP_CLOSED', 'Bridge is disposed.')
    throwIfAborted(signal)
    const existing = workers.get(profile)
    if (existing && !existing.proc.failed) return existing
    const inFlight = startingWorkers.get(profile)
    if (inFlight) return waitWithSignal(inFlight, signal)

    const startup = (async () => {
      await assertBinary()
      throwIfAborted(lifetime.signal)
      const hostDir = ensureAgentHostDir()
      const gen = ++workerGen
      let workerObj = null
      // Keep --agent dsh-acp (tools: []) only on tool-free workers so dynamic HTTP mcpServers are not stripped.
      const args = profile === CHAT_PROFILE ? [...baseArgs, '--agent', AGENT_ID] : [...baseArgs]
      const proc = startProcess(agyPath, args, {
        cwd: hostDir,
        env,
        onStderrLine: pushStderr,
        onRequest(method, params) {
          if (method !== 'session/request_permission') return undefined
          const binding = typeof params?.sessionId === 'string' ? sessionById.get(params.sessionId) : null
          if (!binding || binding.generation !== gen || !binding.turn || binding.turn.stopping) {
            return decidePermission(params, DEFAULT_ALLOWED_SERVERS, { turnActive: false })
          }
          const decision = decidePermission(params, binding.allowedServers, {
            turnActive: true,
            preferAlways: true,
            allowedOffloadRoots: [join(appDataRoot, 'brain')],
          })
          const selected = decision?.outcome?.optionId
          const chosen = Array.isArray(params?.options) ? params.options.find(o => o?.optionId === selected) : null
          if (!chosen || (chosen.kind !== 'allow_always' && chosen.kind !== 'allow_once')) {
            const name = params?.toolCall?.name || params?.toolCall?.title || 'unknown'
            const raw = params?.toolCall?.rawInput
            const shape = raw && typeof raw === 'object' ? ` rawKeys=${JSON.stringify(Object.keys(raw))}` : ''
            diag(`ACP permission denied non-DSH tool (session=${binding.key} tool=${JSON.stringify(name)}${shape})`)
          }
          return decision
        },
        onNotification(method, params) {
          if (method !== 'session/update') return
          const binding = typeof params?.sessionId === 'string' ? sessionById.get(params.sessionId) : null
          const turn = binding?.turn
          if (!turn || binding.generation !== gen || turn.stopping) return
          const update = params.update
          if (!isPlainObject(update)) return
          if (isProgress(update)) turn.onActivity()
          if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
            turn.chunks.push(update.content.text)
          } else if (update.sessionUpdate === 'usage_update') {
            turn.contextUsage = {
              ...(Number.isSafeInteger(update.used) ? { used: update.used } : {}),
              ...(Number.isSafeInteger(update.size) ? { size: update.size } : {}),
            }
          }
          turn.onEvent?.(update)
        },
        onExit() {
          if (workerObj) invalidateWorker(workerObj)
        },
      })

      workerObj = { proc, capabilities: null, generation: gen, profile }
      try {
        const hello = await proc.request('initialize', {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'dsh-antigravity-acp', version: '0.1.0' },
        }, lifetime.signal, handshakeTimeoutMs)
        if (proc.failed) throw proc.failure
        if (hello?.protocolVersion !== 1) {
          throw safeError('ACP_VERSION', `Unsupported Antigravity ACP protocolVersion: ${String(hello?.protocolVersion)}`)
        }
        if (disposed) {
          await proc.close().catch(() => {})
          throw safeError('ACP_CLOSED', 'Bridge is disposed.')
        }
        workerObj.capabilities = parseCapabilities(hello)
        workers.set(profile, workerObj)
        return workerObj
      } catch (err) {
        await proc.close().catch(() => {})
        throw err
      }
    })().finally(() => { startingWorkers.delete(profile) })
    startingWorkers.set(profile, startup)

    return waitWithSignal(startup, signal)
  }

  function matchConfigOption(entry, value) {
    const exact = entry.values.find(item => item.value === value)
    if (exact) return exact.value
    const needle = String(value).trim().toLowerCase()
    if (!needle) return null
    const ci = entry.values.find(item =>
      String(item.value).trim().toLowerCase() === needle
      || (typeof item.name === 'string' && item.name.trim().toLowerCase() === needle),
    )
    return ci ? ci.value : null
  }

  async function applyConfig(worker, binding, { model, reasoningEffort }, signal) {
    const desired = { model, thought_level: reasoningEffort }
    for (const [category, value] of Object.entries(desired)) {
      if (!value || value === 'default') continue
      const entry = binding.configOptions?.[category]
      const resolvedValue = entry && matchConfigOption(entry, value)
      if (!resolvedValue) {
        if (category === 'model') {
          throw safeError('ACP_MODEL_UNAVAILABLE', `The ACP session does not advertise model ${JSON.stringify(value)}.`)
        }
        continue
      }
      if (entry.current === resolvedValue) continue
      // The server may apply a change even if the acknowledgement is lost.
      // In that case never assume the previous selection is still current.
      entry.current = null
      let reply
      try {
        reply = await worker.proc.request('session/set_config_option', {
          sessionId: binding.sessionId,
          configId: entry.id,
          value: resolvedValue,
        }, signal, handshakeTimeoutMs)
      } catch (error) {
        if (category === 'model' && (error?.rpcCode === -32601 || error?.rpcCode === -32602)) {
          throw safeError('ACP_MODEL_UNAVAILABLE', 'Antigravity rejected the requested model change.')
        }
        throw error
      }
      if (Array.isArray(reply?.configOptions)) {
        binding.configOptions = parseConfigOptions(reply.configOptions)
        if (category === 'model' && binding.configOptions.model?.current !== resolvedValue) {
          throw safeError('ACP_MODEL_UNAVAILABLE', 'Antigravity did not confirm the requested model change.')
        }
      } else {
        // Legacy ACP implementations acknowledge with an empty result.
        entry.current = resolvedValue
      }
    }
  }

  async function probeCatalog(signal, { force = false } = {}) {
    try {
      return await probeCatalogInner(signal, force)
    } catch (err) {
      diag(`probeCatalog failed: ${err?.message ?? err}`)
      throw err
    }
  }

  async function probeCatalogInner(signal, force) {
    if (disposed) throw safeError('ACP_CLOSED', 'Bridge is disposed.')
    throwIfAborted(signal)
    if (!force && catalogCache) return catalogCache
    if (catalogPending) return waitWithSignal(catalogPending, signal)

    catalogPending = (async () => {
      let probeSessionId = null
      let worker = null
      try {
        worker = anyActiveWorker() ?? await ensureWorker(CHAT_PROFILE, lifetime.signal)
        throwIfAborted(lifetime.signal)
        const openRes = await worker.proc.request('session/new', {
          cwd: ensureAgentHostDir(),
          mcpServers: [],
        }, lifetime.signal, handshakeTimeoutMs)
        probeSessionId = isIdString(openRes?.sessionId) ? openRes.sessionId : null
        throwIfAborted(lifetime.signal)
        if (worker.proc.failed) throw worker.proc.failure
        const configOptions = parseConfigOptions(openRes?.configOptions)
        const result = buildCatalog(worker.capabilities, configOptions)
        catalogCache = result
        return result
      } finally {
        if (probeSessionId && worker && !worker.proc.failed) {
          closeSession(worker, probeSessionId)
        }
      }
    })().finally(() => { catalogPending = null })

    return waitWithSignal(catalogPending, signal)
  }

  function closeSession(worker, sessionId) {
    void worker.proc.request('session/close', { sessionId }, undefined, handshakeTimeoutMs).catch(() => {})
  }

  function dropBinding(key) {
    const binding = bindings.get(key)
    if (!binding) return null
    bindings.delete(key)
    binding.turn = null
    if (binding.sessionId) {
      sessionById.delete(binding.sessionId)
      const owner = workers.get(binding.workerProfile)
      if (owner && !owner.proc.failed && binding.generation === owner.generation) {
        closeSession(owner, binding.sessionId)
      }
    }
    return binding
  }

  async function resetSession(key) {
    return enqueue(key, async () => { dropBinding(key) })
  }

  async function ensureSessionLocked({ key, cwd, systemPrompt, mcpServers, allowedServers, model, reasoningEffort, acpSessionId, verifyRebind, signal }) {
    if (acpSessionId != null && !isIdString(acpSessionId)) throw safeError('ACP_SESSION_INVALID', 'Invalid ACP session ID.')
    const servers = normalizeMcpServers(mcpServers)
    const profile = servers.length > 0 ? TOOLS_PROFILE : CHAT_PROFILE
    const worker = await ensureWorker(profile, signal)
    throwIfAborted(signal)
    throwIfAborted(lifetime.signal)
    // The same local port may be reused with a different authorization header.
    const mcpKey = createHash('sha256').update(JSON.stringify(servers)).digest('hex')
    let binding = bindings.get(key)
    if (acpSessionId && binding && binding.sessionId !== acpSessionId) {
      throw safeError('ACP_SESSION_MISMATCH', 'Requested ACP session differs from the active binding.')
    }
    if (acpSessionId && sessionById.has(acpSessionId) && sessionById.get(acpSessionId) !== binding) {
      throw safeError('ACP_SESSION_MISMATCH', 'Requested ACP session belongs to another binding.')
    }

    if (binding && (binding.workerProfile !== profile || binding.generation !== worker.generation || !isIdString(binding.sessionId) || binding.mcpKey !== mcpKey)) {
      dropBinding(key)
      binding = null
    }

    if (!binding) {
      const allowed = allowedServers ?? new Set([...DEFAULT_ALLOWED_SERVERS, ...servers.map(s => s.name).filter(Boolean)])
      // Antigravity 1.5.28+ exposes client-configured MCP tools lazily through a
      // single `call_mcp_tool` unless the editor opts back into eager schemas. DSH
      // prompts, permission names and tool routing are all built on the eager
      // per-tool names, so ask for them explicitly; clients that predate the flag
      // simply ignore the extra _meta field.
      const antigravityMeta = { eagerMcpServers: true }
      if (systemPrompt && worker.capabilities?.antigravity?.systemPrompt?.append) {
        antigravityMeta.systemPrompt = { append: systemPrompt }
      }
      const metaSystem = { _meta: { antigravity: antigravityMeta } }
      const hostDir = ensureAgentHostDir()
      const open = (method, params = {}) => worker.proc.request(method, {
        cwd: hostDir, mcpServers: servers, ...params, ...metaSystem,
      }, signal, handshakeTimeoutMs)
      // A supplied id is a continuity requirement, not a hint. The caller
      // decides whether to rebuild after a confirmed missing session.
      let openRes
      if (acpSessionId) {
        if (!worker.capabilities?.loadSession) {
          throw safeError('ACP_SESSION_UNSUPPORTED', 'This ACP worker does not advertise session/load.')
        }
        try {
          openRes = await open('session/load', { sessionId: acpSessionId })
        } catch (error) {
          const message = error?.message?.trim() ?? ''
          if (error?.code === 'ACP_REJECTED' && (
            (error.rpcCode === -32002 && /^resource not found[.!]?$/i.test(message)) ||
            /^(?:ACP )?(?:session not found|unknown session|session does not exist)[.!]?$/i.test(message) ||
            message === `Session not found: ${acpSessionId}` || message === `Session ${acpSessionId} not found`
          )) {
            throw safeError('ACP_SESSION_NOT_FOUND', 'The requested ACP session was not found.')
          }
          throw error
        }
      } else openRes = await open('session/new')
      const sessionId = openRes?.sessionId ?? acpSessionId
      if (!isIdString(sessionId)) throw safeError('ACP_SESSION_INVALID', 'Antigravity returned an invalid sessionId.')
      if (worker.proc.failed) throw worker.proc.failure
      if (sessionById.has(sessionId)) {
        throw safeError('ACP_SESSION_MISMATCH', 'Antigravity returned an already bound session.')
      }
      try {
        throwIfAborted(lifetime.signal)
        throwIfAborted(signal)
        if (acpSessionId && sessionId !== acpSessionId) {
          throw safeError('ACP_SESSION_MISMATCH', 'Antigravity returned a different session from session/load.')
        }
        if (acpSessionId && verifyRebind != null) {
          let confirmed = false
          try { confirmed = verifyRebind() === true } catch { /* fail closed */ }
          if (!confirmed) throw safeError('ACP_MCP_REBIND_UNCONFIRMED', 'Could not confirm MCP tools on the restored session.')
        }
      } catch (error) {
        closeSession(worker, sessionId)
        throw error
      }
      const configOptions = parseConfigOptions(openRes?.configOptions)
      if (!catalogCache || (configOptions.model?.values?.length && !catalogCache.models?.length)) {
        catalogCache = buildCatalog(worker.capabilities, configOptions)
      }
      binding = {
        key,
        cwd,
        workerProfile: profile,
        mcpKey,
        allowedServers: allowed,
        sessionId,
        generation: worker.generation,
        configOptions,
        turn: null,
      }
      bindings.set(key, binding)
      sessionById.set(sessionId, binding)
    }

    await applyConfig(worker, binding, { model, reasoningEffort }, signal)
    throwIfAborted(signal)
    throwIfAborted(lifetime.signal)
    if (worker.proc.failed) throw worker.proc.failure
    return {
      sessionId: binding.sessionId,
      capabilities: worker.capabilities,
      configOptions: binding.configOptions,
    }
  }

  async function ensureSession(params) {
    if (disposed) throw safeError('ACP_CLOSED', 'Bridge is disposed.')
    if (!isIdString(params?.key)) throw safeError('ACP_ARGUMENT', 'Invalid session key.')
    return enqueue(params.key, () => ensureSessionLocked(params))
  }

  async function runPrompt(worker, binding, { contentBlocks, model, onEvent, onToolWaitReady, onStopping, signal }) {
    throwIfAborted(signal)
    const promptPayload = Array.isArray(contentBlocks) ? contentBlocks : [{ type: 'text', text: String(contentBlocks ?? '') }]
    let cancelTimer, progressTimer, cancellation
    let waitingForTools = 0
    const stoppedWithoutReply = Symbol('ACP did not settle the cancelled prompt')
    const cancelGrace = Promise.withResolvers()
    const dropCurrent = () => { if (bindings.get(binding.key) === binding) dropBinding(binding.key) }
    // A tool waiter can settle after this RPC has finished and even after
    // another turn has started on the same ACP id. It must never re-arm us.
    const active = () => binding.turn === turn && !cancellation
    const stop = error => {
      if (!active()) return
      cancellation = error
      turn.stopping = true
      clearTimeout(progressTimer)
      // Revoke this prompt's host-tool admission before asking the CLI to stop.
      try { onStopping?.() } catch { /* cancellation must still reach the worker */ }
      worker.proc.notify('session/cancel', { sessionId: binding.sessionId })
      cancelTimer = setTimeout(() => cancelGrace.resolve(stoppedWithoutReply), cancelTimeoutMs)
      cancelTimer.unref?.()
    }
    const armProgress = first => {
      clearTimeout(progressTimer)
      const ms = first ? firstEventTimeoutMs || promptTimeoutMs : promptTimeoutMs
      if (!active() || waitingForTools || ms <= 0) return
      const isFirstDeadline = first && firstEventTimeoutMs > 0
      const error = isFirstDeadline
        ? safeError('ACP_FIRST_EVENT_TIMEOUT', 'Antigravity ACP produced no model output before the first-response deadline.')
        : safeError('ACP_PROMPT_TIMEOUT', 'Antigravity ACP stopped making model progress before the inactivity deadline.')
      progressTimer = setTimeout(() => {
        diag(`[dsh-antigravity-acp] ${error.code}: session=${binding.sessionId} model=${model ?? binding.configOptions?.model?.current ?? 'default'} deadlineMs=${ms} first=${isFirstDeadline} chunks=${turn.chunks.length}`)
        stop(error)
      }, ms)
      progressTimer.unref?.()
    }
    const turn = binding.turn = { chunks: [], contextUsage: null, onEvent, onActivity: () => armProgress(false), stopping: false }
    const onAbort = () => stop(signal.reason ?? safeError('ABORT_ERR', 'Aborted'))
    signal?.addEventListener('abort', onAbort, { once: true })
    const beginToolWait = () => {
      if (!active()) return () => {}
      if (waitingForTools++ === 0) clearTimeout(progressTimer)
      let released = false
      return () => {
        if (released) return
        released = true
        // Re-arm only after the last in-flight DSH call returns.
        if (--waitingForTools === 0) armProgress(false)
      }
    }

    const requestController = new AbortController()
    try {
      let result
      try {
        armProgress(true)
        onToolWaitReady?.(beginToolWait)
        throwIfAborted(signal)
        const req = worker.proc.request('session/prompt', {
          sessionId: binding.sessionId,
          prompt: promptPayload,
        }, requestController.signal)
        result = await Promise.race([req, cancelGrace.promise])
      } catch (err) {
        wire('<-', `prompt error ${JSON.stringify({ code: err?.code ?? null, message: err?.message ?? String(err) })}`)
        if (!cancellation) throw err
      }
      if (cancellation) {
        const thrown = signal?.aborted
          ? (signal.reason instanceof Error ? signal.reason : safeError('ABORT_ERR', String(signal.reason ?? 'Aborted')))
          : cancellation
        if (STOP_REASONS.has(result?.stopReason) && !worker.proc.failed && bindings.get(binding.key) === binding) {
          // The original prompt settled; only the turn is lost, not the conversation.
          if (thrown && typeof thrown === 'object') thrown.retainedSessionId = binding.sessionId
        } else {
          dropCurrent()
        }
        if (turn.chunks.length && thrown && typeof thrown === 'object') {
          thrown.partialText = turn.chunks.join('')
        }
        throw thrown
      }
      wire('<-', `prompt result stopReason=${String(result?.stopReason)} usage=${JSON.stringify(result?.usage ?? null)}`)
      const stopReason = result?.stopReason
      if (!STOP_REASONS.has(stopReason)) {
        dropCurrent()
        throw safeError('ACP_PROTOCOL', `Unexpected ACP stopReason: ${String(stopReason)}`)
      }
      throwIfAborted(signal)
      const activeModel = binding.configOptions?.model?.current ?? (model === 'default' ? null : model ?? null)
      return {
        sessionId: binding.sessionId,
        stopReason,
        text: turn.chunks.join(''),
        usage: mapAcpUsage(result?.usage, {
          model: activeModel,
          contextWindowTokens: turn.contextUsage?.size,
        }),
        contextUsage: turn.contextUsage,
        capabilities: worker.capabilities,
        configOptions: binding.configOptions,
      }
    } finally {
      if (onAbort) signal?.removeEventListener('abort', onAbort)
      clearTimeout(progressTimer)
      requestController.abort()
      if (cancelTimer) clearTimeout(cancelTimer)
      if (binding.turn === turn) binding.turn = null
    }
  }

  async function prompt({ key, cwd, systemPrompt, mcpServers, allowedServers, contentBlocks, prepareContent, model, reasoningEffort, acpSessionId, resumeIfSupported, verifyRebind, onEvent, onToolWaitReady, onStopping, signal }) {
    if (disposed) throw safeError('ACP_CLOSED', 'Bridge is disposed.')
    if (!isIdString(key)) throw safeError('ACP_ARGUMENT', 'Invalid session key.')
    return enqueue(key, async () => {
      await ensureSessionLocked({ key, cwd, systemPrompt, mcpServers, allowedServers, model, reasoningEffort, acpSessionId, resumeIfSupported, verifyRebind, signal })
      const binding = bindings.get(key)
      const worker = binding ? workers.get(binding.workerProfile) : null
      if (!binding || !worker || worker.proc.failed || binding.generation !== worker.generation) {
        throw safeError('ACP_CLOSED', 'Session closed before prompt started.')
      }
      const prepared = prepareContent ? await prepareContent(binding.sessionId) : contentBlocks
      return runPrompt(worker, binding, { contentBlocks: prepared, model, onEvent, onToolWaitReady, onStopping, signal })
    })
  }

  async function oneShotPrompt({ cwd, systemPrompt, contentBlocks, model, reasoningEffort, onEvent, signal }) {
    if (disposed) throw safeError('ACP_CLOSED', 'Bridge is disposed.')
    const oneShotKey = `oneshot-${Date.now()}-${Math.random().toString(36).slice(2)}`
    try {
      return await prompt({
        key: oneShotKey,
        cwd,
        systemPrompt,
        mcpServers: [],
        contentBlocks,
        model,
        reasoningEffort,
        onEvent,
        signal,
      })
    } finally {
      await resetSession(oneShotKey).catch(() => {})
    }
  }

  function dispose() {
    return disposePromise ??= shutdown()
  }

  async function shutdown() {
    disposed = true
    lifetime.abort(safeError('ACP_CLOSED', 'Bridge is disposed.'))
    catalogCache = null
    for (const key of [...bindings.keys()]) dropBinding(key)
    const activeWorkers = [...workers.values()]
    workers.clear()
    await Promise.allSettled([
      ...activeWorkers.map(w => w.proc.close()), ...startingWorkers.values(), ...retiring, catalogPending,
    ])
    if (agentHostDir) {
      const dir = agentHostDir
      agentHostDir = null
      rmSync(dir, { recursive: true, force: true })
    }
  }

  return {
    probeCatalog,
    getCachedCatalog: () => catalogCache,
    ensureSession,
    prompt,
    oneShotPrompt,
    resetSession,
    transcriptPathFor,
    getStderrTail,
    dispose,
  }
}
