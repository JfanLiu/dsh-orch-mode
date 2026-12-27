import { randomUUID } from 'node:crypto'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { apply as applyNative } from '@deepseek-ai/dsh-tool-skill'

// Only the on-demand definition can be delegated. In Native mode the stock
// preset's catalog + tool belong to the planner, just as before.
const demandTools = new WeakSet()
const parameters = {
  query: { type: 'string', description: 'Search skill names and descriptions by keywords (up to 8 results).' },
  name: { type: 'string', description: 'Load one skill by its exact name.' },
}
const description = 'Find optional skills with query or read instructions with name. Supply exactly one.'

async function search(ctx, excluded, query, { agent, signal }) {
  if (!agent || !query.trim() || query.length > 160) throw new Error('Supply a non-empty query of at most 160 characters.')
  signal.throwIfAborted()
  const host = ctx.workingDirectory.host(agent.session)
  const execHostPolicy = ctx.get('execHostPolicy')
  const canSwitch = typeof execHostPolicy?.canSwitchHosts === 'function' ? execHostPolicy.canSwitchHosts(agent.session) : undefined
  const lookup = host === undefined
    ? { cwd: await ctx.workingDirectory.ensure(agent, signal), ...(canSwitch !== undefined && { switchable: canSwitch === true }), scope: agent, signal }
    : { cwd: host.cwd, host: host.id, ...(canSwitch !== undefined && { hostIsOnlyMachine: canSwitch === false, switchable: canSwitch === true }), scope: agent, signal }
  const terms = query.trim().toLowerCase().split(/\s+/)
  const pinned = host !== undefined && (canSwitch !== undefined ? canSwitch === false : ctx.get('toolExecHosts')?.allowHostSwitch === false)
  const matches = []
  for (const skill of await ctx.skills.list(lookup)) {
    const { name, description, resourceBase: base } = skill
    if (!skill.invocation?.modelInvocable || excluded.has(name)) continue
    if (pinned && base && base.kind !== 'url' && !(base.kind === 'directory' && base.host === host.id)) continue
    const haystack = `${name} ${description}`.toLowerCase()
    if (terms.every(word => haystack.includes(word))) {
      matches.push({ name, description: description.replace(/\s+/g, ' ').slice(0, 180) })
    }
  }
  signal.throwIfAborted()
  const exact = query.trim().toLowerCase()
  matches.sort((a, b) => Number(b.name === exact) - Number(a.name === exact))
  return { matches: matches.slice(0, 8), more: matches.length > 8 }
}

export function registerPlannerSkills(ctx, _host, config = {}) {
  const mode = config.skillMode ?? 'on-demand'
  if (mode === 'off') {
    ctx.tools.restrict({ deny: ['skill'] })
    return
  }
  if (mode === 'native') return applyNative(ctx, config)
  if (mode !== 'on-demand') throw new Error('skillMode must be on-demand, off or native')

  // DSH 0.3 installs the explicit /name listener first, catalog publisher second.
  // Capture *only this invocation's* contributions, never patch a shared service.
  // Keep native gesture provenance, user-only access and named loader validation.
  let loader
  const hooks = []
  applyNative({
    workingDirectory: ctx.workingDirectory, skills: ctx.skills, get: key => ctx.get(key),
    tools: { register(tool) { loader = tool } },
    on(event, fn) { hooks.push({ event, fn }) },
  }, config)
  if (loader?.name !== 'skill' || hooks.length !== 2 || hooks.some(h => h.event !== 'agent/pre-step')) {
    throw new Error('Unsupported DSH skill registration; check the 0.3 skill adapter.')
  }
  const excluded = new Set(config.excludedSkills)
  const tool = defineTool({
    name: 'skill', host: 'independent', parameters, description,
    async execute(args, exec) {
      if ((args.name === undefined) === (args.query === undefined)) throw new Error('Supply exactly one of name or query.')
      if (!exec.agent) throw new Error('Skill lookup requires an agent scope.')
      return args.name !== undefined ? loader.execute(args, exec) : search(ctx, excluded, args.query, exec)
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (args, value) => args.name !== undefined ? loader.output.render(args, value)
        : [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall(args) {
      return args.name !== undefined ? loader.presentCall(args)
        : { card: 'generic', title: 'Find skills', kind: 'read', rawInput: args.query }
    },
  })
  demandTools.add(tool)
  ctx.tools.register(tool)
  ctx.on(hooks[0].event, hooks[0].fn)
}

// The child uses the same admitted lookup as its parent, including remote
// workspace, session exclusions, host guards, and tool result redaction.
export function registerExecutorSkill(scope, { agent, toolContext, signal }) {
  const registry = agent?.ctx?.tools, step = toolContext?.toolStep
  const entry = registry?.get?.('skill', agent)
  if (!entry || !demandTools.has(entry.origin ?? entry) || !step?.declares(entry)) return
  const tool = defineTool({
    name: 'skill', host: 'independent', parameters, description,
    async execute(args, exec) {
      const bound = AbortSignal.any([signal, exec.signal])
      bound.throwIfAborted()
      if (registry.get('skill', agent) !== entry || !step.declares(entry)) throw new Error('Skill admission changed.')
      const id = randomUUID()
      const batch = await registry.execute({ agent, toolStep: step, signal: bound, maxParallelToolCalls: 1,
        calls: [{ type: 'tool-call', id, name: 'skill', arguments: JSON.stringify(args) }] })
      bound.throwIfAborted()
      const item = batch.results?.[0]
      if (item?.callId !== id || batch.results.length !== 1 || batch.concluded) throw new Error('Unconfirmed skill result.')
      const text = item.result.content.filter(c => c.type === 'text').map(c => c.text).join('\n')
      if (item.result.isError) throw new Error(text || 'Skill call refused.')
      return text
    },
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
  })
  scope.tools.register(tool)
  return tool
}
