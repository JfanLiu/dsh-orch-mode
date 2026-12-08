import { readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDshConversationRequest } from './acp/protocol.mjs'
import { throwIfAborted } from './abort.mjs'

/**
 * Ported from `dsh-antigravity-orch/src/dsh-host.mjs` — the proven planner mechanism:
 * a per-session opt-in that drives the Orchestrator planner turn through Antigravity
 * ACP instead of the native DSH provider.
 *
 * Deliberate divergences from the reference (and why):
 *  - No `codex-orchestrator` preset and no Codex tool lists: the preset id is exactly
 *    `'orchestrator'`.
 *  - Per-session opt-in is a single JSON document (`planner-routes.json`) instead of a
 *    directory of hashed `.planner` / `.planner-model` files.
 *  - The reference shipped its own 273-line `createPlannerTurns` engine wired to the old
 *    bridge's `runWork`/`recall`/`onPermission` callbacks. This plugin's bridge exposes
 *    MCP servers instead, and `turn-runner.mjs` already keeps one resident ACP session
 *    per DSH planner session and admits only `orch_work`/`orch_memory` as tools. So the
 *    interception delegates to that engine rather than reimplementing a second loop.
 *  - The decision rule itself is kept verbatim: intercept only for the orchestrator
 *    preset, with both orchestration tools mounted, and only when the session route is
 *    enabled; otherwise hand the request straight to `next()`.
 */

export const ORCHESTRATOR_PRESET = 'orchestrator'
const PLANNER_TOOLS = ['orch_work', 'orch_memory']
const ROUTE_VERSION = 1
const DISABLED = Object.freeze({ enabled: false })

const off = () => ({ ...DISABLED })

/** Strip `llm:<provider>/` so `llm:antigravity-acp/gemini-4` and `gemini-4` agree. */
export function normalizePlannerModel(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const bare = trimmed.replace(/^llm:[^/]*\//, '')
  return bare && bare !== 'dsh' ? bare : undefined
}

/**
 * Per-session planner routes persisted as one JSON document.
 * `get()` always returns a plain `{ enabled, model?, reasoningEffort? }` snapshot.
 */
export function createPlannerRouteStore(file) {
  const read = () => {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      const sessions = raw && typeof raw === 'object' && raw.sessions && typeof raw.sessions === 'object'
        ? raw.sessions
        : {}
      return { version: ROUTE_VERSION, sessions }
    } catch {
      return { version: ROUTE_VERSION, sessions: {} }
    }
  }

  const persist = state => {
    mkdirSync(dirname(file), { recursive: true })
    const scratch = `${file}.${process.pid}.tmp`
    writeFileSync(scratch, `${JSON.stringify(state, null, 2)}\n`)
    renameSync(scratch, file)
  }

  const get = sessionId => {
    try {
      const entry = read().sessions?.[sessionId]
      if (!entry || entry.enabled !== true) return off()
      return {
        enabled: true,
        ...(typeof entry.model === 'string' ? { model: entry.model } : {}),
        ...(typeof entry.reasoningEffort === 'string' ? { reasoningEffort: entry.reasoningEffort } : {}),
      }
    } catch {
      return off()
    }
  }

  const set = (sessionId, patch) => {
    const state = read()
    if (patch?.enabled === false) {
      delete state.sessions[sessionId]
    } else {
      const model = normalizePlannerModel(patch?.model)
      const effort = patch?.reasoningEffort ?? patch?.thoughtLevel
      // A `model: 'dsh'` patch is the native-plan switch expressed positively.
      if (!model && patch?.model !== undefined) {
        delete state.sessions[sessionId]
        persist(state)
        return get(sessionId)
      }
      state.sessions[sessionId] = {
        enabled: true,
        ...(model ? { model } : {}),
        ...(typeof effort === 'string' && effort ? { reasoningEffort: effort } : {}),
      }
    }
    persist(state)
    // Always answer from what is actually on disk now, not from the in-memory draft.
    return get(sessionId)
  }

  return { file, get, set }
}

/**
 * Wire the `llm/stream` interception (the mechanism the user asked to restore).
 *
 * @returns `{ route, view, select }` — `route` is the waterfall handler, `view`/`select`
 *   back the `orchExternalExecutors.planner` surface.
 */
export function wirePlannerHost(ctx, {
  runner,
  routes,
  catalog,
  // Deliberately NOT the `@deepseek-ai/dsh-llm` helper: it is a module-level WeakSet, and
  // this plugin resolves its own copy of that package, so `isAgentLoopRequest()` would be
  // false for every host request. Use the same request fields as the normal
  // adapter instead: explicit session, turn signal, tool history and no purpose.
  isAgentLoopRequest,
  isBusy,
  getLocale,
  cwdForSession,
} = {}) {
  const service = name => {
    try {
      return ctx?.get?.(name)
    } catch {
      return undefined
    }
  }

  const presetOf = session => {
    try {
      return service('agentPresets')?.presetForSession?.(session)
    } catch {
      return undefined
    }
  }

  const toolMounted = (name, agent) => {
    try {
      return Boolean(service('tools')?.get?.(name, agent))
    } catch {
      return false
    }
  }

  /** The unchanged reference predicate: orchestrator preset + both orchestration tools. */
  const supports = agent => {
    if (!agent?.session || agent.id !== agent.session.id || agent.session.header?.parentSession) return false
    if (presetOf(agent.session) !== ORCHESTRATOR_PRESET) return false
    return PLANNER_TOOLS.every(name => toolMounted(name, agent))
  }

  const agentFor = sessionId => {
    const agents = service('agents')
    try {
      return agents?.get?.(sessionId) ?? (agents?.currentInitiator?.()?.id === sessionId ? agents.currentInitiator() : null)
    } catch {
      return null
    }
  }

  const busyOf = sessionId => {
    try {
      if (typeof isBusy === 'function') return isBusy(sessionId) === true
      const agents = service('agents')
      const agent = agentFor(sessionId)
      if (!agent) return false
      if (agent.status && agent.status !== 'idle') return true
      return agents?.turnBoundaryOf?.(agent.session)?.openTurnStartSeq != null
    } catch {
      return false
    }
  }

  const isEligible = request => {
    try {
      if (!isDshConversationRequest(request)) return false
      if (typeof isAgentLoopRequest === 'function' && !isAgentLoopRequest(request)) return false
      const agent = agentFor(request.sessionId)
      if (!agent || agent.id !== request.sessionId) return false
      if (!supports(agent)) return false
      return routes.get(request.sessionId).enabled === true
    } catch {
      return false
    }
  }

  const applyPlannerPolicy = request => {
    const gated = service('dshOrchMode')?.applyPlannerPolicy?.(request)
    return gated ?? request
  }

  /**
   * The waterfall handler. Returns the ACP planner stream when the decision rule fires,
   * otherwise delegates untouched to `next()`.
   */
  const route = (request, next) => {
    if (request?.__orchPlannerManaged || service('dshOrchMode')?.managesPlanner?.(request)) return next()
    if (!isEligible(request)) return next()
    const effective = applyPlannerPolicy(request)
    const pinned = routes.get(request.sessionId)
    return runner.stream({
      role: 'planner',
      sessionId: request.sessionId,
      messages: effective.messages,
      tools: effective.tools,
      system: effective.system,
      signal: request.signal,
      ...(pinned.model ? { model: pinned.model } : {}),
      ...(pinned.reasoningEffort ? { reasoningEffort: pinned.reasoningEffort } : {}),
    })
  }

  const view = sessionId => {
    const agent = agentFor(sessionId)
    const available = Boolean(agent) && supports(agent)
    const saved = routes.get(sessionId)
    const entries = typeof catalog === 'function' ? catalog() : []
    const efforts = (entries[0]?.reasoning?.efforts ?? []).map(level => ({ id: level.id, label: level.name ?? level.id }))
    return {
      available,
      enabled: saved.enabled === true,
      busy: available ? busyOf(sessionId) : false,
      ...(saved.model ? { model: saved.model } : {}),
      ...(saved.reasoningEffort ? { reasoningEffort: saved.reasoningEffort, thoughtLevel: saved.reasoningEffort } : {}),
      models: entries.map(entry => ({
        id: entry.model ?? entry.id,
        label: entry.name ?? entry.model ?? entry.id,
        ...(entry.reasoning ? { reasoning: entry.reasoning } : {}),
      })),
      efforts,
    }
  }

  const select = async (sessionId, patch, signal) => {
    throwIfAborted(signal)
    const agent = agentFor(sessionId)
    if (!agent || !supports(agent)) return 'unavailable'
    if (busyOf(sessionId)) return 'busy'

    const switchingOff = patch?.enabled === false || (patch?.model !== undefined && normalizePlannerModel(patch.model) === undefined)
    if (switchingOff) {
      // Model-agnostic clear: `enabled: false` ignores `model` entirely, so 'dsh',
      // a native id, or no model at all all land here.
      routes.set(sessionId, { enabled: false })
      try {
        await runner?.disposeSession?.(sessionId)
      } catch {}
      return 'ok'
    }

    const model = normalizePlannerModel(patch?.model)
    const known = (typeof catalog === 'function' ? catalog() : []).map(entry => entry.model ?? entry.id)
    if (model && known.length && !known.includes(model)) return 'unavailable'

    routes.set(sessionId, {
      enabled: true,
      ...(model ? { model } : {}),
      ...(typeof (patch?.reasoningEffort ?? patch?.thoughtLevel) === 'string'
        ? { reasoningEffort: patch.reasoningEffort ?? patch.thoughtLevel }
        : {}),
    })
    return 'ok'
  }

  const offStream = ctx?.on?.('llm/stream', route)
  const offDisposed = ctx?.on?.('session/disposed', session => {
    if (session?.id) void runner?.disposeSession?.(session.id)?.catch?.(() => {})
  })

  return {
    route,
    view,
    select,
    supports,
    isEligible,
    streamCandidate(sessionId, candidate, request) {
      const effective = applyPlannerPolicy(request)
      return runner.stream({ role: 'planner', sessionId, messages: effective.messages, tools: effective.tools,
        system: effective.system, signal: request.signal, model: candidate.model,
        ...(candidate.reasoningEffort ? { reasoningEffort: candidate.reasoningEffort } : {}) })
    },
    async syncRoute(sessionId, patch) {
      routes.set(sessionId, patch)
      if (patch?.enabled === false) {
        await runner?.disposeSession?.(sessionId)
      }
      return routes.get(sessionId)
    },
    dispose() {
      offStream?.()
      offDisposed?.()
    },
  }
}
