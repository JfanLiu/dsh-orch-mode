// DSH 0.3 mounts BasicCompactionEngine inside each isolated preset. The
// pre-step switch path bypasses compactIfNeeded and calls compactPressure
// directly. Adapt just those two automatic entry points, never the prototype,
// explicit /compact, the provider's admission checks, or a custom Orch engine.
export function installAutoPolicy(ctx, provider) {
  const installed = new WeakSet(), restores = new Set()
  function attach(engine, owner) {
    if (!engine || installed.has(engine) || engine.constructor?.name !== 'BasicCompactionEngine' ||
        typeof engine.compactPressure !== 'function' || typeof engine.compactIfNeeded !== 'function' ||
        !Object.isExtensible(engine)) return
    installed.add(engine)
    const ref = new WeakRef(engine)
    const undo = []
    for (const key of ['compactPressure', 'compactIfNeeded']) {
      const previous = Object.getOwnPropertyDescriptor(engine, key)
      const original = previous?.value ?? Object.getPrototypeOf(engine)[key]
      const wrapped = async function(agent, input, ...rest) {
        const pressure = key === 'compactPressure'
        const route = (pressure ? input : agent.session.requestHeader())?.config
        if (route?.provider === provider) return null
        if (!route?.provider || !route.model || (!pressure && input !== 'context-overflow')) {
          return original.call(this, agent, input, ...rest)
        }
        // Stock summaries prefer the last *answer*, which can still be ACP
        // when switching away. Use the selected API only in that case. Keep
        // the stock engine's explicit summary overrides and session projection.
        const projection = await this.answeredRoute
        if (projection?.stateOf(agent.session)?.provider !== provider) {
          return original.call(this, agent, input, ...rest)
        }
        const local = Object.create(this, {answeredRoute: {value: {stateOf: () => route}}})
        return original.call(local, agent, input, ...rest)
      }
      Object.defineProperty(engine, key, {value: wrapped, configurable: true, writable: true})
      undo.push(instance => {
        if (Object.getOwnPropertyDescriptor(instance, key)?.value !== wrapped) return
        if (previous) Object.defineProperty(instance, key, previous)
        else delete instance[key]
      })
    }
    const restore = () => {
      const instance = ref.deref()
      if (instance) for (const reset of undo) reset(instance)
      restores.delete(restore)
    }
    restores.add(restore)
    owner?.effect(() => restore)
  }
  ctx.on?.('internal/service', function(name, value) {
    // Cordis also notifies on teardown. The event owner, unlike the service
    // proxy's ctx, is the isolated preset fiber that owns this registration.
    if (name === 'compaction' && this?.fiber?.uid !== null) attach(value, this?.fiber)
  }, {global: true})
  attach(ctx.get?.('compaction'))
  const cleanup = () => { for (const restore of restores) restore() }
  if (ctx.effect) ctx.effect(() => cleanup)
  else ctx.on?.('dispose', cleanup)
}
