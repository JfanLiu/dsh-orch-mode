import { operatorBox, serviceOf } from './orch-exec-tools.js'
import { throwIfAborted } from './orch-abort.js'

const REPORT = 'report_to_planner'
const fault = (code, message) => Object.assign(new Error(message), { code })

function sandboxBoundary(realm, session) {
  const policy = serviceOf(realm, 'sandboxPolicy')?.resolve({ session })
  const cwd = serviceOf(realm, 'workingDirectory')?.get(session)
  return JSON.stringify([cwd, policy?.mode, policy?.workspaceRoot, [...policy?.additionalWritableRoots ?? []].sort()])
}

function taskContext({ agent, agents, boundary, owned, admitted, callId, signal }) {
  const controller = new AbortController()
  const taskSignal = AbortSignal.any([signal, controller.signal])
  const dispose = () => {
    if (controller.signal.aborted) return
    taskSignal.removeEventListener('abort', dispose)
    controller.abort()
    admitted.clear()
    owned?.dispose()
  }
  if (taskSignal.aborted) dispose()
  else taskSignal.addEventListener('abort', dispose, { once: true })
  const toolSet = Object.freeze({
    dispose,
    view(scope) {
      const selected = new Map()
      if (taskSignal.aborted || scope !== agent || !owned) return selected
      try {
        if (agents.get(agent.id) !== agent || sandboxBoundary(agent.ctx, agent.session) !== boundary) return selected
        const registry = serviceOf(agent.ctx, 'tools')
        const current = owned.view(agent)
        for (const [name, definition] of admitted) {
          // No detached activation for conditional tools: an activation can depend on
          // state that changes after a step, even if the registration remains present.
          if (current.get(name) === definition && registry.executable(name, agent) === definition) selected.set(name, definition)
        }
      } catch { return new Map() }
      return selected
    },
  })
  return Object.freeze({ toolContext: Object.freeze({ agent, callId, toolSet, signal: taskSignal }), dispose })
}

/**
 * Before acknowledging orch_work, resolve an independent DSH tool admission for
 * one detached delegation. The returned context is only for Orch operators;
 * it is not a transferable ToolRunContext and carries no outer token or signal.
 * Pass the returned signal to the worker; always dispose after it settles.
 */
export async function prepareAsyncToolContext({ agent, toolContext, allowedTools, access, signal, modelSelection }) {
  const outerSet = toolContext?.toolSet
  if (!signal || signal === toolContext?.signal || toolContext?.agent !== agent || !outerSet || !agent?.session) {
    throw fault('unavailable', 'Detached execution needs a live planner step and its own cancellation signal.')
  }
  const realm = agent.ctx
  const agents = serviceOf(realm, 'agents')
  const registry = serviceOf(realm, 'tools')
  if (agents?.get?.(agent.id) !== agent || typeof registry?.resolve !== 'function' || typeof registry.executable !== 'function') {
    throw fault('unavailable', 'The planner cannot obtain a separate DSH tool admission.')
  }
  const submission = AbortSignal.any([signal, toolContext.signal].filter(Boolean))
  throwIfAborted(submission)
  const boundary = sandboxBoundary(realm, agent.session)
  const original = operatorBox({ agent, toolContext, allowedTools, access, signal: submission })
  const admitted = new Map()
  for (const { name } of original.schemas()) {
    if (name === REPORT) continue
    const definition = registry.executable(name, agent, outerSet)
    if (definition && registry.executable(name, agent) === definition) admitted.set(name, definition)
  }

  let owned
  try {
    if (admitted.size) {
      const selection = modelSelection ?? agent.model?.current?.()
      if (!selection?.provider || !selection?.model) throw fault('unavailable', 'The planner model is unavailable for detached tool admission.')
      owned = await registry.resolve({ agent, modelSelection: selection, signal: submission })
    }
    throwIfAborted(submission)
    if (agents.get(agent.id) !== agent || sandboxBoundary(realm, agent.session) !== boundary) {
      throw fault('unavailable', 'The planner or its workspace permission changed during admission; submit the delegation again.')
    }
    const current = owned?.view(agent)
    for (const [name, definition] of admitted) {
      if (current?.get(name) !== definition || registry.executable(name, agent, outerSet) !== definition || original.denial(name)) admitted.delete(name)
    }
    const rejected = [...new Set(allowedTools ?? [])].filter(name => name === REPORT ? original.denial(name) : !admitted.has(name))
    if (rejected.length) {
      throw fault('invalid-input', `Requested tools are unavailable for detached execution: ${rejected.slice(0, 8).join(', ')}${rejected.length > 8 ? ', …' : ''}.`)
    }
    return taskContext({ agent, agents, boundary, owned, admitted, callId: toolContext.callId, signal })
  } catch (error) {
    owned?.dispose()
    throw error
  }
}
