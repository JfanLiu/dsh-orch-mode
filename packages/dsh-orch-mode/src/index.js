import { clientRequestSchema } from '@deepseek-ai/dsh-client-connection'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { createOrchHost } from './orch-host.js'
import { createOrchContext, withOrchContext } from './orch-context.js'
import { createPlannerPool } from './orch-planner-pool.js'
import { installSpeedTransportHook } from './orch-speed.js'
import { diag, setDiagStateDir } from './log.js'

try { setDiagStateDir(dshHomePath('state')) } catch {}
// Temporary bring-up marker: proves the module was imported at all.
diag(`orch-mode module loaded pid=${process.pid}`)

export const name = 'dsh-orch-mode'
export const inject = ['llm', 'sessions', 'agents', 'agentPresets']
const endpoints = ['orch/board', 'orch/team', 'orch/chat', 'orch/activity', 'orch/state', 'orch/select', 'orch/configure', 'orch/pools', 'orch/policy']

/** Register authenticated /api RPC endpoints for Pure Orch mode. */
export function registerOrchTransport(connection, handler) {
  const disposers = []
  try {
    for (const endpoint of endpoints) {
      const method = `${name}/${endpoint}`
      disposers.push(connection.fetch.register({
        path: `/api/${method}`, methods: ['POST'], requestBody: 'buffered',
        async fetch(request) {
          if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
            return new Response('content type must be application/json', { status: 415 })
          }
          let body
          try { body = await request.json() } catch { return new Response('invalid JSON', { status: 400 }) }
          const envelope = clientRequestSchema.safeParse(body)
          if (!envelope.success || envelope.data.method !== method) return new Response('invalid RPC envelope', { status: 400 })
          let result
          try {
            request.signal.throwIfAborted()
            result = await handler(endpoint, envelope.data.payload, request.signal)
          } catch {
            result = { ok: false, error: { code: 'internal', message: 'Orchestrator request failed', details: { issues: [] } } }
          }
          return Response.json({ type: 'server-response', rpcId: envelope.data.rpcId, result })
        },
      }))
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) void dispose()
    throw error
  }
  return async () => { for (const dispose of disposers.reverse()) await dispose() }
}

export function apply(ctx, config = {}) {
  try { setDiagStateDir(ctx?.get?.('homePaths')?.stateDir ?? dshHomePath('state')) } catch {}
  diag(`orch-mode apply called keys=${Object.keys(config ?? {}).join(',')}`)
  const host = createOrchHost({ ctx, root: dshHomePath('state', 'dsh-orch-mode') })
  Object.assign(host, { context: createOrchContext({ root: dshHomePath('state', 'dsh-orch-mode') }), executorSessions: new Set(), taskSessions: new Set() })
  ctx.provide('dshOrchMode', host)
  ctx.on('llm/stream', withOrchContext(ctx, host, createPlannerPool(ctx, host)))
  ctx.on('llm/adapters-updated', () => host.invalidateCatalog())
  ctx.on('session/event', (session, event) => host.observe(session, event))
  ctx.on('agent/pre-step',async ({agent,signal},next)=>{
    if (agent.session.inheritedEventCount) await host.ensureBranch(agent.session)
    return host.handoffs.beforeStep(agent,await next(),signal)
  },{prepend:true})
  ctx.on('agent/status',({agent,status})=>{if(status==='idle') host.handoffs.idle(agent)})
  ctx.on('agent/inbox/inserted',({agent,message})=>host.handoffs.inserted(agent,message))
  ctx.on('agent/inbox/discarded',({agent,message})=>host.handoffs.discard(agent,message))
  ctx.on('goal/changed',({agent})=>host.handoffs.nudge(agent))
  ctx.on('agent/disposed',({agent})=>host.handoffs.nudge(agent))
  ctx.on('agent/turn-stopping', payload => host.stopping(payload))
  ctx.on('session/disposed', session => host.disposeSession(session))
  ctx.effect(() => installSpeedTransportHook(), 'dsh-orch-mode: official gpt speed tier')
  ctx.effect(() => () => host.dispose(), 'dsh-orch-mode: executor storage')
  ctx.inject(['connection'], scoped => scoped.effect(
    () => registerOrchTransport(scoped.connection, (endpoint, payload, signal) => host.rpc(endpoint, payload, signal)),
    'dsh-orch-mode: browser control',
  ))
  diag('orch-mode registered')
}
