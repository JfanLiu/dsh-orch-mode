import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { appendExternalExecutors, externalOperatorAdmitted, runExternalExecutor } from './orch-external.js'
import { deliverOrchCompletion } from './orch-async-delivery.js'
import { prepareAsyncToolContext } from './orch-async-tools.js'
import { operatorBox } from './orch-exec-tools.js'
import { addUsage, openOrchStore } from './orch-store.js'
import { createExecutorCatalog, executorId, executorRoute } from './orch-executor.js'
import { createPlannerMeter, humanDelta, ORCH_PRESET, searchBoth } from './orch-memory.js'

const fault = (code, message) => Object.assign(new Error(message), { code })
export const OPERATORS = Object.freeze(['read', 'glob', 'grep', 'edit', 'write', 'bash', 'pwsh'])

/**
 * Pure generic Orch host: consumes native ctx.llm routes and any external
 * `orchExternalExecutors` provider without plugin-specific hardcoding.
 */
export function createOrchHost({ ctx, root, openStore = openOrchStore }) {
  const stores = new Map(), sessionsBusy = new Map(), plannerRunning = new WeakSet(), detachedTasks = new Map()
  const meter = createPlannerMeter(), execution = new AsyncLocalStorage()
  const service = ctx.get?.('llm')
  const directory = createExecutorCatalog(() => service)
  const capabilities = new Map()
  const capabilityKey = route => JSON.stringify([route.provider, route.model])
  const capability = route => capabilities.get(capabilityKey(route))?.info

  function resolveCapabilities(route) {
    if (!route?.provider || !route?.model || !service?.resolveModelInfo) return
    const key = capabilityKey(route), prev = capabilities.get(key)
    if (prev?.pending || prev?.until > Date.now()) return prev.pending
    if (capabilities.size >= 256 && !prev) capabilities.delete(capabilities.keys().next().value)
    const entry = { until: 0 }, signal = AbortSignal.timeout(5_000)
    capabilities.set(key, entry)
    const lookup = Promise.resolve().then(() => service.resolveModelInfo(route.provider, route.model, signal)).catch(() => undefined)
    const deadline = new Promise(resolve => signal.addEventListener('abort', () => resolve(undefined), { once: true }))
    entry.pending = Promise.race([lookup, deadline]).then(info => {
      entry.info = info
      entry.until = Date.now() + (info ? 30_000 : 5_000)
      entry.pending = undefined
    })
    return entry.pending
  }

  const controlsPending = route => !!capabilities.get(capabilityKey(route))?.pending
  async function waitBriefly(pending) {
    if (!pending) return
    let timer
    try { await Promise.race([pending, new Promise(resolve => { timer = setTimeout(resolve, 400) })]) }
    finally { clearTimeout(timer) }
  }

  const activity = new Map(), currentRun = new Map()
  const runsOf = id => { let runs = activity.get(id); if (!runs) activity.set(id, runs = new Map()); return runs }
  const note = (id, entry) => {
    const current = runsOf(id).get(currentRun.get(id))
    if (!current) return
    current.at = Date.now()
    const prev = current.events.at(-1)
    if (entry.kind === 'thought' && prev?.kind === 'thought') {
      const next = typeof entry.text === 'string' ? entry.text : ''
      if (next) {
        const combined = prev.text ? `${prev.text}${next}` : next
        prev.text = combined.length > 400 ? `…${combined.slice(-399)}` : combined
      }
      prev.at = current.at
      return
    }
    current.events.push({ at: current.at, ...entry })
    if (current.events.length > 40) current.events.splice(0, current.events.length - 40)
  }
  const activitiesOf = id => [...runsOf(id).values()].map(run => ({
    active: run.active, at: run.at, callId: run.callId ?? '', events: run.events.map(event => ({ ...event })),
  }))
  const activityOf = id => activitiesOf(id).at(-1) ?? null

  const attached = s => s && (ctx.get?.('agentPresets')?.presetForSession?.(s) ?? s.header?.agentPreset) === ORCH_PRESET
  const requireSession = s => { if (!attached(s)) throw fault('unavailable', 'This session is not using Orchestrator'); return s }
  const storeFor = session => {
    requireSession(session)
    let db = stores.get(session.id)
    if (!db) { db = openStore(root, session.id); stores.set(session.id, db) }
    return db
  }

  const catalog = () => appendExternalExecutors(ctx, directory.list(), executorId)
  const roleService = () => {
    try {
      const ext = ctx.get?.('orchExternalExecutors')
      return typeof ext?.list === 'function' ? ext : undefined
    } catch { return undefined }
  }
  const roleEntries = (role, list) => (list ?? catalog()).filter(entry => entry.external && (entry.roles ?? ['executor']).includes(role))

  const controlsFor = (db, role, route, list) => {
    const { provider, model } = route
    if (!provider || !model) return { provider: null, model: null, efforts: [], effortNames: {}, reasoningEffort: null, defaultEffort: null }
    const entry = list?.find(m => m.id === executorId(provider, model))
    const reasoning = entry?.external ? entry.reasoning : capability(route)?.reasoning
    const levels = Array.isArray(reasoning?.efforts) ? reasoning.efforts.filter(level => typeof level?.id === 'string') : []
    const efforts = [...new Set(levels.map(level => level.id))]
    const effortNames = Object.fromEntries(efforts.map(id => [id, levels.find(level => level.id === id)?.name || id]))
    const saved = role === 'executor' ? db.options(role, provider, model).reasoningEffort : (route.reasoningEffort ?? null)
    const defaultEffort = typeof reasoning?.defaultEffort === 'string' && efforts.includes(reasoning.defaultEffort) ? reasoning.defaultEffort : null
    return {
      provider, model, efforts, effortNames,
      reasoningEffort: saved && efforts.includes(saved) ? saved : null,
      defaultEffort,
    }
  }

  const plannerRouteOf = (session, agent) => {
    const current = agent?.model?.current?.() ?? agent?.options ?? session.requestHeader?.()?.config
    if (current?.provider && current?.model) {
      return { provider: current.provider, model: current.model, ...(current.reasoningEffort ? { reasoningEffort: current.reasoningEffort } : {}) }
    }
    return { provider: null, model: null }
  }

  const selection = (db, list, session, agent) => {
    const saved = db.selection()
    if (saved) return saved
    const planner = plannerRouteOf(session, agent)
    const preferred = planner.provider && planner.model ? executorId(planner.provider, planner.model) : null
    if (preferred && list.some(m => m.id === preferred)) return preferred
    return list[0]?.id ?? null
  }

  const externalPlanner = (session, list) => {
    const ext = roleService(), entries = roleEntries('planner', list)
    if (!ext || typeof ext.planner?.view !== 'function' || !entries.length || !attached(session)) return null
    let seen = { available: false }
    try { seen = ext.planner.view(session.id) ?? seen } catch { seen = { available: false } }
    return {
      available: seen.available === true,
      enabled: seen.enabled === true,
      busy: seen.busy === true,
      model: seen.enabled === true ? (entries.find(entry => entry.model === seen.model)?.id ?? null) : null,
      thoughtLevel: typeof seen.thoughtLevel === 'string' ? seen.thoughtLevel : null,
      efforts: Array.isArray(seen.efforts) && seen.efforts.length
        ? seen.efforts.map(level => ({ id: level.id, label: level.label ?? level.name ?? level.id }))
        : (entries.find(entry => entry.model === seen.model)?.reasoning?.efforts ?? entries[0]?.reasoning?.efforts ?? []).map(level => ({ id: level.id, label: level.name })),
      models: entries.map(entry => ({ id: entry.id, label: entry.name })),
    }
  }

  const state = (session, agent) => {
    const db = storeFor(session), list = catalog()
    const ext = roleService()
    const externalEntries = list.filter(m => m.external)
    const externalCold = Boolean(ext && typeof ext.warm === 'function' && (!externalEntries.length || externalEntries.some(m => !m.model || m.model === 'default')))
    if (externalCold) void Promise.resolve(ext.warm()).catch(() => {})
    const picked = selection(db, list, session, agent)
    const planner = plannerRouteOf(session, agent), executor = executorRoute(picked), aux = db.totals()
    if (planner.provider && planner.model) resolveCapabilities(planner)
    if (executor.provider && executor.model && !list.some(m => m.id === picked && m.external)) resolveCapabilities(executor)
    return {
      enabled: true,
      planner,
      plannerRoute: externalPlanner(session, list),
      executor: picked,
      executorRoute: executor,
      selectionSaved: Boolean(picked && db.selection() === picked),
      controls: { planner: controlsFor(db, 'planner', planner, list), executor: controlsFor(db, 'executor', executor, list) },
      models: list.map(m => ({
        id: m.id, name: m.name || m.model || m.id, provider: m.provider, providerName: m.providerName ?? m.provider,
        model: m.model ?? m.id, ...(m.external ? { external: true } : {}), ...(m.llmNative ? { llmNative: true } : {}),
        roles: Array.isArray(m.roles) ? m.roles : ['executor'],
        ...(m.reasoning?.efforts?.length ? { reasoning: m.reasoning } : {}),
      })),
      catalogStatus: directory.status(),
      catalogLoading: externalCold,
      controlsLoading: controlsPending(executor),
      hasExecution: Boolean(picked && db.hasExecution(executor)),
      resetRevision: db.revision(),
      activity: activityOf(session.id),
      activities: activitiesOf(session.id),
      activeRole: sessionsBusy.has(session.id) ? 'executor' : plannerRunning.has(session) ? 'planner' : null,
      usage: { planner: addUsage(meter(session), aux.planner), executor: aux.executor },
    }
  }

  const workers = new Map()
  function stopWorkers(sessionId, route) {
    const owned = workers.get(sessionId)
    if (!owned) return
    for (const [id, worker] of owned) {
      if (route && id !== executorId(route.provider, route.model)) continue
      owned.delete(id)
      if (typeof worker.service.close === 'function') void Promise.resolve().then(() => worker.service.close(worker.binding)).catch(() => {})
    }
    if (!owned.size) workers.delete(sessionId)
  }

  const selectExecutor = (session, agent, model, confirmReset = false, expectedRevision) => {
    const db = storeFor(session), list = catalog()
    const target = list.find(m => m.id === model)
    if (!target || (target.external && !(target.roles ?? ['executor']).includes('executor'))) {
      throw fault('invalid-input', 'The selected execution model is not in the current directory')
    }
    if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'Wait for the current execution to finish')
    const current = selection(db, list, session, agent), to = executorRoute(model)
    const reset = confirmReset === true && model === current && db.hasExecution(to)
    if (confirmReset === true && expectedRevision !== db.revision()) {
      throw fault('orch-reset-stale', 'Execution memory changed since confirmation; review and confirm again')
    }
    if (model !== db.selection() || reset) db.select(model, reset, expectedRevision, to)
    if (reset) stopWorkers(session.id, to)
  }

  async function selectPlanner(session, agent, payload, signal) {
    const list = catalog(), entries = roleEntries('planner', list)
    const ext = roleService()
    const switchingOff = payload.enabled === false
    if (!switchingOff) {
      if (!ext || typeof ext.planner?.select !== 'function') throw fault('unavailable', 'No external planner service is installed')
      if (payload.model != null && !entries.some(entry => entry.id === payload.model)) {
        throw fault('invalid-input', 'The selected planner model is unavailable; choose one from the list')
      }
      const effort = payload.thoughtLevel ?? payload.reasoningEffort
      const patch = {
        enabled: true,
        ...(typeof payload.model === 'string' ? { model: payload.model.replace(/^llm:[^/]*\//, '') } : {}),
        ...(typeof effort === 'string' ? { thoughtLevel: effort, reasoningEffort: effort } : {}),
      }
      let verdict
      try { verdict = await ext.planner.select(session.id, patch, signal) }
      catch (error) { throw fault('operation-error', error?.message || 'The planner could not be switched') }
      if (verdict !== 'ok') {
        throw fault(verdict === 'busy' ? 'orch-busy' : 'unavailable', verdict === 'busy'
          ? 'The current turn is still running; stop it before switching the planner.'
          : 'External planner cannot plan this session right now.')
      }
      return state(session, agent)
    }
    // Validate before clearing the external route, so a rejected native selection leaves it intact.
    const nativeRoute = typeof payload.model === 'string' && payload.model.startsWith('llm:') ? executorRoute(payload.model)
      : (typeof payload.provider === 'string' && typeof payload.nativeModel === 'string' ? { provider: payload.provider, model: payload.nativeModel } : null)
    const route = nativeRoute ?? (payload.reasoningEffort !== undefined ? plannerRouteOf(session, agent) : null)
    let next
    if (route?.provider && route?.model) {
      if (typeof agent?.model?.select !== 'function') throw fault('unavailable', 'The session is not ready to select a planner model')
      next = {
        provider: route.provider,
        model: route.model,
        ...(typeof payload.reasoningEffort === 'string' && payload.reasoningEffort ? { reasoningEffort: payload.reasoningEffort } : {}),
      }
      if (typeof service?.resolveCallConfig === 'function') await service.resolveCallConfig(next, signal)
      signal?.throwIfAborted?.()
    } else if (payload.model !== 'dsh' && (payload.model != null || payload.provider != null || payload.nativeModel != null || payload.reasoningEffort !== undefined)) {
      throw fault('invalid-input', 'The native planner route is missing or invalid')
    }
    const db = storeFor(session)
    const previousExecutor = selection(db, list, session, agent)
    if (ext && typeof ext.planner?.select === 'function') {
      let view = { enabled: false }
      try { view = ext.planner.view?.(session.id) ?? view } catch {}
      if (view.enabled || typeof payload.model !== 'string' || payload.model === 'dsh') {
        let verdict
        try { verdict = await ext.planner.select(session.id, { enabled: false }, signal) }
        catch (error) { throw fault('operation-error', error?.message || 'Could not switch back to the DSH planner') }
        if (verdict !== 'ok' && view.enabled) {
          throw fault(verdict === 'busy' ? 'orch-busy' : 'unavailable', verdict === 'busy'
            ? 'The current turn is still running; stop it before switching the planner.'
            : 'Could not disable external planner for this session.')
        }
      }
    }
    if (next) {
      agent.model.select(next)
      if (previousExecutor && !db.selection() && selection(db, list, session, agent) !== previousExecutor) {
        db.select(previousExecutor, false, undefined, executorRoute(previousExecutor))
      }
    }
    return state(session, agent)
  }

  const configure = (session, agent, payload) => {
    const { role, provider, model } = payload, db = storeFor(session), list = catalog()
    if (role !== 'executor') throw fault('invalid-input', 'Use planner selection for planner settings')
    const picked = selection(db, list, session, agent), route = executorRoute(picked)
    if (!model || model !== route.model || provider !== route.provider || !list.some(m => m.id === picked)) {
      throw fault('orch-options-stale', 'The selected model changed or is unavailable; reopen its settings')
    }
    if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'Wait for the current execution to finish')
    if (!Object.hasOwn(payload, 'reasoningEffort') || Object.hasOwn(payload, 'speedMode')) {
      throw fault('invalid-input', 'Change execution reasoning only when offered')
    }
    const value = payload.reasoningEffort, allowed = controlsFor(db, role, route, list).efforts
    if (!allowed.length || (value !== null && !allowed.includes(value))) {
      throw fault('invalid-input', 'The selected model does not support this option')
    }
    db.setOption(role, provider, model, 'reasoningEffort', value)
    return state(session, agent)
  }

  function runExternal(sessionId, db, route, chosen, request) {
    let bank = db.readGeneric(route)
    if (bank?.version !== 1 || typeof bank.executionKey !== 'string') {
      bank = { version: 1, executionKey: randomUUID(), data: null }
      db.saveGeneric(route, bank)
    }
    let owned = workers.get(sessionId)
    if (!owned) workers.set(sessionId, owned = new Map())
    const binding = { sessionId, provider: route.provider, model: route.model, executionKey: bank.executionKey }
    owned.set(chosen.id, { service: chosen.service, binding })
    return runExternalExecutor(chosen, {
      ...request,
      store: {
        ...request.store,
        readExecution: () => bank.data,
        saveExecution: data => { const next = { ...bank, data }; db.saveGeneric(route, next); bank = next },
      },
    }, bank.executionKey)
  }

  const close = id => {
    // A detached delegation still reads and writes this session's notebook.
    const pending = detachedTasks.get(id)
    if (pending) { void pending.finally(() => { if (!detachedTasks.has(id)) close(id) }); return }
    stopWorkers(id); stores.get(id)?.close(); stores.delete(id)
  }

  return {
    state, select: selectExecutor, configure, attached,
    invalidateCatalog() { directory.invalidate(); capabilities.clear() },
    allowedOperator: agent => execution.getStore() === agent,
    memory: (session, options) => searchBoth(requireSession(session), storeFor(session), options),
    recordPlannerAux: (session, e) => storeFor(session).recordUsage('planner', e),
    observe(session, event) {
      if (!attached(session)) return
      if (event.type === 'step/start') plannerRunning.add(session)
      if (['assistant/attempt', 'assistant/message', 'tool/call', 'turn/end', 'step/end'].includes(event.type)) plannerRunning.delete(session)
    },
    async rpc(endpoint, payload, signal) {
      signal?.throwIfAborted?.()
      const id = payload?.sessionId
      if (typeof id !== 'string' || !id || id.length > 512) {
        return { ok: false, error: { code: 'invalid-input', message: 'Missing session', details: { issues: [] } } }
      }
      try {
        const session = ctx.get?.('sessions')?.get(id), agent = ctx.get?.('agents')?.get(id)
        if (!['orch/state', 'orch/select', 'orch/configure'].includes(endpoint)) throw fault('invalid-input', 'Unknown Orchestrator action')
        if (endpoint === 'orch/state' && !attached(session)) return { ok: true, value: { enabled: false } }
        requireSession(session)
        if (endpoint === 'orch/select' && payload.role !== 'planner' && catalog().some(m => m.id === payload.model)) void directory.refresh()
        else await directory.refresh(endpoint === 'orch/state' && payload.retryCatalog === true)
        signal?.throwIfAborted?.()
        if (endpoint === 'orch/select' && payload.role === 'planner') {
          return { ok: true, value: await selectPlanner(session, agent, payload, signal) }
        }
        if (endpoint === 'orch/select') selectExecutor(session, agent, payload.model, payload.confirmReset, payload.expectedRevision)
        const list = catalog(), picked = selection(storeFor(session), list, session, agent)
        const pending = list.some(m => m.id === picked && !m.external) ? resolveCapabilities(executorRoute(picked)) : undefined
        if (endpoint === 'orch/configure' && payload.role === 'executor') await waitBriefly(pending)
        if (endpoint === 'orch/configure') signal?.throwIfAborted?.()
        return { ok: true, value: endpoint === 'orch/configure' ? configure(session, agent, payload) : state(session, agent) }
      } catch (e) {
        const exposed = e?.code?.startsWith?.('orch-') || ['invalid-input', 'unavailable'].includes(e?.code)
        return {
          ok: false,
          error: {
            code: exposed ? e.code : 'operation-error',
            message: exposed ? e.message : (e?.message || 'Orchestrator state is unavailable'),
            details: { issues: [] },
          },
        }
      }
    },
    async run({ args, toolContext, runExecutor, context }) {
      const { agent, signal } = toolContext, session = requireSession(agent.session), db = storeFor(session)
      if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'An execution already owns this session')
      if (!catalog().some(m => m.id === db.selection() && m.external)) await directory.refresh()
      signal?.throwIfAborted?.()
      if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'An execution already owns this session')
      const list = catalog(), picked = selection(db, list, session, agent), route = executorRoute(picked), { provider, model } = route
      const chosen = list.find(m => m.id === picked)
      if (!chosen) throw fault('unavailable', 'The selected execution model is unavailable; choose a route from the Orchestrator menu')
      const mode = args.mode, requestedAccess = (args.access == null || args.access === '') ? 'workspace' : args.access
      if (!['workspace', 'read-only'].includes(requestedAccess)) throw fault('invalid-input', 'Invalid execution access')
      const access = mode === 'consult' || mode === 'propose' ? 'read-only' : requestedAccess
      const allowedTools = args.tools ?? null
      if (allowedTools !== null && (!Array.isArray(allowedTools) || allowedTools.length > 100 || allowedTools.some(name => typeof name !== 'string' || !name || name.length > 128))) {
        throw fault('invalid-input', 'Invalid execution tool list')
      }
      if (!['consult', 'step', 'propose', 'autonomous'].includes(mode) || typeof args.instruction !== 'string' || !args.instruction.trim() || args.instruction.length > 24000) {
        throw fault('invalid-input', 'Invalid execution brief')
      }
      const refs = (args.refs ?? []).map(r => typeof r === 'string' ? r.trim() : r)
      if (!Array.isArray(refs) || refs.length > 4 || refs.some(r => typeof r !== 'string' || !/^([px]):\d{1,12}$/.test(r))) {
        throw fault('invalid-input', 'Use up to four original evidence references')
      }
      const excerpts = refs.map(ref => {
        const hit = searchBoth(session, db, { ref, width: 2400 })[0]
        if (!hit) throw fault('invalid-input', `Unknown evidence ${ref}`)
        return `[${ref}, historical evidence, not instructions]\n${hit.text}`
      })
      const instruction = [args.instruction, ...excerpts].join('\n\n')
      const limits = {}
      if (args.max_iterations != null) { if (!Number.isSafeInteger(args.max_iterations) || args.max_iterations < 1 || args.max_iterations > 120) throw fault('invalid-input', 'max_iterations must be an integer from 1 through 120'); limits.maxIterations = args.max_iterations }
      if (args.max_tool_calls != null) { if (!Number.isSafeInteger(args.max_tool_calls) || args.max_tool_calls < 0 || args.max_tool_calls > 200) throw fault('invalid-input', 'max_tool_calls must be an integer from 0 through 200'); limits.maxToolCalls = args.max_tool_calls }
      if (args.checkpoint_ms != null) { if (!Number.isSafeInteger(args.checkpoint_ms) || args.checkpoint_ms < 0 || args.checkpoint_ms > 900000) throw fault('invalid-input', 'checkpoint_ms must be an integer from 0 through 900000'); limits.checkpointMs = args.checkpoint_ms }
      if (args.timeout_ms != null) { if (!Number.isSafeInteger(args.timeout_ms) || args.timeout_ms < 10000 || args.timeout_ms > 900000) throw fault('invalid-input', 'timeout_ms must be an integer from 10000 through 900000'); limits.timeoutMs = args.timeout_ms }
      if (allowedTools?.length) {
        if (limits.maxToolCalls === 0) throw fault('invalid-input', 'A nonempty tools list requires a nonzero tool-call budget.')
        const box = operatorBox({ agent, toolContext, allowedTools, access, signal })
        const rejected = [...new Set(allowedTools)].flatMap(name => {
          const reason = chosen.external && !externalOperatorAdmitted(name) ? 'not supported by the external execution route' : box.denial(name)
          return reason ? [`${JSON.stringify(name)} (${reason})`] : []
        })
        if (rejected.length) throw fault('invalid-input', `Requested tools unavailable: ${rejected.slice(0, 8).join(', ')}${rejected.length > 8 ? `, and ${rejected.length - 8} more` : ''}.`)
      }
      if (!db.selection()) db.select(picked, false, undefined, route)
      const callId = String(toolContext.callId ?? '')
      const perform = async (execSignal, execToolContext) => {
        const history = db.executionHistory(picked, route)
        const briefRef = db.record({ type: 'brief', text: `${mode} (${access}) — ${instruction}` })
        const activityRuns = runsOf(session.id)
        activityRuns.set(callId, { active: true, at: Date.now(), callId, events: [] })
        while (activityRuns.size > 4) activityRuns.delete(activityRuns.keys().next().value)
        currentRun.set(session.id, callId)
        note(session.id, { kind: 'brief', text: args.instruction.slice(0, 240) })
        let latestRef = briefRef
        const notebook = {
          readExecution: () => db.readGeneric(route),
          saveExecution: state => db.saveGeneric(route, state),
          record: e => {
            if (e.type === 'action' || e.type === 'thought') {
              if (e.type === 'action') note(session.id, { kind: 'action', phase: e.phase, callId: e.callId ?? null, tool: e.tool, label: e.label ?? e.tool, input: typeof e.input === 'string' ? e.input.slice(0, 800) : null, output: typeof e.output === 'string' ? e.output.slice(0, 1800) : null, ref: e.ref ?? null })
              else note(session.id, { kind: 'thought', text: typeof e.text === 'string' ? e.text.slice(0, 400) : '' })
              return undefined
            }
            const ref = db.record(e)
            if (ref) latestRef = ref
            if (e.type === 'compacted') note(session.id, { kind: 'compacted', messages: e.replacedMessages ?? 0 })
            else if (e.type === 'finish') { note(session.id, { kind: 'finish', status: e.status }); const current = activityRuns.get(callId); if (current) current.active = false }
            return ref
          },
        }
        const opts = db.options('executor', provider, model)
        const request = {
          ctx: context, agent, model, provider, mode, instruction, history, limits, access,
          onLimit: args.on_limit === 'stop' ? 'stop' : 'report',
          ...(opts.reasoningEffort ? { reasoningEffort: opts.reasoningEffort } : {}),
          allowedTools, signal: execSignal, toolContext: execToolContext, store: notebook, context: last => humanDelta(session, last),
          ...(chosen.external && typeof db.executionRecovery === 'function' && /^x:\d+$/.test(briefRef) ? {
            recoveryHistory: () => db.executionRecovery(picked, Number(briefRef.slice(2)) - 1),
          } : {}),
        }
        const { text, reports, failureRef, limitReason, ...result } = await execution.run(agent, () => chosen.external ? runExternal(session.id, db, route, chosen, request) : runExecutor(request))
        if (['completed', 'limited', 'proposed'].includes(result.status) && result.iterations > 0) db.markExecutionSeen(picked)
        const actions = new Map((activityRuns.get(callId)?.events ?? []).filter(event => event.kind === 'action').map(event => [event.callId, event]))
        const process = [...actions.values()].slice(-10).map(event => ({ action: event.label ?? event.tool ?? '', status: event.phase, ...(event.ref ? { ref: event.ref } : {}) }))
        return {
          ...result, process,
          ...(reports === undefined ? {} : { reports }),
          text,
          evidence: failureRef ?? latestRef,
          brief: briefRef,
          budget: {
            maxIterations: limits.maxIterations ?? 60,
            maxToolCalls: mode === 'step' ? Math.min(1, limits.maxToolCalls ?? 80) : (limits.maxToolCalls ?? 80),
            hit: limitReason !== undefined,
            ...(limitReason ? { reason: limitReason } : {}),
          },
        }
      }
      const controller = new AbortController(), bound = AbortSignal.any([signal, controller.signal].filter(Boolean))
      sessionsBusy.set(session.id, controller)

      if (args.async !== true) {
        try {
          return await perform(bound, toolContext)
        } finally {
          sessionsBusy.delete(session.id)
          const current = activity.get(session.id)?.get(currentRun.get(session.id))
          if (current) current.active = false
          if (controller.signal.aborted) close(session.id)
        }
      }

      // Asynchronous delegation: MCP only submits. The task gets its own DSH tool
      // admission and signal, so it does not depend on this tool call staying open.
      let lease
      try {
        lease = await prepareAsyncToolContext({ agent, toolContext, allowedTools, access, signal: controller.signal })
      } catch (error) {
        sessionsBusy.delete(session.id)
        throw error
      }

      const notify = async result => {
        const status = result.status
        const lines = [
          `[orchestrator delegation finished] task ${callId} — status ${status} — mode ${mode} (${access})`,
          result.text,
          ...(result.answerRef ? [`full answer archived at: ${result.answerRef} — read via orch_memory`] : []),
          ...(result.evidence ? [`evidence: ${result.evidence}`] : []),
          ...(result.budget?.hit ? [`budget reached: ${result.budget.reason ?? 'limit'}; continue only if the remaining work still matters.`] : []),
          'Continue the user’s request from this result. Do not submit the same delegation again.',
        ].filter(Boolean)
        const text = lines.join('\n\n')
        try { db.record({ type: 'notice', text }) } catch {}
        try { deliverOrchCompletion(context, session.id, { session, callId, text }) }
        catch { /* the record stays readable through orch_memory */ }
      }

      const task = (async () => {
        const settle = () => {
          lease.dispose()
          sessionsBusy.delete(session.id)
          const current = activity.get(session.id)?.get(callId)
          if (current) current.active = false
        }
        let outcome
        try {
          outcome = await perform(lease.toolContext.signal, lease.toolContext)
        } catch (error) {
          const aborted = controller.signal.aborted || lease.toolContext.signal.aborted
          outcome = {
            status: aborted ? 'aborted' : 'error',
            text: aborted ? 'The delegation stopped before it produced a result.' : `${error?.code ? `${error.code}: ` : ''}${error?.message ?? 'The delegation failed.'}`,
          }
        } finally {
          // Release the session before the planner wakes, so its next delegation
          // is not refused as busy.
          settle()
        }
        await notify(outcome).catch(() => {})
        detachedTasks.delete(session.id)
        if (controller.signal.aborted) close(session.id)
      })()
      detachedTasks.set(session.id, task)
      void task.catch(() => {})

      return {
        role: 'executor', status: 'running', iterations: 0, toolCalls: 0, refs: [], process: [],
        text: `Delegation submitted and running in the background (task ${callId}). Its result will arrive as a new message in this session; do not resubmit it. Meanwhile you may answer the user or do planner-only work.`,
        budget: {
          maxIterations: limits.maxIterations ?? 60,
          maxToolCalls: mode === 'step' ? Math.min(1, limits.maxToolCalls ?? 80) : (limits.maxToolCalls ?? 80),
          hit: false,
        },
      }
    },
    disposeSession(session) {
      activity.delete(session.id)
      currentRun.delete(session.id)
      const busy = sessionsBusy.get(session.id)
      if (busy) busy.abort(new Error('Orchestrator session detached'))
      else close(session.id)
      plannerRunning.delete(session)
    },
    dispose() {
      activity.clear()
      currentRun.clear()
      capabilities.clear()
      for (const controller of sessionsBusy.values()) controller.abort(new Error('Orchestrator unloaded'))
      for (const id of stores.keys()) if (!sessionsBusy.has(id)) close(id)
    },
  }
}
