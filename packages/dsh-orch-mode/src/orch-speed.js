import { AsyncLocalStorage } from 'node:async_hooks'

export const SPEED_MODES = Object.freeze(['fast', 'ultrafast'])
const OFFICIAL_GPT_PROVIDERS = new Set(['openai', 'openai-codex'])
const OFFICIAL_HTTP_URL = /^https:\/\/(?:api\.openai\.com\/|chatgpt\.com\/backend-api\/)/i
const OFFICIAL_WS_URL = /^wss:\/\/(?:api\.openai\.com\/|chatgpt\.com\/backend-api\/)/i

const speedContext = new AsyncLocalStorage()
const PATCH_MARK = Symbol.for('dsh-orch-mode.speed-patch.v1')

export function normalizeSpeedMode(value) {
  if (value === null || value === '') return null
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if (!normalized || normalized === 'standard' || normalized === 'default') return null
  if (normalized === 'ultralfast') return 'ultrafast'
  return SPEED_MODES.includes(normalized) ? normalized : undefined
}

export function isOfficialGptRoute(provider, model) {
  const p = String(provider ?? '').trim().toLowerCase()
  const m = String(model ?? '').trim()
  return Boolean(m) && OFFICIAL_GPT_PROVIDERS.has(p)
}

export function speedModesForRoute(provider, model, external = false) {
  return !external && isOfficialGptRoute(provider, model) ? [...SPEED_MODES] : []
}

/**
 * Map Orchestrator speedMode to OpenAI Responses / Codex wire service_tier:
 * - 'fast' -> 'priority' (OpenAI Fast mode / Codex priority processing)
 * - 'ultrafast' -> 'ultrafast' (OpenAI Ultrafast processing tier)
 */
export function serviceTierForSpeedMode(speedMode) {
  const normalized = normalizeSpeedMode(speedMode)
  if (normalized === 'fast') return 'priority'
  if (normalized === 'ultrafast') return 'ultrafast'
  return undefined
}

export function activeSpeedContext() {
  return speedContext.getStore() ?? null
}

function injectJsonServiceTier(text, serviceTier, requireResponseCreate = false) {
  if (typeof text !== 'string' || !text.trimStart().startsWith('{')) return null
  let parsed
  try { parsed = JSON.parse(text) } catch { return null }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  if (requireResponseCreate && parsed.type !== 'response.create') return null
  if (parsed.service_tier !== undefined && !['auto', 'default', 'fast', 'priority', 'ultrafast'].includes(parsed.service_tier)) return null
  parsed.service_tier = serviceTier
  return JSON.stringify(parsed)
}

function urlOf(input) {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  if (input && typeof input.url === 'string') return input.url
  return ''
}

function isPost(input, init) {
  const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
  return method === 'POST'
}

/**
 * Run an async iterable inside a scoped speedMode AsyncLocalStorage context so
 * both creation (where pi-ai kicks off its background stream IIFE) and every
 * iteration step retain the exact request-scoped service_tier.
 */
export async function* withSpeedModeIterable(route, speedMode, factory) {
  const serviceTier = isOfficialGptRoute(route?.provider, route?.model) ? serviceTierForSpeedMode(speedMode) : undefined
  if (!serviceTier) {
    yield* factory()
    return
  }
  const scope = { serviceTier, speedMode: normalizeSpeedMode(speedMode), provider: route.provider, model: route.model }
  const iterator = await speedContext.run(scope, async () => {
    const iterable = await factory()
    return iterable[Symbol.asyncIterator]()
  })
  try {
    while (true) {
      const next = await speedContext.run(scope, () => iterator.next())
      if (next.done) return
      yield next.value
    }
  } finally {
    await speedContext.run(scope, () => iterator.return?.())
  }
}

export function runWithSpeedMode(route, speedMode, fn) {
  const serviceTier = isOfficialGptRoute(route?.provider, route?.model) ? serviceTierForSpeedMode(speedMode) : undefined
  if (!serviceTier) return fn()
  const scope = { serviceTier, speedMode: normalizeSpeedMode(speedMode), provider: route.provider, model: route.model }
  return speedContext.run(scope, fn)
}

/**
 * Install reversible, scoped HTTP fetch & WebSocket hooks that inject
 * `service_tier` ONLY for official OpenAI / Codex requests executing inside an
 * active Orchestrator speedMode scope. Safe against repeated mounts.
 */
export function installSpeedTransportHook(target = globalThis) {
  const existing = target[PATCH_MARK]
  if (existing) {
    existing.refs++
    return () => {
      existing.refs--
      if (existing.refs <= 0) existing.uninstall()
    }
  }

  const origFetch = typeof target.fetch === 'function' ? target.fetch : null
  const wsProto = target.WebSocket?.prototype
  const origWsSend = typeof wsProto?.send === 'function' ? wsProto.send : null

  if (origFetch) {
    const patchedFetch = async function orchSpeedFetch(input, init) {
      const scope = speedContext.getStore()
      if (!scope?.serviceTier) return origFetch.call(this, input, init)
      const url = urlOf(input)
      if (!OFFICIAL_HTTP_URL.test(url) || !isPost(input, init)) return origFetch.call(this, input, init)
      try {
        if (typeof init?.body === 'string') {
          const rewritten = injectJsonServiceTier(init.body, scope.serviceTier, false)
          if (rewritten !== null) {
            return origFetch.call(this, input, { ...init, body: rewritten })
          }
        } else if (!init?.body && typeof Request !== 'undefined' && input instanceof Request) {
          const clone = input.clone()
          const text = await clone.text()
          const rewritten = injectJsonServiceTier(text, scope.serviceTier, false)
          if (rewritten !== null) {
            const nextReq = new Request(input, { body: rewritten })
            return origFetch.call(this, nextReq, init)
          }
        }
      } catch {
        // Never break a request if body inspection fails; fall back to untouched wire call.
      }
      return origFetch.call(this, input, init)
    }
    target.fetch = patchedFetch
  }

  if (origWsSend) {
    const patchedWsSend = function orchSpeedWsSend(data) {
      const scope = speedContext.getStore()
      if (scope?.serviceTier && typeof data === 'string' && OFFICIAL_WS_URL.test(String(this?.url ?? ''))) {
        try {
          const rewritten = injectJsonServiceTier(data, scope.serviceTier, true)
          if (rewritten !== null) return origWsSend.call(this, rewritten)
        } catch {}
      }
      return origWsSend.call(this, data)
    }
    wsProto.send = patchedWsSend
  }

  const state = {
    refs: 1,
    uninstall() {
      delete target[PATCH_MARK]
      if (origFetch && target.fetch?.name === 'orchSpeedFetch') target.fetch = origFetch
      if (origWsSend && wsProto.send?.name === 'orchSpeedWsSend') wsProto.send = origWsSend
    },
  }
  target[PATCH_MARK] = state
  return () => {
    state.refs--
    if (state.refs <= 0) state.uninstall()
  }
}
