import { tagColors } from './orch-board.js'
import { registerPlannerSkills } from './orch-skills.js'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { runNativeExecutor } from './orch-native.js'
import { registerMemTool } from './orch-mem.js'
import { isExternalMcpTool, isPlannerBlockedTool, plannerBlockedErrorText } from './orch-policy.js'
import { DEFAULT_MAX_ITERATIONS, DEFAULT_MAX_TOOL_CALLS } from './orch-budget.js'

const PLANNER_META_TOOLS = new Set(['orch_work', 'orch_memory', 'mem'])

export function wrapPlannerToolExecution(registry, host) {
  if (!registry || typeof registry.execute !== 'function') return () => {}
  const original = registry.execute
  const wrapped = async function wrappedPlannerExecute(req, ...rest) {
    const agent = req?.agent
    const session = agent?.session
    if (!session || !Array.isArray(req?.calls) || !host?.attached?.(session) || host?.allowedOperator?.(agent)) {
      return original.call(this, req, ...rest)
    }
    const readonly = host.plannerPolicy?.(session)?.mode === 'readonly'
    const allowedCalls = []
    const blockedById = new Map()
    for (const call of req.calls) {
      const name = typeof call?.name === 'string' ? call.name : ''
      if (!name || PLANNER_META_TOOLS.has(name)) {
        allowedCalls.push(call)
        continue
      }
      const isWrite = isPlannerBlockedTool(name) || isExternalMcpTool(name)
      if (readonly && isWrite) {
        try { host.recordPlannerStat?.(session, 'plannerBlocked', 1) } catch {}
        blockedById.set(call.id, {
          callId: call.id,
          name,
          result: { isError: true, content: [{ type: 'text', text: plannerBlockedErrorText(name) }] },
        })
      } else {
        try { host.recordPlannerStat?.(session, isWrite ? 'plannerWrite' : 'plannerRead', 1) } catch {}
        allowedCalls.push(call)
      }
    }
    if (blockedById.size === 0) return original.call(this, req, ...rest)
    if (allowedCalls.length === 0) {
      return {
        results: req.calls.map(c => blockedById.get(c.id)),
        concluded: false,
      }
    }
    const batch = await original.call(this, { ...req, calls: allowedCalls }, ...rest)
    const allowedById = new Map((batch?.results ?? []).map(item => [item.callId, item]))
    return {
      ...batch,
      results: req.calls.map(c => blockedById.get(c.id) ?? allowedById.get(c.id)).filter(Boolean),
    }
  }
  registry.execute = wrapped
  return () => {
    if (registry.execute === wrapped) registry.execute = original
  }
}

export const name = 'dsh-orch-mode/tools'
export const inject = ['tools', 'systemPrompt', 'dshOrchMode', 'llm', 'agents', 'skills', 'workingDirectory']

export const ORCH_GUIDANCE = 'You are the planner. Address the latest user intent directly; use your own tools for quick checks or small edits, and delegate noisy, heavy, or parallel work via orch_work (event-driven; handoffs wake you automatically, do not poll). Use orch_wait to sync, steer, or cancel running executors, and mem to inspect x: evidence when verification matters.' +
  '\nKeep the executor board clear with concise task titles and tags at meaningful milestones. Roster changes (create/rename/remove/restore) require user authorization. Verify exact resolved target paths before deleting or moving sensitive directories, and never expose secrets.'

const output = { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }

const tagSchema=description=>({type:'array',description,items:{type:'object',properties:{
  text:{type:'string',required:true},color:{type:'string',enum:tagColors},
},additionalProperties:false}})

export function apply(ctx, config = {}) {
  const host = ctx.dshOrchMode
  ctx.systemPrompt.section({ name: 'dsh-orch-mode', order: 640, text: ORCH_GUIDANCE, interpolate: false })
  registerPlannerSkills(ctx, host, config)
  registerMemTool(ctx, host)
  ctx.tools.guard(({agent,name}) => {
    if (!agent || !host.attached(agent.session) || host.allowedOperator(agent) || PLANNER_META_TOOLS.has(name)) return
    const write = isPlannerBlockedTool(name) || isExternalMcpTool(name)
    const denied = write && host.plannerPolicy(agent.session).mode === 'readonly'
    host.recordPlannerStat(agent.session, denied ? 'plannerBlocked' : write ? 'plannerWrite' : 'plannerRead', 1)
    if (denied) return plannerBlockedErrorText(name)
  })
  ctx.tools.register(defineTool({
    name: 'orch_manage',
    description: 'List executors/models, elapsed time, call counts and last tool phase without consuming results; with explicit user authorization, create (omit unspecified models), rename (executor + new_name, preserves session) or remove (回收: frees slot, archives without erasing history; main cannot be removed), or restore a retired executor by name or archive ID. One edit per call. Collect pending work first. Tag existing executors freely with visible progress, milestones or blockers as work evolves. tag replaces only supplied fields: tags ([] clears), task (latest public title; empty clears). Keep labels current on handoff. Tags are annotations, not runtime state. Do not include secrets.',
    parameters: {
      action: {type:'string',enum:['list','create','tag','rename','remove','restore'],required:true},
      archived: {type:'boolean',description:'list only: true lists retired executors instead of active ones.'},
      group: {type:'boolean',description:'create: reuse a pristine default slot for the first member (default true); false always appends.'},
      executor: {type:'string',description:'rename/remove: current name. restore: archived name or ID from list.'},
      new_name: {type:'string',description:'rename: exact new name requested by the user.'},
      executors: {type:'array',items:{type:'object',properties:{
        name:{type:'string',required:true},duty:{type:'string'},model:{type:'string',description:'Native model ID. Omit to inherit.'},
        task:{type:'string',description:'Latest public task title, up to 48 characters; separate from tags.'},
        tags:tagSchema('Concise public labels. Comparisons are fine. Whitespace and duplicates are normalized; oversized sets are abbreviated. [] clears.'),
      },additionalProperties:false}},
    },
    isConcurrencySafe:()=>false,
    async execute(args,{agent}) {
      try { return JSON.parse(JSON.stringify(await host.manage(agent,args))) }
      catch(e) { return {error:e.message} }
    },output,
  }))
  ctx.tools.register(defineTool({
    name:'orch_wait',
    description:'Control one running delegation by executor or dispatch task ID. steer: queue an instruction at the next step; does not interrupt tools. cancel: stop it; stopping is not confirmation and prior effects remain. poll: immediate status without consumption. Optional waits: any (default), all, target. Results arrive automatically. On interrupted, address the user first. Keep partial results; do not resubmit.',
    parameters:{
      mode:{type:'string',enum:['any','all','target','poll','cancel','steer']},
      action:{type:'string',description:'Alias for mode; omit when using mode.'},
      executor:{type:'string',description:'Name for target/cancel/steer; optional for poll.'},
      task:{type:'string',description:'Dispatch ID returned by orch_work, not its public title. If both supplied they must match.'},
      instruction:{type:'string',description:'steer only: correction to current work, up to 4000 characters.'},
      timeout_ms:{type:'integer',description:'Soft deadline in ms for any/all/target only (1–900000, default 60000). Does not cancel work.'},
    },timeoutMs:920000,
    isConcurrencySafe:()=>false,
    async execute({mode,action,executor,task,instruction,timeout_ms},{agent,signal,callId}) {
      if(mode && action && mode!==action) return {error:'Conflicting mode and action. No control sent.'}
      const operation=mode || action || 'any'
      try { return JSON.parse(JSON.stringify(await host.wait(agent,operation,signal,callId,executor,timeout_ms??undefined,{task,instruction}))) }
      catch(error) { if (error.code==='invalid-input') return {error:error.message}; throw error }
    },output,
  }))
  ctx.tools.register(defineTool({
    name: 'orch_work',
    description: 'Start a task and immediately return its ID, not its outcome. Completion automatically wakes you or joins your next step. Continue other work or end the turn; no wait call needed. One task per executor until its handoff arrives. Keep parallel writes disjoint.',
    parameters: {
      executor: {type:'string',description:'Required by name when multiple executors exist.'},
      background: {type:'boolean',description:'Teams only. Omit unless the user explicitly asks to run in the background beyond this turn. Report pending work; no automatic wakeup.'},
      task: {type:'string',description:'Short public title in the user language (48 chars). No secrets or runtime status.'},
      title: {type:'string',description:'Alias if task omitted.'},
      tags:tagSchema('Optional: replace public labels with verified milestones or blockers. Omit or [] to keep. No secrets.'),
      ephemeral: {type:'boolean',description:'Optional fast-lane one-shot run: skips prior executor history and does not persist this run back.'},
      max_iterations: {type:'integer',description:`Optional delegation iteration cap (1–120; default ${DEFAULT_MAX_ITERATIONS}).`},
      max_tool_calls: {type:'integer',description:`Optional delegation tool-call cap (0–200; default ${DEFAULT_MAX_TOOL_CALLS}).`},
      instruction: { type: 'string', required: true, description: 'Message for the persistent executor. Include constraints or answer its question.' },
    },
    timeoutMs: 15 * 60 * 1000,
    isConcurrencySafe: () => false,
    async execute(args, toolContext) {
      try {
        const reply = await host.run({ args: { mode: 'autonomous', teamDispatch:true, background:args.background, ephemeral:args.ephemeral===true, executor:args.executor, task:args.task, title:args.title, tags:args.tags,
          ...(args.max_iterations === undefined ? {} : { max_iterations: args.max_iterations }),
          ...(args.max_tool_calls === undefined ? {} : { max_tool_calls: args.max_tool_calls }),
          instruction: args.instruction }, toolContext, context: ctx, runExecutor: runNativeExecutor })
        // Optional host metadata may be undefined; DSH requires lossless JSON.
        const { process: _actions, ...handoff } = reply
        return JSON.parse(JSON.stringify({ ...handoff, role: 'executor' }))
      }
      catch (e) {
        if (!['invalid-input', 'unavailable', 'orch-busy'].includes(e?.code)) throw e
        return { role: 'executor', status: 'error', text: e.message }
      }
    },
    output,
  }))
}
