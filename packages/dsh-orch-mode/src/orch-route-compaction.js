import { BasicCompactionEngine } from '@deepseek-ai/dsh-compaction-basic'
import { managesOwnContext } from './orch-context-policy.js'

// Scoped to Orch. DSH otherwise attempts a whole-prefix summary BEFORE our
// stream middleware sees the selected route, even during a model switch. Use
// the supported auto flag instead of depending on private pressure hooks.
export default class OrchRouteCompaction extends BasicCompactionEngine {
  constructor(ctx, config) { super(ctx, { ...config, auto:false }) }

  async compactIfNeeded(agent, trigger, signal) {
    signal.throwIfAborted()
    return null
  }

  async compactNow(agent, signal, commandId) {
    signal.throwIfAborted()
    const current=agent.session.requestHeader()?.config ?? agent.options
    if (managesOwnContext(current)) return null
    return super.compactNow(agent, signal, commandId)
  }
}
