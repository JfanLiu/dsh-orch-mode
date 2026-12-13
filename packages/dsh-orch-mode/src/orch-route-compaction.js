import { BasicCompactionEngine } from '@deepseek-ai/dsh-compaction-basic'
import { AsyncLocalStorage } from 'node:async_hooks'
import { managesOwnContext } from './orch-context-policy.js'

// Only mounted in the isolated Orch preset. In rc.1 a switch calls
// compactPressure directly, bypassing compactIfNeeded. Scope the proposed
// header to this one operation, never change a shared route/projection.
const switching = new AsyncLocalStorage()
const current = agent => agent.session.requestHeader()?.config ?? agent.options

export default class OrchRouteCompaction extends BasicCompactionEngine {
  async compactPressure(agent, header, signal, switched) {
    signal.throwIfAborted()
    if (managesOwnContext(header.config)) return null
    const run = () => super.compactPressure(agent, header, signal, switched)
    return switched ? switching.run({agent, route:header.config}, run) : run()
  }

  async compactIfNeeded(agent, trigger, signal) {
    signal.throwIfAborted()
    if (managesOwnContext(current(agent))) return null
    return super.compactIfNeeded(agent, trigger, signal)
  }

  async compactNow(agent, signal, commandId) {
    signal.throwIfAborted()
    if (managesOwnContext(current(agent))) return null
    return super.compactNow(agent, signal, commandId)
  }

  async summarize(input, agent, signal) {
    const operation = switching.getStore()
    const target = operation?.agent === agent ? operation.route : current(agent)
    const previous = (await this.answeredRoute).stateOf(agent.session) ?? current(agent)
    if (!managesOwnContext(previous)) return super.summarize(input, agent, signal)
    if (!target?.model || !target.provider || managesOwnContext(target)) throw new Error('Orch: no local summary route selected')
    // The native selector normally prefers the last answer. ACP cannot
    // summarize, so price and stream with the API the user just selected.
    const view = Object.create(this, {answeredRoute:{value:Promise.resolve({stateOf:()=>target})}})
    return super.summarize.call(view, input, agent, signal)
  }
}
