import { branchJournal } from './orch-fork.js'
import { recallTask } from './orch-memory.js'
import { setTags, trackRun, dispatchBoard, boardHint } from './orch-board.js'
import { backgroundAllowed, joinScope } from './orch-join.js'
import { mailbox } from './orch-mail.js'
import { createMembers } from './orch-members.js'
import { MAIN, MAX_TEAM, roster, memberOf, slotKey } from './orch-team.js'
import { buildCandidateQueue, classifyFailure, createPoolDefaults, healthRecord, normalizePool, validRole } from './orch-failover.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import { runNativeExecutor } from './orch-native.js'
import { DEFAULT_MAX_ITERATIONS, DEFAULT_MAX_TOOL_CALLS } from './orch-budget.js'
import { randomUUID } from 'node:crypto'
import { appendExternalExecutors, externalOperatorAdmitted, runExternalExecutor } from './orch-external.js'
import { deliverOrchCompletion } from './orch-async-delivery.js'
import { prepareAsyncToolContext } from './orch-async-tools.js'
import { operatorBox } from './orch-exec-tools.js'
import { addUsage, openOrchStore } from './orch-store.js'
import { createExecutorCatalog, executorId, executorRoute } from './orch-executor.js'
import { buildUsageSeries, createPlannerMeter, humanDelta, ORCH_PRESET, searchBoth } from './orch-memory.js'
import { normalizeSpeedMode, speedModesForRoute } from './orch-speed.js'
import { appendPolicyNotice, createPolicyDefaults, filterPlannerTools, normalizePolicyMode } from './orch-policy.js'
import { throwIfAborted } from './orch-abort.js'
import { captureWorkspaceSnapshot, diffWorkspaceSnapshots, undoWorkspaceCheckpoint } from './orch-snapshots.js'

const fault = (code, message) => Object.assign(new Error(message), { code })
export const OPERATORS = Object.freeze(['read', 'glob', 'grep', 'edit', 'write', 'bash', 'pwsh'])

/**
 * Pure generic Orch host: consumes native ctx.llm routes and any external
 * `orchExternalExecutors` provider without plugin-specific hardcoding.
 */
export function createOrchHost({ ctx, root, openStore = openOrchStore }) {
  const defaults = createPoolDefaults(root)
  const policyDefaults = createPolicyDefaults(root)
  const stores = new Map(), sessionsBusy = new Map(), plannerRunning = new WeakSet(), detachedTasks = new Map()
  const liveText = new Map(), chatErrors = new Map()
  const meter = createPlannerMeter(), execution = new AsyncLocalStorage()
  // Bound only for the lifetime of a native child. A selection belongs to a
  // delegation, not a route: a late pool success must not undo a manual pick.
  const liveChildren = new WeakMap(), manualPicks = new WeakMap(), pendingPlanner = new WeakMap()
  const sameRoute = (a, b) => a?.provider === b?.provider && a?.model === b?.model
  function applyPick(child, pick) {
    if (!child || !pick?.selection) return false
    try { child.model.select(pick.selection); return true }
    catch { return false } // Disposed or closing: persisted route applies at the next delegation.
  }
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

  const attached = s => s && (ctx.get?.('agentPresets')?.presetForSession?.(s) ?? s.header?.agentPreset) === ORCH_PRESET
  const requireSession = s => { if (!attached(s)) throw fault('unavailable', 'This session is not using Orchestrator'); return s }
  const storeFor = session => {
    requireSession(session)
    return open(session.id)
  }
  function open(id) {
    let db = stores.get(id)
    if (!db) { db = openStore(root,id); stores.set(id,db) }
    return db
  }

  const branches=branchJournal({ctx,root,open,attached})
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
    if (!provider || !model) return { provider: null, model: null, efforts: [], effortNames: {}, reasoningEffort: null, defaultEffort: null, speedModes: [], speedMode: null }
    const entry = list?.find(m => m.id === executorId(provider, model))
    const reasoning = entry?.external ? entry.reasoning : capability(route)?.reasoning
    const levels = Array.isArray(reasoning?.efforts) ? reasoning.efforts.filter(level => typeof level?.id === 'string') : []
    const efforts = [...new Set(levels.map(level => level.id))]
    const effortNames = Object.fromEntries(efforts.map(id => [id, levels.find(level => level.id === id)?.name || id]))
    const savedOptions = db.options(role, provider, model)
    const saved = role === 'executor' ? savedOptions.reasoningEffort : (route.reasoningEffort ?? null)
    const defaultEffort = typeof reasoning?.defaultEffort === 'string' && efforts.includes(reasoning.defaultEffort) ? reasoning.defaultEffort : null
    const speedModes = speedModesForRoute(provider, model, entry?.external === true)
    const savedSpeed = normalizeSpeedMode(savedOptions.speedMode)
    return {
      provider, model, efforts, effortNames,
      reasoningEffort: saved && efforts.includes(saved) ? saved : null,
      defaultEffort,
      speedModes,
      speedMode: savedSpeed && speedModes.includes(savedSpeed) ? savedSpeed : null,
    }
  }

  const plannerRouteOf = (session, agent) => {
    const current = agent?.model?.current?.() ?? agent?.options ?? session.requestHeader?.()?.config
    if (current?.provider && current?.model) {
      return { provider: current.provider, model: current.model, ...(current.reasoningEffort ? { reasoningEffort: current.reasoningEffort } : {}) }
    }
    return { provider: null, model: null }
  }

  const canUseAsExecutor = entry => Boolean(entry && (!entry.external || (entry.roles ?? ['executor']).includes('executor')))
  const selection = (db, list, session, agent) => {
    const pool = executorPool(session)
    const saved = db.selection()
    const planner = plannerRouteOf(session, agent)
    const preferred = planner.provider && planner.model ? executorId(planner.provider, planner.model) : null
    const usable = id => Boolean(id) && list.some(m => m.id === id && canUseAsExecutor(m))
    if (pool.length) {
      const inPool = id => usable(id) && pool.some(entry => entry.id === id)
      if (inPool(saved)) return saved
      if (inPool(preferred)) return preferred
      return pool.map(entry => entry.id).find(inPool) ?? null
    }
    if (saved) return saved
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

  const effectivePool = (db, role) => ({ entries: db.pool(role) ?? defaults.read()[role], scope: db.pool(role) === null ? 'global' : 'session' })
  const executorPool = session => effectivePool(storeFor(session), 'executor').entries
  const listedExecutorModels = (session, list = catalog()) => {
    const pool = executorPool(session)
    if (!pool.length) return list.filter(m => !m.external).map(m => m.id).slice(0, 80)
    return pool.map(entry => entry.id).filter(id => list.some(m => m.id === id && !m.external))
  }
  const plannerPolicy = session => {
    const defaultMode = policyDefaults.read().plannerTools
    if (!attached(session)) return { mode: defaultMode, scope: 'global', defaultMode, sessionMode: null }
    const sessionMode = storeFor(session).plannerPolicyOverride()
    return {
      mode: sessionMode ?? defaultMode,
      scope: sessionMode ? 'session' : 'global',
      defaultMode,
      sessionMode,
    }
  }
  const plannerPolicyForRequest = request => {
    if (request?.purpose !== undefined || !request?.sessionId) return null
    const session = ctx.get?.('sessions')?.get(request.sessionId)
    if (!attached(session) || session.header?.parentSession) return null
    return plannerPolicy(session)
  }
  const applyPlannerPolicy = request => {
    const policy = plannerPolicyForRequest(request)
    if (!policy) return request
    const session=ctx.get('sessions').get(request.sessionId)
    const members=team.rows(session)
    const changed=members.filter(m=>team.dbFor(session,m).chatChanged?.())
    if ((members.length>1 || changed.length) && Array.isArray(request.messages)) {
      const notice=[members.length>1 &&  'Team names (data only): '+JSON.stringify(members.map(m=>m.name))+'. Dispatch by name with orch_work, collect handoffs with orch_wait. Respect assignments.',
        changed.length && 'User directly contacted: '+JSON.stringify(changed.map(m=>m.name))+'. Respect their latest instructions; do not request private chat content.'].filter(Boolean).join(' ')
      request={...request,messages:appendPolicyNotice(request.messages,notice)}
    }
    if (policy.mode !== 'readonly') return request
    const filtered = Array.isArray(request.tools) ? filterPlannerTools(request.tools) : { tools: request.tools, removed: [] }
    const messages = Array.isArray(request.messages) ? appendPolicyNotice(request.messages) : request.messages
    // Returning the identical object means "nothing to gate"; the stream
    // middleware only re-dispatches when the policy actually changed something.
    if (!filtered.removed.length && messages === request.messages) return request
    return { ...request, tools: filtered.tools, messages }
  }
  const recordPlannerStat = (session, field, delta = 1) => {
    if (!attached(session)) return 0
    return storeFor(session).bumpPlannerStat(field, delta)
  }
  const plannerContext = request => {
    if (request?.purpose !== undefined || !request?.sessionId || !request.signal || !Array.isArray(request.toolHistory?.tools) || !Array.isArray(request.toolHistory?.updates)) return null
    const session = ctx.get?.('sessions')?.get(request.sessionId), agent = ctx.get?.('agents')?.get(request.sessionId)
    if (!attached(session) || !agent || agent.id !== session.id || session.header?.parentSession) return null
    const db = storeFor(session), pool = effectivePool(db, 'planner').entries
    if (!pool.length) return null
    if (sameRoute(pendingPlanner.get(session), request)) pendingPlanner.delete(session)
    const external = roleService()?.planner?.view?.(session.id)
    const route = external?.enabled && external.model ? { provider: catalog().find(m => m.external && m.model === external.model)?.provider, model: external.model } : request.provider && request.model ? request : plannerRouteOf(session, agent)
    return { session, agent, db, pool, activeId: route.provider && route.model ? executorId(route.provider, route.model) : null, catalog: catalog() }
  }
  const plannerSpeedMode = request => {
    if (request?.purpose !== undefined || !request?.sessionId || !request?.provider || !request?.model) return null
    const session = ctx.get?.('sessions')?.get(request.sessionId)
    if (!attached(session) || session.header?.parentSession) return null
    const speedModes = speedModesForRoute(request.provider, request.model, false)
    if (!speedModes.length) return null
    const saved = normalizeSpeedMode(storeFor(session).options('planner', request.provider, request.model).speedMode)
    return saved && speedModes.includes(saved) ? { route: { provider: request.provider, model: request.model }, speedMode: saved } : null
  }
  async function syncPlanner(session, agent, candidate, list = catalog()) {
    const route = executorRoute(candidate.id), external = list.find(m => m.id === candidate.id && m.external)
    if (pendingPlanner.has(session)) return
    const planner = roleService()?.planner
    const effort = candidate.reasoningEffort
    if (external) {
      if (typeof planner?.syncRoute !== 'function') throw fault('unavailable', 'External planner does not support pool routing')
      await planner.syncRoute(session.id, { enabled: true, model: route.model, ...(effort ? { reasoningEffort: effort } : {}) })
    } else {
      if (typeof agent?.model?.select !== 'function') throw fault('unavailable', 'Native planner selection is unavailable')
      await planner?.syncRoute?.(session.id, { enabled: false })
      if (!pendingPlanner.has(session)) agent.model.select({ ...route, ...(effort ? { reasoningEffort: effort } : {}) })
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
    const executors=team.list(session,agent)
    if (planner.provider && planner.model) resolveCapabilities(planner)
    if (executor.provider && executor.model && !list.some(m => m.id === picked && m.external)) resolveCapabilities(executor)
    return {
      enabled: true, childId: db.childSessionId?.(), executors,
      pools: { planner: effectivePool(db, 'planner'), executor: effectivePool(db, 'executor') },
      globalPools: defaults.read(),
      routeHealth: { planner: db.routeHealth('planner'), executor: db.routeHealth('executor') },
      failover: { planner: db.failover('planner'), executor: db.failover('executor') },
      planner,
      plannerRoute: externalPlanner(session, list),
      executor: picked,
      executorRoute: executor,
      executorSwitch: manualPicks.get(sessionsBusy.get(session.id))?.boundary ?? null,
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
      activeRole: executors.some(m=>m.busy) ? 'executor' : plannerRunning.has(session) ? 'planner' : null,
      usage: { planner: addUsage(meter(session), aux.planner), executor: executors.slice(1).reduce((total,m)=>addUsage(total,m.usage),aux.executor) },
      usageSeries: buildUsageSeries(meter.series(session), [...db.usageSeries(), ...executors.slice(1).flatMap(m => team.dbFor(session, m).usageSeries().filter(p => p.role === 'executor'))]),
      plannerPolicy: plannerPolicy(session),
      toolStats: db.plannerStats(),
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

  const selectExecutor = (session, agent, model, confirmReset = false, expectedRevision, member = {id:MAIN}) => {
    const db = team.dbFor(session,member), list = catalog()
    const target = list.find(m => m.id === model)
    if (!target || (target.external && !(target.roles ?? ['executor']).includes('executor'))) {
      throw fault('invalid-input', 'The selected execution model is not in the current directory')
    }
    const pool = executorPool(session)
    if (pool.length && !pool.some(entry => entry.id === model)) {
      throw fault('invalid-input', 'The selected execution model is not in the executor pool')
    }
    const controller = sessionsBusy.get(team.key(session,member))
    if (controller && confirmReset) throw fault('orch-busy', 'Wait for the current execution to finish')
    const current = selection(db, list, session, agent), to = executorRoute(model)
    const reset = confirmReset === true && model === current && db.hasExecution(to)
    if (confirmReset === true && expectedRevision !== db.revision()) {
      throw fault('orch-reset-stale', 'Execution memory changed since confirmation; review and confirm again')
    }
    if (model !== db.selection() || reset) db.select(model, reset, expectedRevision, to)
    db.clearRouteHealth('executor', model)
    if (controller && !controller.signal.aborted) {
      const { reasoningEffort } = db.options('executor', to.provider, to.model)
      const pick = { selection: target.external ? null : { ...to, ...(reasoningEffort ? { reasoningEffort } : {}) } }
      pick.boundary = applyPick(liveChildren.get(controller), pick) ? 'step' : 'delegation'
      manualPicks.set(controller, pick)
    }
    if (reset) { db.bumpRouteEpoch(to); stopWorkers(session.id, to) }
  }

  const team = createMembers({storeFor,open,catalog,selection,executorPool,busy:sessionsBusy,select:selectExecutor,controlsFor,release:key=>close(key)})
  const mailJobs=new Map(), mail=mailbox(team,mailJobs)
  let disposed=false
  const steering=new WeakMap()
  const join=joinScope({mail,team,storeFor,busy:sessionsBusy,pending:mailJobs,steering,
    live:agent=>!disposed && !agent.session.header?.parentSession && ctx.get?.('agents')?.get(agent.session.id)===agent && attached(agent.session),
    armed:agent=>{
      const goal=ctx.get?.('goals')?.get(agent)
      return goal?.phase==='active' && goal.activation==='armed'
    },
  })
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
      storeFor(session).clearRouteHealth('planner', payload.model)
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
      throwIfAborted(signal)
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
      if (agent.status && agent.status !== 'idle') pendingPlanner.set(session, next)
      db.clearRouteHealth('planner', executorId(next.provider, next.model))
      if (previousExecutor && !db.selection() && selection(db, list, session, agent) !== previousExecutor) {
        db.select(previousExecutor, false, undefined, executorRoute(previousExecutor))
      }
    }
    return state(session, agent)
  }

  const configure = (session, agent, payload) => {
    const { role, provider, model } = payload, db = storeFor(session), list = catalog()
    if (!validRole(role)) throw fault('invalid-input', 'Expected planner or executor role')
    const hasEffort = Object.hasOwn(payload, 'reasoningEffort')
    const hasSpeed = Object.hasOwn(payload, 'speedMode')
    if (hasEffort === hasSpeed) {
      throw fault('invalid-input', 'Change exactly one supported model option at a time')
    }
    if (role === 'planner') {
      if (!hasSpeed) throw fault('invalid-input', 'Use planner selection for planner reasoning settings')
      const extPlanner = externalPlanner(session, list)
      const current = plannerRouteOf(session, agent)
      if (extPlanner?.enabled || !model || model !== current.model || provider !== current.provider) {
        throw fault('orch-options-stale', 'The selected model changed or is unavailable; reopen its settings')
      }
      if (sessionsBusy.has(session.id) || (agent?.status && agent.status !== 'idle')) {
        throw fault('orch-busy', 'Wait for the current turn to finish')
      }
      const normalized = normalizeSpeedMode(payload.speedMode)
      const allowed = controlsFor(db, 'planner', current, list).speedModes
      if (normalized === undefined || !allowed.length || (normalized !== null && !allowed.includes(normalized))) {
        throw fault('invalid-input', 'The selected model does not support this speed mode')
      }
      db.setOption('planner', provider, model, 'speedMode', normalized)
      return state(session, agent)
    }
    const picked = selection(db, list, session, agent), route = executorRoute(picked)
    if (!model || model !== route.model || provider !== route.provider || !list.some(m => m.id === picked)) {
      throw fault('orch-options-stale', 'The selected model changed or is unavailable; reopen its settings')
    }
    if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'Wait for the current execution to finish')
    const controls = controlsFor(db, role, route, list)
    if (hasSpeed) {
      const normalized = normalizeSpeedMode(payload.speedMode)
      if (normalized === undefined || !controls.speedModes.length || (normalized !== null && !controls.speedModes.includes(normalized))) {
        throw fault('invalid-input', 'The selected model does not support this speed mode')
      }
      db.setOption(role, provider, model, 'speedMode', normalized)
      return state(session, agent)
    }
    const value = payload.reasoningEffort, allowed = controls.efforts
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
    const pending = detachedTasks.get(id) ?? mailJobs.get(id)
    if (pending) { void pending.finally(() => { if (!detachedTasks.has(id)) close(id) }); return }
    stopWorkers(id); stores.get(id)?.close(); stores.delete(id)
  }

  return {
    close,
    state, select: selectExecutor, configure, attached, plannerContext, plannerSpeedMode,
    plannerPolicy, plannerPolicyForRequest, applyPlannerPolicy, recordPlannerStat,
    managesPlanner: request => Boolean(plannerContext(request)),
    syncPlanner,
    externalPlannerService: () => roleService()?.planner,
    plannerCatalog: async () => { await directory.refresh(); return catalog() },
    invalidateCatalog() { directory.invalidate(); capabilities.clear() },
    allowedOperator: agent => execution.getStore() === agent,
    memory: (session, options, target) => searchBoth(requireSession(session), team.dbFor(session,memberOf(storeFor(session),target)), options),
    taskMemory(session,args) {
      requireSession(session)
      if(session.header?.parentSession || !['load','recent','search','read'].includes(args.action)) throw fault('invalid-input','Read-only planner access only.')
      const member=memberOf(storeFor(session),args.executor)
      const db=team.dbFor(session,member)
      if(args.action!=='load') return recallTask(db,args)
      const child=db.childSessionId()
      // Never fall back to the child's private or pre-upgrade notebook.
      return child ? this.context.scope(child,'task').execute({action:'memory'}) : {ok:true,note:''}
    },
    wait(agent,mode,signal,callId,executor,timeoutMs,control) { return join.wait(requireSession(agent.session),mode,signal,callId,executor,timeoutMs,agent,control) },
    handoffs:join,
    stopping(payload) {
      const session=payload.agent.session
      if (attached(session) && !session.header?.parentSession) return join.stopping(payload)
    },
    async manage(agent,args) {
      const session=requireSession(agent.session)
      if (['rename','remove','restore'].includes(args.action)) return team.manageEdit(session,agent,args)
      if (args.action==='list' && args.archived===true) {
        const {retired=[],archived=[]}=storeFor(session).team()??{}
        return {archived:retired.map(({id,name,retiredAt})=>({id,name,retiredAt})),legacyWithoutMetadata:archived.length-retired.length}
      }
      if (args.action==='tag') return {updated:setTags(storeFor(session),args.executors)}
      await directory.refresh()
      if (args.action==='create') team.add(session,agent,args.executors,args.group!==false)
      else if (args.action!=='list') throw fault('invalid-input','Expected list, create, tag, rename, remove or restore')
      const now=Date.now()
      return { max:MAX_TEAM,executors:team.list(session,agent).map(member=>{
        const {name,duty,selection,busy,intervened,unread,tags,status,task,startedAt,finishedAt}=member
        const end=finishedAt ?? (busy ? now : undefined)
        const progress=startedAt && end ? {elapsed_ms:Math.max(0,end-startedAt),...team.dbFor(session,member).activity?.progress?.()} : undefined
        return {name,duty,model:selection,busy,intervened,unread,tags,status,task,progress,main:member.id===MAIN}
      }),
        models:listedExecutorModels(session) }
    },
    recordPlannerAux: (session, e) => storeFor(session).recordUsage('planner', e),
    whenDetachedIdle(id) { return detachedTasks.get(id) ?? Promise.resolve() },
    chatDelta(id, delta) {
      if (delta) liveText.set(id, ((liveText.get(id) ?? '') + delta).slice(-64000))
    },
    ensureBranch(session) {return branches.ensure(session,this.context)},
    observe(session, event) {
      branches.observe(session,event)
      if (event.type === 'assistant/message') liveText.delete(session.id)
      if (!attached(session)) return
      join.observe(session,event)
      if (event.type === 'tool/result') mail.acknowledge(session,event.data.message)
      if (event.type === 'step/start') plannerRunning.add(session)
      if (event.type === 'turn/end') pendingPlanner.delete(session)
      if (['assistant/attempt', 'assistant/message', 'tool/call', 'turn/end', 'step/end'].includes(event.type)) plannerRunning.delete(session)
    },
    async rpc(endpoint, payload, signal) {
      throwIfAborted(signal)
      const id = payload?.sessionId
      if (typeof id !== 'string' || !id || id.length > 512) {
        return { ok: false, error: { code: 'invalid-input', message: 'Missing session', details: { issues: [] } } }
      }
      try {
        const session = ctx.get?.('sessions')?.get(id), agent = ctx.get?.('agents')?.get(id)
        if(session?.inheritedEventCount) await this.ensureBranch(session)
        if (endpoint === 'orch/board') {
          if (!attached(session)) return {ok:true,value:{enabled:false,executors:[]}}
          const main=storeFor(session)
          if (payload.action==='timeline') {
            const {before,executor}=payload
            if (before!==undefined && (!Number.isSafeInteger(before)||before<1)) throw fault('invalid-input','Invalid timeline cursor')
            const slot=executor===undefined ? undefined : memberOf(main,executor).id
            return {ok:true,value:main.timeline(slot,before)}
          }
          return {ok:true,value:{enabled:true,executors:team.list(session,agent,true),version:main.timelineVersion()}}
        }
        if (endpoint === 'orch/team') {
          requireSession(session)
          await directory.refresh()
          if (['select','add'].includes(payload.action) && payload.reasoningEffort) {
            const picked=payload.model || selection(storeFor(session),catalog(),session,agent)
            await resolveCapabilities(executorRoute(picked))
          }
          team.edit(session,agent,payload)
          return {ok:true,value:state(session,agent)}
        }
        if (endpoint === 'orch/chat') {
          requireSession(session)
          const main = storeFor(session)
          const { childId, action, before, text } = payload
          if (!childId || typeof childId !== 'string' || childId.length > 512) throw fault('invalid-input', 'Invalid executor session')
          const member = team.owner(session,childId)
          const current = !!member, db = member ? team.dbFor(session,member) : main
          const key = member ? team.key(session,member) : id
          if (['history','open','status'].includes(action)) {
            if (!current && ![...roster(main).map(m=>m.id),...(main.team()?.archived??[])].some(slot=>open(slotKey(id,slot)).activity.ownsChild(childId))) throw fault('invalid-input', 'Unknown executor session')
            if (action === 'status') return {ok:true,value:{busy:current && sessionsBusy.has(key),archived:!current,name:member?.name,model:current ? executorRoute(selection(db, catalog(), session, agent)).model : undefined,error:chatErrors.get(childId)}}
            if (action === 'open') {
              const { executorAddress } = await import('./orch-address.js')
              return {ok:true,value:await executorAddress(ctx,id,childId,member?.name,signal)}
            }
            const { chatHistory } = await import('./orch-chat-history.js')
            const page = await chatHistory(ctx, id, childId, before, current && main.branchReady?.())
            return { ok:true, value:{ ...page, busy:current && sessionsBusy.has(key), live:liveText.get(childId),
              error:chatErrors.get(childId), archived:!current, model:current ? executorRoute(selection(db, catalog(), session, agent)).model : undefined } }
          }
          if (!current || !agent) throw fault('unavailable', 'This executor is no longer attached.')
          if (action === 'stop') {
            sessionsBusy.get(key)?.abort(new Error('Stopped by user'))
            return { ok:true, value:{busy:sessionsBusy.has(key)} }
          }
          if (action !== 'send' || typeof text !== 'string' || !text.trim() || text.length > 64000) throw fault('invalid-input', 'Expected 1–64000 characters')
          if (sessionsBusy.has(key)) throw fault('orch-busy', 'Executor busy. Wait or stop it first.')
          const picked = selection(db, catalog(), session, agent)
          const route = executorRoute(picked)
          if (!route.provider || !route.model || !catalog().some(e => e.id === picked && !e.external)) throw fault('unavailable', 'Select a native executor model.')
          const controller = new AbortController()
          const toolContext = { agent, toolStep:ToolStep.capture(agent.ctx.tools, agent), signal:controller.signal }
          sessionsBusy.set(key, controller)
          chatErrors.delete(childId)
          const request = {
            ...route, ...db.options('executor', route.provider, route.model), agent, ctx:agent.ctx, signal:controller.signal,
            direct:true, access:'workspace', instruction:text, toolContext,
            store:{ getChild:()=>childId, record:e=>{ if (e.type === 'usage') db.record(e) } },
            bindExecutor(child) { liveChildren.set(controller,child); return ()=>liveChildren.delete(controller) },
          }
          db.markChat()
          const task = execution.run(agent, () => runNativeExecutor(request)).then(result=>{
            if (result.status !== 'completed') throw new Error(result.text)
          }).catch(err=>{
            if (!controller.signal.aborted) {
              if (chatErrors.size >= 64) chatErrors.delete(chatErrors.keys().next().value)
              chatErrors.set(childId, String(err.message || err).slice(0,500))
            }
          }).finally(()=>{
            liveText.delete(childId)
            sessionsBusy.delete(key)
            detachedTasks.delete(key)
          })
          detachedTasks.set(key,task)
          return {ok:true,value:{busy:true}}
        }
        if (endpoint === 'orch/activity') {
          const slot = typeof payload.callId==='string' && storeFor(session).activityOwner?.(payload.callId)
          return { ok: true, value: await (slot ? open(slotKey(id,slot)) : storeFor(session)).activity.read(payload, signal) }
        }
        if (!['orch/state', 'orch/select', 'orch/configure', 'orch/pools', 'orch/policy'].includes(endpoint)) throw fault('invalid-input', 'Unknown Orchestrator action')
        if (endpoint === 'orch/state' && !attached(session)) return { ok: true, value: { enabled: false } }
        requireSession(session)
        if (endpoint === 'orch/policy') {
          const scope = payload.scope === 'global' ? 'global' : 'session'
          const mode = normalizePolicyMode(payload.mode)
          if (mode === undefined) throw fault('invalid-input', 'Expected readonly, full, or null')
          if (scope === 'global') {
            if (mode !== 'readonly' && mode !== 'full') throw fault('invalid-input', 'Global policy must be readonly or full')
            policyDefaults.save(mode)
          } else {
            storeFor(session).setPlannerPolicyOverride(mode)
          }
          return { ok: true, value: state(session, agent) }
        }
        if (endpoint === 'orch/pools') {
          const db = storeFor(session), role = payload.role
          if (!validRole(role)) throw fault('invalid-input', 'Expected planner or executor role')
          if (sessionsBusy.has(id) || (role === 'planner' && agent?.status && agent.status !== 'idle')) throw fault('orch-busy', 'Wait for this role to finish')
          if (payload.action === 'save') {
            if (!['global', 'session'].includes(payload.scope) || (payload.entries !== null && !Array.isArray(payload.entries))) throw fault('invalid-input', 'Expected scope and pool entries')
            if (payload.scope === 'global') {
              if (payload.entries === null) throw fault('invalid-input', 'Global pools must be arrays')
              defaults.save(role, payload.entries)
            } else db.setPool(role, payload.entries)
          } else if (payload.action === 'reset-health') {
            if (payload.id !== undefined && (typeof payload.id !== 'string' || !payload.id)) throw fault('invalid-input', 'Invalid route id')
            db.clearRouteHealth(role, payload.id)
            if (payload.restorePrimary === true) {
              await directory.refresh()
              throwIfAborted(signal)
              const primary = effectivePool(db, role).entries[0]
              if (primary) {
                db.clearRouteHealth(role, primary.id)
                if (role === 'planner') await syncPlanner(session, agent, primary)
                else selectExecutor(session, agent, primary.id)
              }
            }
          } else throw fault('invalid-input', 'Unknown pool action')
          return { ok: true, value: state(session, agent) }
        }
        if (endpoint === 'orch/undo') {
          if (sessionsBusy.has(session.id)) throw fault('orch-busy', 'An execution already owns this session')
          const db = storeFor(session)
          if (payload?.action === 'list') {
            return { ok: true, value: { checkpoints: db.checkpoints?.() ?? [] } }
          }
          const cpKey = typeof payload?.checkpoint === 'string' && payload.checkpoint.trim() ? payload.checkpoint.trim() : 'latest'
          const cp = db.getCheckpoint?.(cpKey) ?? null
          if (!cp) throw fault('invalid-input', cpKey === 'latest' ? 'No recorded workspace checkpoint to undo' : `Unknown checkpoint ${cpKey}`)
          const undoCtrl = new AbortController()
          sessionsBusy.set(session.id, undoCtrl)
          try {
            const outcome = await undoWorkspaceCheckpoint({
              stateRoot: root,
              checkpoint: cp,
              force: payload?.force === true,
              dryRun: payload?.dryRun === true,
            })
            if (outcome.status === 'reverted') {
              db.record({ type: 'undo', text: outcome.text })
              db.addWorkspaceNote?.(`[workspace note] ${outcome.text} Re-inspect reverted files before editing them.`)
            }
            return { ok: true, value: outcome }
          } finally {
            sessionsBusy.delete(session.id)
          }
        }
        if (endpoint === 'orch/select' && payload.role !== 'planner' && catalog().some(m => m.id === payload.model)) void directory.refresh()
        else await directory.refresh(endpoint === 'orch/state' && payload.retryCatalog === true)
        throwIfAborted(signal)
        if (endpoint === 'orch/select' && payload.role === 'planner') {
          return { ok: true, value: await selectPlanner(session, agent, payload, signal) }
        }
        if (endpoint === 'orch/select') selectExecutor(session, agent, payload.model, payload.confirmReset, payload.expectedRevision)
        const list = catalog(), picked = selection(storeFor(session), list, session, agent)
        const pending = list.some(m => m.id === picked && !m.external) ? resolveCapabilities(executorRoute(picked)) : undefined
        if (endpoint === 'orch/configure' && payload.role === 'executor') await waitBriefly(pending)
        if (endpoint === 'orch/configure') throwIfAborted(signal)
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
      const { agent, signal } = toolContext, session = requireSession(agent.session), main = storeFor(session)
      const member = memberOf(main,args.executor), db = team.dbFor(session,member), key = team.key(session,member)
      const multi = roster(main).length > 1
      if (sessionsBusy.has(key)) throw fault('orch-busy', mailJobs.has(key)
        ? 'Already delegated. Use orch_wait mode steer with executor and instruction to update it, or cancel to stop it. Do not resubmit.'
        : 'An execution already owns this session')
      if (args.mode === 'undo') {
        const cpKey = typeof args.checkpoint === 'string' && args.checkpoint.trim() ? args.checkpoint.trim() : 'latest'
        const cp = db.getCheckpoint?.(cpKey) ?? null
        if (!cp) {
          return {
            role: 'executor',
            status: 'noop',
            text: cpKey === 'latest'
              ? 'No recorded workspace checkpoint to undo in this session.'
              : `Unknown workspace checkpoint "${cpKey}".`,
          }
        }
        const undoCtrl = new AbortController()
        sessionsBusy.set(key, undoCtrl)
        try {
          const outcome = await undoWorkspaceCheckpoint({
            stateRoot: root,
            checkpoint: cp,
            force: args.undo_force === true,
            dryRun: false,
          })
          let ref
          if (outcome.status === 'reverted') {
            ref = db.record({ type: 'undo', text: outcome.text })
            db.addWorkspaceNote?.(`[workspace note] ${outcome.text} Re-inspect reverted files before editing them.`)
          }
          return { role: 'executor', ...outcome, ...(ref ? { evidence: ref } : {}) }
        } finally {
          sessionsBusy.delete(key)
        }
      }
      if (!catalog().some(m => m.id === db.selection() && m.external)) await directory.refresh()
      throwIfAborted(signal)
      if (sessionsBusy.has(key)) throw fault('orch-busy', 'An execution already owns this session')
      const inbox=mail.status(db,key)
      if (inbox && !inbox.read) throw fault('orch-busy','Collect prior work using orch_wait first.')
      if (memberOf(main,member.id).name!==member.name || multi !== (roster(main).length>1)) throw fault('orch-busy','Team changed. Refresh the roster.')
      const list = catalog(), picked = selection(db, list, session, agent), route = executorRoute(picked), { provider, model } = route
      const chosen = list.find(m => m.id === picked)
      const pooled = executorPool(session)
      const hasPool = pooled.length > 0
      if (hasPool && (!picked || !pooled.some(entry => entry.id === picked))) {
        throw fault('unavailable', 'No available model from the configured executor pool; check the executor pool and provider catalog.')
      }
      if (multi && chosen?.external) throw fault('unavailable','Select a native executor model for parallel work.')
      if (!chosen && !hasPool) throw fault('unavailable', 'The selected execution model is unavailable; choose a route from the Orchestrator menu')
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
      const background=multi && args.teamDispatch && args.background===true
      const ephemeral = args?.ephemeral === true
      if (background && !backgroundAllowed(session)) throw fault('invalid-input','Background requires an explicit current user request starting with 请在后台运行 or Run in the background. Otherwise dispatch normally.')
      const board=dispatchBoard(args)
      const wsNotes = db.consumeWorkspaceNotes?.() ?? []
      const instruction = [...wsNotes, args.instruction, ...excerpts].join('\n\n')
      const limits = {}
      if (args.max_iterations != null) { if (!Number.isSafeInteger(args.max_iterations) || args.max_iterations < 1 || args.max_iterations > 120) throw fault('invalid-input', 'max_iterations must be an integer from 1 through 120'); limits.maxIterations = args.max_iterations }
      if (args.max_tool_calls != null) { if (!Number.isSafeInteger(args.max_tool_calls) || args.max_tool_calls < 0 || args.max_tool_calls > 200) throw fault('invalid-input', 'max_tool_calls must be an integer from 0 through 200'); limits.maxToolCalls = args.max_tool_calls }
      if (args.checkpoint_ms != null) { if (!Number.isSafeInteger(args.checkpoint_ms) || args.checkpoint_ms < 0 || args.checkpoint_ms > 900000) throw fault('invalid-input', 'checkpoint_ms must be an integer from 0 through 900000'); limits.checkpointMs = args.checkpoint_ms }
      if (args.timeout_ms != null) { if (!Number.isSafeInteger(args.timeout_ms) || args.timeout_ms < 10000 || args.timeout_ms > 900000) throw fault('invalid-input', 'timeout_ms must be an integer from 10000 through 900000'); limits.timeoutMs = args.timeout_ms }
      if (allowedTools?.length && !hasPool) {
        if (limits.maxToolCalls === 0) throw fault('invalid-input', 'A nonempty tools list requires a nonzero tool-call budget.')
        const box = operatorBox({ agent, toolContext, allowedTools, access, mode, signal })
        const rejected = [...new Set(allowedTools)].flatMap(name => {
          const reason = chosen.external && !externalOperatorAdmitted(name) ? 'not supported by the external execution route' : box.denial(name)
          return reason ? [`${JSON.stringify(name)} (${reason})`] : []
        })
        if (rejected.length) throw fault('invalid-input', `Requested tools unavailable: ${rejected.slice(0, 8).join(', ')}${rejected.length > 8 ? `, and ${rejected.length - 8} more` : ''}.`)
      }
      if (!db.selection() && picked) db.select(picked, false, undefined, route)
      const callId = String(toolContext.callId ?? '')
      // One card spans all attempts, including automatic route changes and snapshot collection.
      const perform = async (execSignal, execToolContext) => {
        if (member.id !== MAIN) main.indexActivity(callId,member.id)
        const card = db.activity?.begin(callId, model, multi ? member.name : undefined)
        try {
          const result = await trackRun(db,execSignal,()=>execute(execSignal, execToolContext, card),{main,member,...board})
          card?.finish(result)
          return result
        } catch (error) {
          card?.finish({ status: execSignal?.aborted ? 'aborted' : 'error' })
          throw error
        }
      }
      const execute = async (execSignal, execToolContext, card) => {
        db.bumpPlannerStat('delegations', 1)
        const workdir = !multi && access === 'workspace' ? context?.get?.('workingDirectory')?.get?.(session) : null
        const beforeSnap = workdir ? await captureWorkspaceSnapshot({ stateRoot: root, workdir }) : null
        const collectSnapshotMeta = async () => {
          if (!beforeSnap) return {}
          const afterSnap = await captureWorkspaceSnapshot({ stateRoot: root, workdir: beforeSnap.workdir })
          if (!afterSnap || afterSnap.treeSha === beforeSnap.treeSha) return {}
          const diff = await diffWorkspaceSnapshots({
            stateRoot: root,
            workdir: beforeSnap.workdir,
            beforeSha: beforeSnap.treeSha,
            afterSha: afterSnap.treeSha,
          })
          if (!diff.changed) return {}
          const cp = db.recordCheckpoint?.({
            callId,
            workdir: beforeSnap.workdir,
            beforeSha: beforeSnap.treeSha,
            afterSha: afterSnap.treeSha,
            changedFiles: diff.changedFiles,
          })
          return {
            ...(cp?.id ? { checkpoint: cp.id } : {}),
            changedFiles: diff.changedFiles,
            ...(diff.totalChanged > diff.changedFiles.length ? { changedFilesTotal: diff.totalChanged } : {}),
          }
        }
        const briefRef = db.record({ type: 'brief', text: `${mode} (${access}) — ${instruction}` })
        let latestRef = briefRef
        const pool = multi ? [] : pooled
        const queue = pool.length ? buildCandidateQueue({ activeId: picked, pool, healthMap: db.routeHealth('executor') })
          : { candidates: picked ? [{ id: picked }] : [], skipped: [] }
        const attempts = queue.skipped.map(item => ({ id: item.id, skipped: true, reason: item.reason }))
        let confirmedTools = 0, lastFailure = null
        for (const candidate of queue.candidates) {
          throwIfAborted(execSignal)
          const chosen = list.find(m => m.id === candidate.id), route = executorRoute(candidate.id)
          const { provider, model } = route, pickedCandidate = candidate.id
          if (!chosen || (chosen.external && !(chosen.roles ?? ['executor']).includes('executor'))) {
            const failure = classifyFailure({ failureKind: 'unavailable', message: 'Route not in executor catalog' })
            db.setRouteHealth('executor', candidate.id, healthRecord(failure, db.routeHealth('executor')[candidate.id]))
            attempts.push({ id: candidate.id, failureKind: failure.kind, reason: failure.message }); lastFailure = failure
            continue
          }
          if (allowedTools?.length) {
            const box = operatorBox({ agent, toolContext: execToolContext, allowedTools, access, mode, signal: execSignal })
            const rejected = allowedTools.filter(name => (chosen.external && !externalOperatorAdmitted(name)) || box.denial(name))
            if (rejected.length) { attempts.push({ id: candidate.id, skipped: true, reason: `Incompatible tools: ${rejected.join(', ')}` }); continue }
          }
          const history = db.executionHistory(candidate.id, route)
          const candidateInstruction = confirmedTools > 0
            ? `Continuation: previous candidates completed ${confirmedTools} confirmed tool calls. Inspect the transferred evidence (${latestRef}) and do not repeat completed changes.\n\n${instruction}` : instruction

        card?.record({ type: 'route', model })
        const notebook = {
          getChild: () => (ephemeral ? null : db.childSessionId()),
          setChild: id => { if (!ephemeral) db.setChildSessionId(id) },
          getHuman: () => (ephemeral ? -1 : (db.humanCursor() ?? -1)),
          setHuman: seq => { if (!ephemeral) db.setHumanCursor(seq) },
          readExecution: () => (ephemeral ? null : db.readGeneric(route)),
          saveExecution: state => { if (!ephemeral) db.saveGeneric(route, state) },
          record: e => {
            if (/thought|reasoning/i.test(e.type)) return
            card?.record(e)
            if (e.type === 'action' || e.type === 'meter') return
            const ref = db.record(e.type === 'evidence' ? { ...e, runId: callId } : e)
            if (ref) latestRef = ref
            return ref
          },
        }
        const opts = {
          ...db.options('executor', provider, model),
          ...(Object.hasOwn(candidate, 'reasoningEffort') ? { reasoningEffort: candidate.reasoningEffort } : {}),
          ...(Object.hasOwn(candidate, 'speedMode') ? { speedMode: candidate.speedMode } : {}),
        }
        let actual = route
        const request = {
          member:multi ? member : undefined,
          onChild(childId) {
            card?.record({ type: 'child', childId })
            chatErrors.delete(childId)
            db.clearChat?.()
          },
          bindExecutor(child,send) {
            liveChildren.set(controller, child)
            if(args.teamDispatch && send) steering.set(controller,send)
            return () => {
              steering.delete(controller)
              liveText.delete(child.id)
              liveChildren.delete(controller)
              const pick = manualPicks.get(controller)
              if (pick?.boundary) pick.boundary = 'delegation'
            }
          },
          onExecutorHeader(config) {
            if (!config?.provider || !config.model) return
            if (!sameRoute(actual, config)) card?.record({ type: 'route', model: config.model })
            actual = { provider: config.provider, model: config.model }
            const pick = manualPicks.get(controller)
            if (sameRoute(pick?.selection, actual)) pick.boundary = null
          },
          ctx: context, agent, model, provider, mode, instruction: candidateInstruction, history, limits, access, routeEpoch: db.routeEpoch(route),
          onLimit: args.on_limit === 'stop' ? 'stop' : 'report',
          ...(opts.reasoningEffort ? { reasoningEffort: opts.reasoningEffort } : {}),
          ...(opts.speedMode ? { speedMode: opts.speedMode } : {}),
          allowedTools, signal: execSignal, toolContext: execToolContext, store: notebook, context: last => humanDelta(session, multi && last < 0 ? humanDelta(session).throughSeq - 1 : last),
          ...(chosen.external && typeof db.executionRecovery === 'function' && /^x:\d+$/.test(briefRef) ? {
            recoveryHistory: () => db.executionRecovery(pickedCandidate, Number(briefRef.slice(2)) - 1),
          } : {}),
        }
        let raw
        try { raw = await execution.run(agent, () => chosen.external ? runExternal(session.id, db, route, chosen, request) : runExecutor(request)) }
        catch (error) {
          if (execSignal?.aborted) throw error
          raw = { status: 'error', text: error.message, failureKind: 'operator_uncertain', failureCode: error.code }
        }
        const { text, reports, failureRef, limitReason, ...result } = raw
        if (Number.isSafeInteger(result.toolCalls) && result.toolCalls > 0) {
          db.bumpPlannerStat('executorTools', result.toolCalls)
        }
        if (actual !== route) Object.assign(result, actual)
        if (pool.length && result.status === 'error' && !manualPicks.has(controller)) {
          const failure = classifyFailure(raw)
          attempts.push({ id: candidate.id, failureKind: failure.kind, code: failure.code, reason: failure.message })
          if (failure.failoverEligible && !execSignal?.aborted) {
            db.setRouteHealth('executor', candidate.id, healthRecord(failure, db.routeHealth('executor')[candidate.id]))
            confirmedTools += result.toolCalls ?? 0; lastFailure = failure
            continue
          }
        }
        let failover
        if (['completed', 'limited', 'proposed'].includes(result.status)) {
          if (result.iterations > 0) db.markExecutionSeen(executorId(actual.provider, actual.model))
          if (candidate.id !== picked && !manualPicks.has(controller)) {
            db.select(candidate.id, false, undefined, route)
            failover = { from: picked, to: candidate.id, reason: lastFailure?.message ?? 'Active route unavailable', failureKind: lastFailure?.kind ?? 'unavailable', attempts: [...attempts, { id: candidate.id, status: result.status }] }
            db.setFailover('executor', { ...failover, at: Date.now() })
          }
        }
        const process = card?.process() ?? []
        const snapshotMeta = await collectSnapshotMeta()
        return {
          ...result, process, ...(failover ? { failover } : {}),
          ...snapshotMeta,
          ...(reports === undefined ? {} : { reports }),
          text,
          evidence: failureRef ?? latestRef,
          brief: briefRef,
          budget: {
            maxIterations: limits.maxIterations ?? DEFAULT_MAX_ITERATIONS,
            maxToolCalls: mode === 'step' ? Math.min(1, limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS) : (limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS),
            hit: limitReason !== undefined,
            ...(limitReason ? { reason: limitReason } : {}),
          },
        }
        }
        const exhaustedSnap = confirmedTools > 0 ? await collectSnapshotMeta() : {}
        const exhausted = { role: 'executor', status: 'error', failureKind: 'pool_exhausted', failureCode: 'POOL_EXHAUSTED',
          text: `Executor pool exhausted: ${attempts.map(a => `${a.id}: ${a.reason ?? a.failureKind}`).join('; ')}`,
          attempts, iterations: 0, toolCalls: confirmedTools, refs: [], evidence: latestRef, brief: briefRef, ...exhaustedSnap }
        db.record({ type: 'finish', ...exhausted })
        db.setFailover('executor', { from: picked, to: null, failureKind: 'pool_exhausted', attempts, at: Date.now() })
        return exhausted
      }
      const controller = new AbortController(), bound = AbortSignal.any([signal, controller.signal].filter(Boolean))
      sessionsBusy.set(key, controller)

      if (args.teamDispatch) {
        try {
          const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(900000)])
          const independent={agent,signal,callId,toolStep:ToolStep.capture(agent.ctx.tools,agent)}
          const receipt=mail.begin(db,key,member,callId,async()=>{
            try { return await perform(signal,independent) }
            catch (err) { if (!signal.aborted) throw err; return {status:'aborted',text:'Execution stopped. Verify prior effects before retrying.'} }
          },()=>sessionsBusy.delete(key),background,()=>join.completed(agent))
          receipt.text+=boardHint(main,board.tags,inbox?.status)
          return receipt
        } catch(err) {
          sessionsBusy.delete(key)
          throw fault('orch-busy',err.message)
        }
      }
      if (args.async !== true) {
        try {
          return await perform(bound, toolContext)
        } finally {
          sessionsBusy.delete(key)
          if (controller.signal.aborted && !ctx.get?.('sessions')?.get(session.id)) close(key)
        }
      }

      // Asynchronous delegation: MCP only submits. The task gets its own DSH tool
      // admission and signal, so it does not depend on this tool call staying open.
      let lease
      try {
        lease = await prepareAsyncToolContext({ agent, toolContext, allowedTools, access, mode, signal: controller.signal })
      } catch (error) {
        sessionsBusy.delete(key)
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
          sessionsBusy.delete(key)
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
        detachedTasks.delete(key)
        if (controller.signal.aborted) close(key)
      })()
      detachedTasks.set(key, task)
      void task.catch(() => {})

      return {
        role: 'executor', status: 'running', iterations: 0, toolCalls: 0, refs: [], process: [],
        text: `Delegation submitted and running in the background (task ${callId}). Its result will arrive as a new message in this session; do not resubmit it. Meanwhile you may answer the user or do planner-only work.`,
        budget: {
          maxIterations: limits.maxIterations ?? DEFAULT_MAX_ITERATIONS,
          maxToolCalls: mode === 'step' ? Math.min(1, limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS) : (limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS),
          hit: false,
        },
      }
    },
    disposeSession(session) {
      this.context?.disposeSession(session.id)
      const db=stores.get(session.id)
      const keys = db ? [...roster(db).map(m=>m.id),...(db.team?.()?.archived??[])].map(slot=>slotKey(session.id,slot)) : [session.id]
      for (const key of keys) {
        const busy = sessionsBusy.get(key)
        if (busy) busy.abort(new Error('Orchestrator session detached'))
        if (!busy || detachedTasks.has(key) || mailJobs.has(key)) close(key)
      }
      plannerRunning.delete(session)
    },
    dispose() {
      disposed=true
      for(const id of stores.keys()) join.nudge(ctx.get?.('agents')?.get(id))
      branches.close()
      this.context?.dispose()
      capabilities.clear()
      for (const controller of sessionsBusy.values()) controller.abort(new Error('Orchestrator unloaded'))
      for (const id of stores.keys()) if (!sessionsBusy.has(id)) close(id)
    },
  }
}
