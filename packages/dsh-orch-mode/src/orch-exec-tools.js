import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { throwIfAborted } from './orch-abort.js'
import { clipText } from './orch-exec-evidence.js'
import {
  MCP_GATEWAY_NAME,
  buildMcpGatewaySchema,
  collectExternalMcpCatalog,
  executeMcpGateway,
} from './orch-mcp-gateway.js'
import { isExternalMcpTool } from './orch-policy.js'

/** Inline operators are a subset of the *outer step's* admitted DSH tools. */
const READ = new Set(['read', 'glob', 'grep'])
const SHELL = new Set(['bash', 'pwsh'])
const MUTATE = new Set(['write', 'edit', ...SHELL])
const INTERNAL_ALWAYS = ['sandbox_permissions', 'justification']
const INTERNAL_NO_BG = [...INTERNAL_ALWAYS, 'run_in_background']
// User authority stays with the planner, and nested delegation/goal/plan controls stay planner-only.
const RESERVED = new Set([
  'ask_user_question', 'request_secret', 'exit_plan_mode', 'orch_work', 'orch_delegate',
  'subagent', 'subagent_fork', 'workflow', 'run_code', 'send_message', 'job_kill', 'plugin_manager',
  'plugin_market', 'schedule_view', 'schedule_create', 'schedule_edit', 'create_goal', 'update_goal',
  'memory_remember', 'memory_forget',
])
const READ_ONLY = new Set(['read_image', 'web_search', 'web_fetch', 'session_search', 'session_event_search', 'session_event_read', 'job_list'])
const REPORT_NAME = 'report_to_planner'
const BATCH_NAME = 'batch_ops'
const FOLD_NAME = 'fold_context'
const MAX_BATCH_OPS = 12
const BATCH_PARALLEL_READ = new Set(['read', 'read_image', 'glob', 'grep', 'orch_memory', 'job_list'])

export const SYNTHETIC_OPERATORS = Object.freeze(new Set([
  REPORT_NAME,
  BATCH_NAME,
  FOLD_NAME,
  MCP_GATEWAY_NAME,
]))

const IMAGE_MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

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

const isWslOrStoreStub = p => /[\\/](?:system32|sysnative|windowsapps)[\\/]/i.test(String(p ?? ''))
const isWindowsAppsDir = dir => /[\\/]Microsoft[\\/]WindowsApps[\\/]?$/i.test(String(dir ?? ''))
const psQuote = s => `'${String(s ?? '').replace(/'/g, "''")}'`

/**
 * Probe Windows POSIX shell engines and DSH bundled runtime fallbacks.
 */
export function detectWindowsRuntime({
  env = process.env,
  platform = process.platform,
  exists = existsSync,
  readDir = readdirSync,
} = {}) {
  if (platform !== 'win32') return null
  const safeExists = p => {
    if (!p || typeof p !== 'string') return false
    try { return Boolean(exists(p)) } catch { return false }
  }
  const pathRaw = env?.PATH ?? env?.Path ?? ''
  const pathEntries = String(pathRaw)
    .split(';')
    .map(s => s.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)

  const progFiles = env?.ProgramFiles || 'C:\\Program Files'
  const progFilesX86 = env?.['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const localAppData = env?.LOCALAPPDATA || ''

  const gitCandidates = [
    env?.DSH_GIT_BASH_PATH,
    join(progFiles, 'Git', 'bin', 'bash.exe'),
    join(progFiles, 'Git', 'usr', 'bin', 'bash.exe'),
    join(progFilesX86, 'Git', 'bin', 'bash.exe'),
    ...(localAppData ? [join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe')] : []),
    ...pathEntries.filter(d => /[\\/]git(?:[\\/]|$)/i.test(d)).map(d => join(d, 'bash.exe')),
  ].filter(p => typeof p === 'string' && p.length > 0 && !isWslOrStoreStub(p))
  const gitBash = gitCandidates.find(safeExists) ?? null

  const busyboxCandidates = [
    env?.DSH_BUSYBOX_PATH,
    ...pathEntries.flatMap(d => [join(d, 'busybox.exe'), join(d, 'busybox64.exe')]),
    ...(localAppData ? [join(localAppData, 'Microsoft', 'WinGet', 'Links', 'busybox.exe')] : []),
  ].filter(p => typeof p === 'string' && p.length > 0)

  if (localAppData) {
    const wingetPkgs = join(localAppData, 'Microsoft', 'WinGet', 'Packages')
    try {
      for (const entry of readDir(wingetPkgs)) {
        const dirName = typeof entry === 'string' ? entry : entry?.name
        if (typeof dirName === 'string' && /^frippery\.busybox-w32/i.test(dirName)) {
          busyboxCandidates.push(join(wingetPkgs, dirName, 'busybox.exe'), join(wingetPkgs, dirName, 'busybox64.exe'))
        }
      }
    } catch {}
  }
  const busybox = busyboxCandidates.find(safeExists) ?? null

  const dshHome = env?.DSH_HOME || (safeHome() ? join(safeHome(), '.dsh') : '')
  const bundledPyDir = dshHome ? join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python') : ''
  const bundledPython = bundledPyDir && safeExists(join(bundledPyDir, 'python.exe')) ? join(bundledPyDir, 'python.exe') : null
  const bundledNodeBin = dshHome ? join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'node', 'bin') : ''
  const bundledNode = bundledNodeBin && safeExists(join(bundledNodeBin, 'node.exe')) ? join(bundledNodeBin, 'node.exe') : null

  const hasHostPython = pathEntries.some(d => !isWindowsAppsDir(d) && safeExists(join(d, 'python.exe')))
  const hasHostNode = pathEntries.some(d => safeExists(join(d, 'node.exe')))
  const fallbackDirs = []
  if (!hasHostPython && bundledPython) fallbackDirs.push(bundledPyDir)
  if (!hasHostNode && bundledNode) fallbackDirs.push(bundledNodeBin)

  return { gitBash, busybox, bundledPython, bundledNode, fallbackDirs }
}

function safeHome() {
  try { return homedir() } catch { return '' }
}

let defaultWindowsRuntime
function getDefaultWindowsRuntime() {
  if (defaultWindowsRuntime === undefined) defaultWindowsRuntime = detectWindowsRuntime()
  return defaultWindowsRuntime
}

export function buildWindowsPwshCommand({ command, shellBackend = null, runtime = null }) {
  const fallbackDirs = Array.isArray(runtime?.fallbackDirs) ? runtime.fallbackDirs.filter(Boolean) : []
  const preludeParts = []
  if (fallbackDirs.length > 0) {
    const quotedDirs = fallbackDirs.map(psQuote).join(', ')
    preludeParts.push(
      `$__dsh_dirs = @(${quotedDirs}); $__dsh_p = @(); $__dsh_ins = $false; `
      + `foreach ($__dsh_e in ($env:PATH -split ';')) { `
      + `if (-not $__dsh_ins -and $__dsh_e -like '*\\Microsoft\\WindowsApps*') { foreach ($__dsh_d in $__dsh_dirs) { if (($env:PATH -split ';') -notcontains $__dsh_d) { $__dsh_p += $__dsh_d } }; $__dsh_ins = $true }; `
      + `if ($__dsh_e) { $__dsh_p += $__dsh_e } }; `
      + `if (-not $__dsh_ins) { foreach ($__dsh_d in $__dsh_dirs) { if ($__dsh_p -notcontains $__dsh_d) { $__dsh_p += $__dsh_d } } }; `
      + `$env:PATH = ($__dsh_p -join ';')`
    )
  }
  if (shellBackend && runtime?.bundledPython) {
    preludeParts.push(`$env:DSH_BUNDLED_PYTHON = ${psQuote(runtime.bundledPython)}`)
  }
  const prelude = preludeParts.length ? `${preludeParts.join('; ')}; ` : ''
  if (!shellBackend) return prelude ? `${prelude}${command}` : command
  const encoded = Buffer.from(command, 'utf8').toString('base64')
  const git = shellBackend.kind === 'git-bash'
  const flags = git ? "'-l'" : "'sh'"
  const env = git ? "$env:MSYS_NO_PATHCONV = '1'; $env:MSYS2_ARG_CONV_EXCL = '*'; " : ''
  return `${prelude}$__dsh_f = Join-Path $env:TEMP ('dsh-sh-' + [guid]::NewGuid().ToString('N') + '.sh'); $__dsh_rc = 1; try { [IO.File]::WriteAllBytes($__dsh_f, [Convert]::FromBase64String('${encoded}')); ${env}& ${psQuote(shellBackend.exe)} ${flags} $__dsh_f; $__dsh_rc = $LASTEXITCODE } finally { Remove-Item -LiteralPath $__dsh_f -Force -ErrorAction SilentlyContinue }; exit $__dsh_rc`
}

function appendShellTimingFooter(content, value, isError, elapsedMs) {
  if (!value || typeof value !== 'object') return content
  if (value.kind !== 'foreground' && typeof value.exitCode !== 'number') return content
  if (!Array.isArray(content) || !content.length) return content
  const dur = `${Math.max(0, elapsedMs / 1000).toFixed(1)}s`
  const lastIdx = content.findLastIndex(b => b?.type === 'text' && typeof b.text === 'string')
  if (lastIdx === -1) return content
  const text = content[lastIdx].text
  if (/\[(?:exit|duration|killed)\b/i.test(text.slice(-120))) {
    if (/\d+\.\ds\]$/.test(text.trimEnd())) return content
    const suffix = `${text.endsWith('\n') || !text ? '' : '\n'}[duration: ${dur}]`
    return content.map((b, i) => (i === lastIdx ? { ...b, text: text + suffix } : b))
  }
  const rc = typeof value.exitCode === 'number' ? value.exitCode : (isError ? 1 : 0)
  const suffix = `${text.endsWith('\n') || !text ? '' : '\n'}[exit ${rc}, ${dur}]`
  return content.map((b, i) => (i === lastIdx ? { ...b, text: text + suffix } : b))
}

export function operatorBox({
  agent, toolContext, allowedTools, access, mode = 'consult', signal,
  runtime = undefined, remainingBudget = undefined, executorSupportsImages = null,
}) {
  const realm = agent.ctx
  const registry = serviceOf(realm, 'tools')
  const fs = serviceOf(realm, 'fs')
  const sandbox = serviceOf(realm, 'sandboxPolicy')
  const directory = serviceOf(realm, 'workingDirectory')
  const admitted = toolContext?.agent === agent ? toolContext.toolSet : undefined
  const requested = allowedTools == null ? null : new Set(allowedTools)
  const policy = () => sandbox?.resolve({ session: agent.session })
  const allowBackground = access === 'workspace'
  const allowMultiTurn = mode !== 'step'
  const blockedInternal = allowBackground ? INTERNAL_ALWAYS : INTERNAL_NO_BG
  const winRuntime = runtime !== undefined ? runtime : (process.platform === 'win32' ? getDefaultWindowsRuntime() : null)
  const ownedJobs = new Set()

  const hasNativeBash = () => Boolean(admitted && registry?.executable?.('bash', agent, admitted))

  function externalMcpCatalog() {
    if (!admitted || !registry?.schemas) return { count: 0, byFullName: new Map(), byServer: new Map() }
    const eligible = registry.schemas(agent, admitted).filter(s => (
      isExternalMcpTool(s.name) && Boolean(registry.executable?.(s.name, agent, admitted))
    ))
    return collectExternalMcpCatalog(eligible)
  }

  function winBashBackend(standing = undefined) {
    if (hasNativeBash() || !winRuntime) return null
    if (denial('pwsh', standing, { ignoreRequested: true })) return null
    const p = standing ?? policy()
    if (p?.mode === 'danger-full-access') {
      if (winRuntime.gitBash) return { kind: 'git-bash', exe: winRuntime.gitBash }
      if (winRuntime.busybox) return { kind: 'busybox', exe: winRuntime.busybox }
      return null
    }
    if (p?.mode === 'workspace-write') {
      return winRuntime.busybox ? { kind: 'busybox', exe: winRuntime.busybox } : null
    }
    return null
  }

  const canRescueImage = () => typeof fs?.readBytes === 'function'
    && typeof serviceOf(realm, 'attachments')?.saveImage === 'function'
  const nativeImage = () => admitted && registry?.execute && registry.executable?.('read_image', agent, admitted)
  const IMAGE_SCHEMA = {
    name: 'read_image', description: 'Read an image in the active workspace.',
    parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] },
  }

  function denial(name, standing = undefined, { ignoreRequested = false } = {}) {
    if (!ignoreRequested && requested !== null && !requested.has(name)) return 'not in the delegation tool list'
    if ((name === BATCH_NAME || name === FOLD_NAME) && !allowMultiTurn) return 'not available in single-step delegations'
    if (name === MCP_GATEWAY_NAME && !allowMultiTurn && !requested?.has(MCP_GATEWAY_NAME)) return 'not available in single-step delegations'
    if (name === 'job_kill' && !allowBackground) return 'reserved for the planner'
    if ((RESERVED.has(name) && name !== 'job_kill') || name.startsWith('agent_teams_')) return 'reserved for the planner'
    if (access !== 'workspace' && name !== REPORT_NAME && name !== BATCH_NAME && name !== FOLD_NAME && name !== 'orch_memory' && name !== 'read_dsh_session' && !READ.has(name) && !READ_ONLY.has(name)) {
      return 'not available in read-only delegations'
    }
    if (name === 'read_image' && (nativeImage() || canRescueImage())) {
      if (!fs?.resolve || !fs.contains || !fs.processPath || !directory?.get) return 'workspace path checks are unavailable'
      const p = standing ?? policy()
      return p?.workspaceRoot && ['read-only', 'workspace-write', 'danger-full-access'].includes(p.mode)
        ? undefined : 'no resolved DSH workspace policy'
    }
    if (!admitted || !registry?.schemas || !registry.execute) return 'no active DSH tool admission'
    if (name === REPORT_NAME || name === BATCH_NAME || name === FOLD_NAME) return
    if (name === MCP_GATEWAY_NAME) {
      return externalMcpCatalog().count > 0 ? undefined : 'no external MCP servers are mounted in this session'
    }
    if (name === 'bash' && !hasNativeBash()) {
      const pwshDenied = denial('pwsh', standing, { ignoreRequested: true })
      if (pwshDenied) return pwshDenied
      return winBashBackend(standing) ? undefined : 'no sandbox-compatible POSIX shell available on this Windows host; use pwsh'
    }
    const tool = registry.executable?.(name, agent, admitted)
    if (!tool) return 'not admitted by the parent DSH step'
    if (!READ.has(name) && !MUTATE.has(name) && name !== 'read_image') return
    if (!fs?.resolve || !fs.contains || !fs.processPath || !directory?.get) return 'workspace path checks are unavailable'
    const p = standing ?? policy()
    if (!p?.workspaceRoot || !['read-only', 'workspace-write', 'danger-full-access'].includes(p.mode)) return 'no resolved DSH workspace policy'
    if (READ.has(name) || name === 'read_image') return
    if (p.mode === 'read-only') return 'blocked by the session’s read-only DSH file policy'
  }

  const canReport = () => !denial(REPORT_NAME)
  const canBatch = () => !denial(BATCH_NAME)
  const canFold = () => !denial(FOLD_NAME)
  const canWinBash = () => !hasNativeBash() && !denial('bash')

  const REPORT = {
    name: REPORT_NAME,
    description: 'Record a meaningful milestone without ending this delegation. It appears on the live card and is included in the final result to the planner. It does not wait for or receive a reply.',
    parameters: { type: 'object', properties: {
      summary: { type: 'string', description: 'What you completed and what remains.' },
      question: { type: 'string', description: 'Optional non-blocking question for the planner.' },
    }, required: ['summary'] },
  }

  const BATCH = {
    name: BATCH_NAME,
    description: `Execute 2–${MAX_BATCH_OPS} operator calls in one model turn to batch file reads, searches, or sequential edits without extra round-trips. Contiguous read-only operations (read, glob, grep, orch_memory) run concurrently; mutating operations (edit, write, bash, pwsh) run sequentially in order and stop on the first error by default.`,
    parameters: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
          description: `Ordered list of 1–${MAX_BATCH_OPS} operator calls.`,
          items: {
            type: 'object',
            properties: {
              tool: { type: 'string', description: 'Admitted operator name (e.g. read, glob, grep, orch_memory, edit, write, bash, pwsh).' },
              args: { type: 'object', description: 'Arguments object for that operator.' },
            },
            required: ['tool', 'args'],
          },
        },
        stop_on_error: {
          type: 'boolean',
          description: 'Halt remaining operations on the first error (default true). Set false for independent probes.',
        },
      },
      required: ['ops'],
    },
  }

  const FOLD = {
    name: FOLD_NAME,
    description: 'Fold older completed exploration or debugging turns in your working context into a concise summary while keeping recent turns intact (full raw outputs remain accessible via orch_memory). Use after high-noise investigation or when [meter] approaches a context/pricing threshold.',
    parameters: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Distilled findings, root causes, file paths, decisions, and key x:N evidence references from the older turns.',
        },
        keep_recent_turns: {
          type: 'integer',
          description: 'Number of most recent completed assistant/tool turn groups to keep verbatim (0–8, default 1).',
        },
      },
      required: ['summary'],
    },
  }

  function buildWinBashSchema() {
    const backend = winBashBackend()
    const engineLabel = backend?.kind === 'git-bash' ? 'Git Bash' : 'BusyBox POSIX sh'
    const properties = {
      description: {
        type: 'string',
        description: 'Clear, concise description of what this command does in active voice, 5-10 words.',
      },
      command: {
        type: 'string',
        description: `The POSIX shell script or command to execute via ${engineLabel}.`,
      },
      timeoutMs: {
        type: 'number',
        description: allowBackground
          ? 'Foreground timeout in milliseconds. Pass run_in_background: true for long-running servers or builds within this delegation.'
          : 'Foreground timeout in milliseconds. Inline delegations do not retain background commands.',
      },
      workdir: {
        type: 'string',
        description: 'Working directory for this command. Defaults to the session workspace.',
      },
      ...(allowBackground ? {
        run_in_background: {
          type: 'boolean',
          description: 'Run in the background within this delegation and return a job id (collect with job_output, stop with job_kill; automatically stopped if still running when this delegation ends).',
        },
      } : {}),
    }
    return {
      name: 'bash',
      description: `Execute a POSIX shell command on Windows (${engineLabel}: heredocs, pipes, sed/awk/grep, python/uv/rg/jq) under the active DSH workspace policy.`,
      parameters: { type: 'object', properties, required: ['description', 'command'] },
    }
  }

  function schemas() {
    if (!admitted || !registry?.schemas || !registry.execute) return !denial('read_image') ? [IMAGE_SCHEMA] : []
    const mcpCat = externalMcpCatalog()
    const useMcpGateway = mcpCat.count > 0 && !denial(MCP_GATEWAY_NAME)
    const native = registry.schemas(agent, admitted)
      .filter(s => {
        if (SYNTHETIC_OPERATORS.has(s.name)) return false
        // Lazy-load external MCP schemas behind mcp_gateway unless explicitly named in allowedTools.
        if (isExternalMcpTool(s.name) && !(requested !== null && requested.has(s.name))) return false
        return !denial(s.name)
      })
      .map(s => {
        const parameters = structuredClone(s.parameters)
        for (const k of blockedInternal) delete parameters.properties?.[k]
        if (Array.isArray(parameters.required)) parameters.required = parameters.required.filter(k => !blockedInternal.includes(k))
        if (SHELL.has(s.name) && parameters.properties?.timeoutMs) {
          parameters.properties.timeoutMs.description = allowBackground
            ? 'Foreground timeout in milliseconds. Pass run_in_background: true for long-running servers or builds within this delegation (automatically stopped when this delegation ends).'
            : 'Foreground timeout in milliseconds. Inline delegations do not retain background commands.'
        }
        return { name: s.name, description: s.description, parameters }
      })
    return [
      ...(canReport() ? [REPORT] : []),
      ...(canBatch() ? [BATCH] : []),
      ...(canFold() ? [FOLD] : []),
      ...(canWinBash() ? [buildWinBashSchema()] : []),
      ...(useMcpGateway ? [buildMcpGatewaySchema(mcpCat)] : []),
      ...(!denial('read_image') && !native.some(s => s.name === 'read_image') ? [IMAGE_SCHEMA] : []),
      ...native,
    ]
  }

  function visibleContentText(content) {
    return Array.isArray(content)
      ? content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
      : ''
  }

  async function tryRescueReadImageForVisionExecutor(resolvedTarget, displayPath) {
    if (!resolvedTarget || typeof fs?.readBytes !== 'function') return null
    const attachments = serviceOf(realm, 'attachments')
    if (!attachments || typeof attachments.saveImage !== 'function') return null
    try {
      const ext = extname(displayPath).toLowerCase()
      const mediaType = IMAGE_MIME_BY_EXT[ext] ?? 'image/png'
      const byteCap = Math.min(
        attachments.imageLimits?.maxImageBytes ?? 20 * 1024 * 1024,
        attachments.imageLimits?.maxMessageImageBytes ?? 20 * 1024 * 1024,
      )
      const data = await fs.readBytes(resolvedTarget, signal, byteCap)
      const saved = await attachments.saveImage({
        data,
        mediaType,
        name: basename(displayPath),
      })
      if (!saved?.attachmentId) return null
      const summary = `Read image ${displayPath} (${saved.mediaType ?? mediaType}, ${saved.width ?? '?'}x${saved.height ?? '?'})`
      return {
        isError: false,
        stop: false,
        content: [
          { type: 'text', text: summary },
          { type: 'image', attachment: saved },
        ],
      }
    } catch {
      return null
    }
  }

  async function dispatchExternalMcpTool(outerCallId, fullName, mcpArgs) {
    if (access !== 'workspace') return failure('Not executed: external MCP tools require workspace access.')
    if (!admitted || !registry?.executable?.(fullName, agent, admitted)) {
      return failure(`Not executed (${fullName}): not admitted by the parent DSH step.`)
    }
    throwIfAborted(signal)
    const callId = `${outerCallId || randomUUID()}:mcp`
    const batch = await registry.execute({
      agent,
      signal,
      toolSet: admitted,
      calls: [{ id: callId, name: fullName, arguments: JSON.stringify(mcpArgs) }],
      maxParallelToolCalls: 8,
    })
    const answer = batch.results?.[0]
    if (batch.results?.length !== 1 || answer?.callId !== callId || !Array.isArray(answer.result?.content)) {
      throw new Error('DSH did not return a correlated MCP operator result.')
    }
    const { result } = answer
    const shouldStop = batch.concluded === true || (result.isError === true && isHardOperatorFailure(result))
    return { isError: result.isError, content: result.content, additionalContexts: batch.additionalContexts, stop: shouldStop }
  }

  async function executeSingle(call) {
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
    if (name === FOLD_NAME && canFold()) {
      throwIfAborted(signal)
      let fold
      try { fold = JSON.parse(call.arguments) } catch { return recoverableFailure('Not executed: fold_context arguments were not valid JSON.') }
      const summary = typeof fold?.summary === 'string' ? fold.summary.trim().slice(0, 8000) : ''
      if (summary.length < 10) return recoverableFailure('Not executed: fold_context requires a concise non-empty summary (>= 10 chars).')
      const rawKeep = fold?.keep_recent_turns
      const keepRecentTurns = rawKeep === undefined || rawKeep === null
        ? 1
        : (Number.isSafeInteger(rawKeep) && rawKeep >= 0 && rawKeep <= 8 ? rawKeep : null)
      if (keepRecentTurns === null) {
        return recoverableFailure('Not executed: keep_recent_turns must be an integer from 0 through 8.')
      }
      return {
        isError: false,
        stop: false,
        foldRequest: { summary, keepRecentTurns },
        content: [{ type: 'text', text: 'Context fold requested.' }],
      }
    }
    if (name === MCP_GATEWAY_NAME && !denial(MCP_GATEWAY_NAME)) {
      throwIfAborted(signal)
      return executeMcpGateway({
        rawArguments: call.arguments,
        catalog: externalMcpCatalog(),
        dispatchNative: (fullName, mcpArgs) => dispatchExternalMcpTool(call.id, fullName, mcpArgs),
      })
    }

    const unavailable = denial(name)
    if (unavailable) return failure(`Not executed (${name}): ${unavailable}.`)
    let args
    try { args = JSON.parse(call.arguments) } catch { return recoverableFailure('Not executed: tool arguments were not valid JSON.') }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      return recoverableFailure('Not executed: tool arguments must be a JSON object.')
    }
    if (blockedInternal.some(k => Object.hasOwn(args, k))) {
      return failure('Not executed: use ordinary arguments only, without permission overrides or background execution.')
    }
    if (name === 'job_kill') {
      const jobId = typeof args.job_id === 'string' ? args.job_id.trim() : ''
      if (!jobId || !ownedJobs.has(jobId)) {
        return recoverableFailure('Not executed: job_kill in an executor delegation may only stop background jobs started during this delegation.')
      }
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
    let syntheticShellBackend = null
    let resolvedReadTarget = null
    if (READ.has(name) || MUTATE.has(name) || name === 'read_image') {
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
      resolvedReadTarget = target
      args[key] = fs.processPath(target)
      if (name === 'bash' && !hasNativeBash()) {
        syntheticShellBackend = winBashBackend(current)
        if (!syntheticShellBackend) return failure('Not executed: tool admission or workspace policy changed.')
      }
    }

    if (name === 'read_image' && !nativeImage()) {
      throwIfAborted(signal)
      return await tryRescueReadImageForVisionExecutor(resolvedReadTarget, args.file_path)
        ?? recoverableFailure('Unable to read image.')
    }

    let dispatchName = name
    let dispatchArgs = args
    if (syntheticShellBackend) {
      if (typeof args.command !== 'string' || !args.command.trim()) {
        return recoverableFailure('Not executed: bash requires a non-empty command string.')
      }
      dispatchName = 'pwsh'
      dispatchArgs = {
        description: typeof args.description === 'string' && args.description.trim() ? args.description : 'Run POSIX shell command',
        command: buildWindowsPwshCommand({ command: args.command, shellBackend: syntheticShellBackend, runtime: winRuntime }),
        ...(args.workdir !== undefined ? { workdir: args.workdir } : {}),
        ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
        ...(allowBackground && args.run_in_background !== undefined ? { run_in_background: args.run_in_background } : {}),
      }
    } else if (name === 'pwsh' && winRuntime?.fallbackDirs?.length > 0 && typeof args.command === 'string') {
      dispatchArgs = {
        ...args,
        command: buildWindowsPwshCommand({ command: args.command, shellBackend: null, runtime: winRuntime }),
      }
    }

    throwIfAborted(signal)
    const tStart = Date.now()
    const batch = await registry.execute({
      agent,
      signal,
      toolSet: admitted,
      calls: [{ ...call, name: dispatchName, arguments: JSON.stringify(dispatchArgs) }],
      maxParallelToolCalls: 8,
    })
    const elapsedMs = Date.now() - tStart
    const answer = batch.results?.[0]
    if (batch.results?.length !== 1 || answer?.callId !== call.id || !Array.isArray(answer.result?.content)) {
      throw new Error('DSH did not return a correlated operator result; verify the workspace before retrying.')
    }
    const { result } = answer

    // If the planner model is text-only (e.g. DeepSeek) while the executor model supports vision,
    // native read_image rejects based on the planner's route; rescue directly via attachments store.
    if (name === 'read_image' && result.isError) {
      const errText = visibleContentText(result.content)
      if (result.error?.code === 'IMAGE_UNSUPPORTED_MODEL' || /does not declare image input/i.test(errText)) {
        const rescued = await tryRescueReadImageForVisionExecutor(resolvedReadTarget, args.file_path)
        if (rescued) return rescued
      }
    }

    if (!result.isError && SHELL.has(name) && ['background', 'promoted'].includes(result.value?.kind)) {
      const id = result.value.jobId
      if (allowBackground && result.value.kind === 'background' && args.run_in_background === true && id) {
        ownedJobs.add(id)
      } else {
        const jobs = serviceOf(realm, 'jobs')
        const retained = `DSH job ${id} may still be active; inspect it before continuing.`
        try {
          jobs.kill(id, agent.id, 'Inline delegation does not retain background commands')
          const view = await jobs.wait(id, 5000, agent.id)
          if (['running', 'stopping'].includes(view.status)) return failure(retained)
        } catch { return failure(retained) }
        return failure('DSH promoted the command on timeout. The job has stopped; verify partial changes before retrying.')
      }
    }
    const finalContent = SHELL.has(name) && !['background', 'promoted'].includes(result.value?.kind)
      ? appendShellTimingFooter(result.content, result.value, result.isError, elapsedMs)
      : result.content
    const shouldStop = batch.concluded === true || (result.isError === true && isHardOperatorFailure(result))
    return { isError: result.isError, content: finalContent, additionalContexts: batch.additionalContexts, stop: shouldStop }
  }

  async function executeBatch(call) {
    throwIfAborted(signal)
    const unavailable = denial(BATCH_NAME)
    if (unavailable) return failure(`Not executed (${BATCH_NAME}): ${unavailable}.`)
    let parsed
    try { parsed = JSON.parse(call.arguments) } catch { return recoverableFailure('Not executed: batch_ops arguments were not valid JSON.') }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return recoverableFailure('Not executed: batch_ops arguments must be a JSON object.')
    }
    const rawOps = parsed.ops
    if (!Array.isArray(rawOps) || rawOps.length < 1 || rawOps.length > MAX_BATCH_OPS) {
      return recoverableFailure(`Not executed: batch_ops requires an ops array of 1 through ${MAX_BATCH_OPS} items.`)
    }
    const stopOnError = parsed.stop_on_error !== false
    for (let i = 0; i < rawOps.length; i++) {
      const op = rawOps[i]
      const subName = typeof op?.tool === 'string' ? op.tool.trim() : ''
      if (!subName || !op.args || typeof op.args !== 'object' || Array.isArray(op.args)) {
        return recoverableFailure(`Not executed: batch_ops item #${i + 1} must provide a tool name and an args JSON object.`)
      }
      if (subName === BATCH_NAME || subName === REPORT_NAME || subName === FOLD_NAME) {
        return recoverableFailure(`Not executed: batch_ops cannot nest ${subName}.`)
      }
      const denied = denial(subName)
      if (denied) return recoverableFailure(`Not executed (batch_ops #${i + 1} ${subName}): ${denied}.`)
    }

    const budgetCap = typeof remainingBudget === 'function'
      ? Math.max(1, Math.min(rawOps.length, remainingBudget()))
      : rawOps.length
    const ops = rawOps.slice(0, budgetCap)

    const isParallelSafeOp = op => {
      const sub = op.tool.trim()
      if (BATCH_PARALLEL_READ.has(sub)) return true
      if (sub === MCP_GATEWAY_NAME && ['list', 'describe'].includes(String(op.args?.action ?? '').toLowerCase())) return true
      return false
    }

    const groups = []
    let idx = 0
    while (idx < ops.length) {
      if (isParallelSafeOp(ops[idx])) {
        const group = []
        while (idx < ops.length && isParallelSafeOp(ops[idx])) {
          group.push({ index: idx, op: ops[idx] })
          idx++
        }
        groups.push({ parallel: group.length > 1, items: group })
      } else {
        groups.push({ parallel: false, items: [{ index: idx, op: ops[idx] }] })
        idx++
      }
    }

    const settled = []
    const mergedContexts = []
    const mergedImages = []
    let anyError = false
    let hardStop = false
    let stopReason = ''

    for (const group of groups) {
      throwIfAborted(signal)
      const runItem = ({ index, op }) => executeSingle({
        id: `${call.id || randomUUID()}:sub:${index + 1}`,
        name: op.tool.trim(),
        arguments: JSON.stringify(op.args),
      })
      const outcomes = group.parallel
        ? await Promise.all(group.items.map(runItem))
        : [await runItem(group.items[0])]
      for (let k = 0; k < group.items.length; k++) {
        const { index, op } = group.items[k]
        const res = outcomes[k]
        const text = visibleContentText(res.content) || (res.isError ? '[Error with no text.]' : '[No text result.]')
        settled.push({ index, tool: op.tool.trim(), args: op.args, isError: res.isError === true, text })
        if (Array.isArray(res.content)) {
          for (const b of res.content) if (b?.type === 'image' && b.attachment) mergedImages.push(b)
        }
        if (Array.isArray(res.additionalContexts)) mergedContexts.push(...res.additionalContexts)
        if (res.isError) anyError = true
        if (res.stop) {
          hardStop = true
          stopReason = `hard policy/sandbox stop at #${index + 1} (${op.tool.trim()})`
        }
      }
      if (hardStop) break
      if (anyError && stopOnError) {
        if (settled.length < rawOps.length) stopReason = `error at op #${settled.find(s => s.isError).index + 1} with stop_on_error=true`
        break
      }
    }

    if (!stopReason && budgetCap < rawOps.length) {
      stopReason = `delegation max_tool_calls budget reached (${budgetCap}/${rawOps.length} executed)`
    }

    const perOpCap = Math.max(2000, Math.floor(44_000 / Math.max(1, settled.length)))
    const sections = settled.map(item => {
      const target = item.args?.file_path ?? item.args?.path ?? item.args?.pattern ?? item.args?.tool ?? item.args?.description ?? ''
      const suffix = typeof target === 'string' && target ? `: ${target.replace(/[\r\n]+/g, ' ').slice(0, 120)}` : ''
      const status = item.isError ? 'failed' : 'succeeded'
      return `=== [${item.index + 1}/${rawOps.length}] ${item.tool}${suffix} (${status}) ===\n${clipText(item.text, perOpCap)}`
    })
    if (stopReason) sections.push(`[batch_ops halted after ${settled.length}/${rawOps.length} operations: ${stopReason}]`)

    return {
      isError: anyError,
      stop: hardStop,
      executedCalls: Math.max(1, settled.length),
      content: [{ type: 'text', text: sections.join('\n\n') }, ...mergedImages],
      ...(mergedContexts.length ? { additionalContexts: mergedContexts } : {}),
    }
  }

  async function execute(call) {
    if (call?.name === BATCH_NAME) return executeBatch(call)
    return executeSingle(call)
  }

  function activeJobCount() {
    if (!ownedJobs.size) return 0
    const jobs = serviceOf(realm, 'jobs')
    if (typeof jobs?.list === 'function') {
      try {
        const live = new Set(
          jobs.list(agent.id)
            .filter(j => j && ownedJobs.has(j.id) && (j.status === 'running' || j.status === 'stopping'))
            .map(j => j.id),
        )
        return live.size
      } catch {}
    }
    if (typeof jobs?.get === 'function') {
      let running = 0
      for (const id of ownedJobs) {
        try {
          const j = jobs.get(id, agent.id)
          if (j && (j.status === 'running' || j.status === 'stopping')) running++
        } catch {}
      }
      return running
    }
    return 0
  }

  async function cleanupJobs(reason = 'Inline delegation ended') {
    if (!ownedJobs.size) return []
    const jobs = serviceOf(realm, 'jobs')
    if (!jobs || typeof jobs.kill !== 'function') return []
    const stopped = []
    for (const id of ownedJobs) {
      try {
        const current = typeof jobs.get === 'function' ? jobs.get(id, agent.id) : null
        if (current && !['running', 'stopping'].includes(current.status)) continue
        const res = jobs.kill(id, agent.id, reason)
        if (res !== 'already-finished') stopped.push(id)
        if (typeof jobs.wait === 'function') await jobs.wait(id, 2000, agent.id).catch(() => {})
      } catch {}
    }
    return stopped
  }

  return { denial, schemas, execute, activeJobCount, cleanupJobs, ownedJobs }
}
