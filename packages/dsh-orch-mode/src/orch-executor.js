const emptyRoute = () => ({ provider: null, model: null })
export const executorId = (provider, model) => `llm:${encodeURIComponent(provider)}/${model}`

export function executorRoute(id) {
  if (typeof id !== 'string' || !id.startsWith('llm:')) return emptyRoute()
  const slash = id.indexOf('/', 4)
  if (slash <= 4 || slash === id.length - 1) return emptyRoute()
  try { return { provider: decodeURIComponent(id.slice(4, slash)), model: id.slice(slash + 1) } }
  catch { return emptyRoute() }
}

export function createExecutorCatalog(getLlm, { ttl = 30_000, waitMs = 400 } = {}) {
  const entries = new Map()
  let owner
  function providers() {
    const llm = getLlm()
    if (llm !== owner) { entries.clear(); owner = llm }
    try { return (llm?.listProviders?.() ?? []).filter(p => typeof p?.id === 'string' && p.id) }
    catch { return [] }
  }
  return {
    invalidate() { entries.clear() },
    status() {
      return providers().flatMap(p => {
        const entry = entries.get(p.id)
        const status = entry?.pending ? Date.now() < entry.loadingUntil ? 'loading' : 'slow' : entry?.failed ? 'failed' : null
        return status ? [{ id: p.id, name: p.name || p.id, status }] : []
      })
    },
    list() {
      return providers().flatMap(p => (entries.get(p.id)?.models ?? []).map(m => ({
        id: executorId(p.id, m.id), model: m.id, name: m.name || m.id, provider: p.id, providerName: p.name || p.id,
      })))
    },
    async refresh(retry = false) {
      const active = providers(), llm = owner, ids = new Set(active.map(p => p.id))
      for (const id of entries.keys()) if (!ids.has(id)) entries.delete(id)
      const pending = active.map(p => {
        let entry = entries.get(p.id)
        const now = Date.now()
        if (!entry || (retry && (entry.failed || (entry.pending && entry.loadingUntil <= now)))) {
          entries.set(p.id, entry = { models: entry?.models, until: 0 })
        }
        if (entry.pending || entry.until > now) return entry.pending
        entry.loadingUntil = Date.now() + 8_000
        entry.pending = Promise.resolve().then(() => llm.listModels(p.id)).then(models => {
          const seen = new Set()
          entry.models = (models ?? []).filter(m => typeof m?.id === 'string' && !!m.id.trim() && !seen.has(m.id) && seen.add(m.id))
          entry.failed = false
          entry.until = Date.now() + ttl
        }).catch(() => { entry.failed = true; entry.until = Date.now() + Math.min(ttl, 5_000) }).finally(() => { entry.pending = undefined })
        return entry.pending
      }).filter((promise, i) => promise && Date.now() < entries.get(active[i].id)?.loadingUntil)
      if (pending.length) {
        let timer
        try { await Promise.race([Promise.all(pending), new Promise(resolve => { timer = setTimeout(resolve, waitMs) })]) }
        finally { clearTimeout(timer) }
      }
    },
  }
}
