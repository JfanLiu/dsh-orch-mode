import { throwIfAborted } from './orch-abort.js'

/** Inline operators are a subset of the *outer step's* admitted DSH tools. */
const READ = new Set(['read', 'glob', 'grep'])
const SHELL = new Set(['bash', 'pwsh'])
const MUTATE = new Set(['write', 'edit', ...SHELL])
const INTERNAL = ['sandbox_permissions', 'justification', 'run_in_background']
// User authority stays with the planner, and nested delegation/goal/plan controls stay planner-only.
const RESERVED = new Set([
  'ask_user_question', 'request_secret', 'exit_plan_mode', 'orch_work', 'orch_delegate',
  'subagent', 'subagent_fork', 'workflow', 'run_code', 'send_message', 'job_kill', 'plugin_manager',
  'plugin_market', 'schedule_view', 'schedule_create', 'schedule_edit', 'create_goal', 'update_goal',
  'memory_remember', 'memory_forget',
])
const READ_ONLY = new Set(['read_image', 'web_search', 'web_fetch', 'session_search', 'session_event_search', 'session_event_read'])
const REPORT_NAME = 'report_to_planner'
const failure = text => ({ isError: true, content: [{ type: 'text', text }], stop: true })
const recoverableFailure = text => ({ isError: true, content: [{ type: 'text', text }], stop: false })
const HARD_FAILURE_CODES = new Set([
  'PERMISSION_DENIED', 'POLICY_DENIED', 'SANDBOX_DENIED',
  'USER_DENIED', 'APPROVAL_DENIED', 'APPROVAL_REJECTED', 'DENIED', 'ABORTED',
])
const HARD_FAILURE_PATTERNS = [
  /\[sandbox:\s*[^\]]*denied/i,
  /\b(?:permission|approval|policy)\s+(?:was\s+)?(?:denied|rejected|refused)\b/i,
  /\b(?:user|operator)\s+(?:denied|rejected|declined|refused|cancelled|canceled)\b/i,
  /\bdenied\s+by\s+(?:user|policy|sandbox|permission|guard|approval)\b/i,
  /\bblocked\s+by\s+(?:sandbox|policy|permission|guard)\b/i,
  /\brequires?\s+(?:user\s+)?(?:approval|permission|confirmation)\b/i,
  /\boutside\s+the\s+session\s+workspace\b/i,
]

export function isHardOperatorFailure(result) {
  if (!result || result.isError !== true) return false
  if (result.value?.sandbox?.denied === true) return true
  const code = typeof result.error?.code === 'string' ? result.error.code
    : typeof result.code === 'string' ? result.code : ''
  if (code && HARD_FAILURE_CODES.has(code.toUpperCase())) return true
  const text = Array.isArray(result.content)
    ? result.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
    : ''
  if (!text) return false
  return HARD_FAILURE_PATTERNS.some(re => re.test(text))
}

export const serviceOf = (ctx, key) => typeof ctx?.get === 'function' ? ctx.get(key) : ctx?.[key]

export function operatorBox({ agent, toolContext, allowedTools, access, signal }) {
  const realm = agent.ctx
  const registry = serviceOf(realm, 'tools')
  const fs = serviceOf(realm, 'fs')
  const sandbox = serviceOf(realm, 'sandboxPolicy')
  const directory = serviceOf(realm, 'workingDirectory')
  const admitted = toolContext?.agent === agent ? toolContext.toolSet : undefined
  const requested = allowedTools == null ? null : new Set(allowedTools)
  const policy = () => sandbox?.resolve({ session: agent.session })

  function denial(name, standing = undefined) {
    if (requested !== null && !requested.has(name)) return 'not in the delegation tool list'
    if (RESERVED.has(name) || name.startsWith('agent_teams_')) return 'reserved for the planner'
    if (access !== 'workspace' && name !== REPORT_NAME && name !== 'orch_memory' && name !== 'read_dsh_session' && !READ.has(name) && !READ_ONLY.has(name)) {
      return 'not available in read-only delegations'
    }
    if (!admitted || !registry?.schemas || !registry.execute) return 'no active DSH tool admission'
    if (name === REPORT_NAME) return
    const tool = registry.executable?.(name, agent, admitted)
    if (!tool) return 'not admitted by the parent DSH step'
    if (!READ.has(name) && !MUTATE.has(name)) return
    if (!fs?.resolve || !fs.contains || !fs.processPath || !directory?.get) return 'workspace path checks are unavailable'
    const p = standing ?? policy()
    if (!p?.workspaceRoot || !['read-only', 'workspace-write', 'danger-full-access'].includes(p.mode)) return 'no resolved DSH workspace policy'
    if (READ.has(name)) return
    if (p.mode === 'read-only') return 'blocked by the session’s read-only DSH file policy'
    // The native tool resolves the session's standing permission and sandbox itself,
    // including platform-specific backends. Do not add host-shape checks here: they
    // only mis-report Windows and other non-default sandbox configurations.
  }

  const canReport = () => !denial(REPORT_NAME)
  const REPORT = {
    name: REPORT_NAME,
    description: 'Record a meaningful milestone without ending this delegation. It appears on the live card and is included in the final result to the planner. It does not wait for or receive a reply.',
    parameters: { type: 'object', properties: {
      summary: { type: 'string', description: 'What you completed and what remains.' },
      question: { type: 'string', description: 'Optional non-blocking question for the planner.' },
    }, required: ['summary'] },
  }

  function schemas() {
    if (!admitted || !registry?.schemas || !registry.execute) return []
    return [...(canReport() ? [REPORT] : []), ...registry.schemas(agent, admitted).filter(s => s.name !== REPORT_NAME && !denial(s.name)).map(s => {
      const parameters = structuredClone(s.parameters)
      for (const k of INTERNAL) delete parameters.properties?.[k]
      if (Array.isArray(parameters.required)) parameters.required = parameters.required.filter(k => !INTERNAL.includes(k))
      if (SHELL.has(s.name) && parameters.properties?.timeoutMs) {
        parameters.properties.timeoutMs.description = 'Foreground timeout in milliseconds. Inline delegations do not retain background commands.'
      }
      return { name: s.name, description: s.description, parameters }
    })]
  }

  async function execute(call) {
    const name = call.name
    if (name === REPORT_NAME && canReport()) {
      throwIfAborted(signal)
      let report
      try { report = JSON.parse(call.arguments) } catch { return recoverableFailure('Not executed: the report was not valid JSON.') }
      const summary = typeof report?.summary === 'string' ? report.summary.trim().slice(0, 2000) : ''
      if (!summary) return recoverableFailure('Not executed: a progress report needs a summary.')
      const question = typeof report?.question === 'string' ? report.question.trim().slice(0, 500) : ''
      return { isError: false, stop: false, content: [{ type: 'text', text: 'Progress recorded. Continue the work; the planner receives it with this delegation’s result.' }], report: { summary, question } }
    }
    const unavailable = denial(name)
    if (unavailable) return failure(`Not executed (${name}): ${unavailable}.`)
    let args
    try { args = JSON.parse(call.arguments) } catch { return recoverableFailure('Not executed: tool arguments were not valid JSON.') }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      return recoverableFailure('Not executed: tool arguments must be a JSON object.')
    }
    if (INTERNAL.some(k => Object.hasOwn(args, k))) {
      return failure('Not executed: use ordinary arguments only, without permission overrides or background execution.')
    }
    if (name === 'orch_memory') {
      for (const k of ['range', 'query', 'scope']) {
        if (args[k] === null || (typeof args[k] === 'string' && args[k].trim() === '')) delete args[k]
      }
      for (const k of ['refs', 'pages']) {
        if (args[k] === null || (Array.isArray(args[k]) && args[k].length === 0)) delete args[k]
      }
      if (args.limit === null) delete args.limit
      if (Array.isArray(args.pages)) {
        args.pages = args.pages.map(p => {
          if (!p || typeof p !== 'object' || Array.isArray(p)) return p
          const copy = { ...p }
          if (copy.offset === null) delete copy.offset
          if (copy.end === null) delete copy.end
          return copy
        })
      }
    }
    if (READ.has(name) || MUTATE.has(name)) {
      const key = SHELL.has(name) ? 'workdir' : name === 'glob' || name === 'grep' ? 'path' : 'file_path'
      const hasDefaultDir = SHELL.has(name) || name === 'glob' || name === 'grep'
      const rawPath = hasDefaultDir && typeof args[key] === 'string' && !args[key].trim() ? undefined : args[key]
      const path = rawPath ?? (hasDefaultDir ? '.' : undefined)
      if (typeof path !== 'string' || !path || path.includes('\0')) return recoverableFailure('Not executed: expected a workspace path.')
      const cwd = directory.get(agent.session)
      if (!cwd) return failure('Not executed: the Session working directory is unavailable.')
      const p = policy()
      if (!p || denial(name, p)) return failure('Not executed: tool admission or workspace policy changed.')
      const target = await fs.resolve(path, { cwd, signal })
      if (p.mode !== 'danger-full-access') {
        const root = await fs.resolve(p.workspaceRoot, { signal })
        if (!fs.contains(root, target)) return failure('Not executed: the resolved path is outside the Session workspace.')
      }
      const current = policy()
      if (current?.mode !== p.mode || current?.workspaceRoot !== p.workspaceRoot || denial(name, current)) {
        return failure('Not executed: tool admission or workspace policy changed.')
      }
      args[key] = fs.processPath(target)
    }
    // No synthetic permission request: rc.5 resolves standing access for this
    // same Agent inside each native tool, with pre-execute policy and guards intact.
    throwIfAborted(signal)
    const batch = await registry.execute({ agent, signal, toolSet: admitted, calls: [{ ...call, arguments: JSON.stringify(args) }], maxParallelToolCalls: 1 })
    const answer = batch.results?.[0]
    if (batch.results?.length !== 1 || answer?.callId !== call.id || !Array.isArray(answer.result?.content)) {
      throw new Error('DSH did not return a correlated operator result; verify the workspace before retrying.')
    }
    const { result } = answer
    if (!result.isError && SHELL.has(name) && ['background', 'promoted'].includes(result.value?.kind)) {
      const jobs = serviceOf(realm, 'jobs'), id = result.value.jobId
      const retained = `DSH job ${id} may still be active; inspect it before continuing.`
      try {
        jobs.kill(id, agent.id, 'Inline delegation does not retain background commands')
        const view = await jobs.wait(id, 5000, agent.id)
        if (['running', 'stopping'].includes(view.status)) return failure(retained)
      } catch { return failure(retained) }
      return failure('DSH promoted the command on timeout. The job has stopped; verify partial changes before retrying.')
    }
    const shouldStop = batch.concluded === true || (result.isError === true && isHardOperatorFailure(result))
    return { isError: result.isError, content: result.content, additionalContexts: batch.additionalContexts, stop: shouldStop }
  }
  return { denial, schemas, execute }
}
