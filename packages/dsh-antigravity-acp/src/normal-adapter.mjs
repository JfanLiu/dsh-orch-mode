import { createTurnRunner } from './turn-runner.mjs'
import { forkHistory } from './fork-history.mjs'
import { logLine, resolveLogger } from './log.mjs'
import { isDshConversationRequest, safeError } from './acp/protocol.mjs'

export const PROVIDER_ID = 'antigravity-acp'
// One route for ordinary chats and Orch. State follows the DSH session, not
// the selected model. The adapter speaks only to the official ACP bridge.
export function registerNormalAdapter({ ctx, bridge, turnRunner, attachments, getLocale, cwdForSession, logger, catalogStore, contextWindow = 131072, normalModeTools = true } = {}) {
  const log = logger ?? resolveLogger(ctx)
  const llm = ctx?.get?.('llm')
  if (!llm || typeof llm.registerAdapter !== 'function') {
    return () => {}
  }

  const runner = turnRunner ?? createTurnRunner({ bridge, attachments, getLocale, cwdForSession, normalModeTools })
  const ownedRunner = !turnRunner

  // Catalog failures are recorded instead of swallowed: `listModels()` still returns `[]`
  // (so the host keeps booting) but the last error stays readable via `getCatalogError()`
  // and is logged once per distinct message.
  let lastCatalogError = null
  let loggedCatalogMessage = null

  function recordCatalogFailure(err, source) {
    const message = String(err?.message ?? err ?? 'unknown error')
    lastCatalogError = Object.assign(
      err instanceof Error ? err : new Error(message),
      { source, at: new Date().toISOString() },
    )
    if (loggedCatalogMessage !== message) {
      loggedCatalogMessage = message
      logLine(log, 'warn', `[dsh-antigravity-acp] ${source}: ACP catalog probe failed —`, message)
    }
    return lastCatalogError
  }

  let nextProbe = 0
  let snapshot
  function remember(catalog) {
    if (!catalog?.models?.length || snapshot?.fetchedAt === catalog.fetchedAt && snapshot) return
    const entries = rows => (rows ?? []).map(({ id, name }) => ({ id, name }))
    snapshot = { fetchedAt: catalog.fetchedAt ?? Date.now(), models: entries(catalog.models),
      capabilities: { image: catalog.capabilities?.image === true },
      thoughtLevels: entries(catalog.thoughtLevels), defaultEffort: catalog.defaultEffort }
    try { catalogStore?.put('catalog', snapshot) } catch { /* discovery is still usable */ }
  }
  async function probeCatalog(signal, source) {
    signal?.throwIfAborted()
    try {
      if (!snapshot) {
        try { snapshot = catalogStore?.get('catalog') } catch { /* optional cache */ }
      }
      const live = bridge.getCachedCatalog?.()
      if (live?.models?.length) {
        remember(live)
        return live
      }
      if (snapshot?.models?.length && Date.now() - snapshot.fetchedAt < 6 * 3600_000) return snapshot
      if (Date.now() < nextProbe) return null
      const catalog = await bridge.probeCatalog(signal)
      if (!catalog?.models?.length) throw safeError('ACP_EMPTY_CATALOG', 'No models were advertised by the official CLI.')
      remember(catalog)
      lastCatalogError = null
      loggedCatalogMessage = null
      return catalog ?? null
    } catch (err) {
      if (signal?.aborted) throw err
      nextProbe = Date.now() + 60_000
      recordCatalogFailure(err, source)
      return null
    }
  }

  const adapter = {
    providerInfo() {
      return { id: PROVIDER_ID, name: 'Antigravity ACP' }
    },

    /**
     * Report the last catalog probe failure, if any (`null` when the catalog loaded fine).
     * A `null`/empty model list is therefore always explainable, never silent.
     */
    getCatalogError() {
      return lastCatalogError
    },

    /**
     * Provider-owned retry policy. `undefined` means "use the harness defaults",
     * which is exactly what the documented LlmAdapter base implementation returns.
     * The host calls this during registerAdapter(), so it must exist even when unused.
     */
    providerRetryPolicy(_provider) {
      return undefined
    },

    /** This route declares no provider-side image pricing; consumers use their neutral estimate. */
    imageRequestPricing(_provider, _model) {
      return undefined
    },

    /** ACP receives normalized images untouched: no client-side resize target. */
    imageRequestTarget(_provider, _model, image) {
      return { width: image.width, height: image.height, maxBytes: image.bytes }
    },

    /**
     * Bind model metadata and dispatch to one adapter generation, per the host
     * `PreparedAdapterCall` contract. Base-class default, replicated verbatim.
     */
    async prepareCall(provider, model, signal) {
      return {
        model: await adapter.resolveModel(provider, model, signal),
        stream: options => adapter.stream(options),
      }
    },

    async listModels() {
      const catalog = await probeCatalog(undefined, 'listModels')
      if (!catalog?.models?.length) {
        return []
      }
      const supportsImage = catalog.capabilities?.image !== false
      return catalog.models.map(m => ({
        provider: PROVIDER_ID,
        id: m.id,
        name: m.name || m.id,
        inputModalities: supportsImage ? ['text', 'image'] : ['text'],
      }))
    },

    /**
     * Documented fallback: when the catalog probe fails or returns no models we still resolve
     * `model` so the provider stays selectable, but we advertise text-only input (the safe
     * assumption) and leave the failure readable through `getCatalogError()`.
     */
    async resolveModel(_provider, model, signal) {
      const catalog = await probeCatalog(signal, 'resolveModel')
      if (!catalog?.models?.length) {
        return {
          provider: PROVIDER_ID,
          id: model,
          name: model,
          inputModalities: ['text'],
          context: { contextWindow },
        }
      }
      const hit = catalog.models.find(m => m.id === model)
      if (!hit && model !== 'default') throw safeError('ACP_MODEL_UNAVAILABLE', 'The requested model is not in the official ACP catalog.')
      const supportsImage = catalog?.capabilities?.image !== false
      const efforts = (catalog?.thoughtLevels ?? []).map(level => ({
        id: level.id,
        name: level.name || level.id,
      }))
      return {
        provider: PROVIDER_ID,
        id: model,
        name: hit?.name || model,
        context: { contextWindow },
        inputModalities: supportsImage ? ['text', 'image'] : ['text'],
        ...(efforts.length ? {
          reasoning: {
            efforts,
            ...(catalog.defaultEffort ? { defaultEffort: catalog.defaultEffort } : {}),
          },
        } : {}),
      }
    },

    async *stream(options) {
      if (!isDshConversationRequest(options)) {
        throw safeError('ACP_AUXILIARY_SKIPPED', 'Antigravity ACP is reserved for DSH conversations, not background requests.')
      }
      yield* runner.stream({
        role: 'normal',
        sessionId: options.sessionId,
        fork: await forkHistory(ctx.get('sessions')?.get?.(options.sessionId)),
        model: options.model,
        reasoningEffort: options.reasoningEffort,
        messages: options.messages,
        tools: options.tools,
        system: options.system,
        signal: options.signal,
      })
    },
  }

  const disposeAdapter = llm.registerAdapter([PROVIDER_ID], adapter)
  llm.emitAdaptersUpdated?.()
  return async () => {
    disposeAdapter?.()
    catalogStore?.close()
    if (ownedRunner) await runner.dispose().catch(() => {})
  }
}
