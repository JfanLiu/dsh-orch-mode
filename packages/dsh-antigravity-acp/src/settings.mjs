import manifest from '../package.json' with { type: 'json' }
import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { delimiter, join } from 'node:path'
import { childEnv, spawnSpec } from './acp/process.mjs'

const run = promisify(execFile)
const fail = code => ({ ok: false, error: { code, message: code, details: { issues: [] } } })
const ok = value => ({ ok: true, value })

const WINDOWS_BINARY = /\.(exe|cmd|bat|com)$/i

/** Windows has no executable bit, so the file type is what can be checked there. */
export function isExecutable(path) {
  if (!path || !isAbsolute(path)) return false
  if (process.platform === 'win32') {
    try { return statSync(path).isFile() && WINDOWS_BINARY.test(path) } catch { return false }
  }
  try { accessSync(path, constants.X_OK); return statSync(path).isFile() } catch { return false }
}

/** Candidate CLI file names, in the order the platform installers create them. */
export function binaryNames() {
  return process.platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat', 'antigravity.cmd', 'antigravity.bat'] : ['agy', 'antigravity']
}

/** Directories a packaged installation commonly uses on this platform. */
export function searchDirs(homeDir) {
  const dirs = (process.env.PATH ?? '').split(delimiter)
  if (process.platform === 'win32') {
    for (const dir of [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'agy', 'bin'), process.env.APPDATA && join(process.env.APPDATA, 'npm'), homeDir && join(homeDir, 'AppData', 'Local', 'agy', 'bin')]) {
      if (dir) dirs.push(dir)
    }
  } else {
    dirs.push(join(homeDir, '.local', 'bin'))
  }
  return [...new Set(dirs.filter(isAbsolute))]
}

export function findCommand(homeDir) {
  for (const name of binaryNames()) {
    for (const dir of searchDirs(homeDir)) {
      const candidate = join(dir, name)
      if (isExecutable(candidate)) return candidate
    }
  }
}

// Only show quota-related values. Do not return raw CLI output, errors or account details.
function quotaFields(value, depth = 0) {
  if (depth > 7) return undefined
  if (Array.isArray(value)) return value.slice(0, 40).map(item => quotaFields(item, depth + 1)).filter(item => item !== undefined)
  if (!value || typeof value !== 'object') return undefined
  return Object.fromEntries(Object.entries(value).slice(0, 60).flatMap(([key, item]) => {
    if (/token|secret|password|credential|cookie|account|email|auth|key/i.test(key)) return []
    if (item && typeof item === 'object') {
      const clean = quotaFields(item, depth + 1)
      return clean && Object.keys(clean).length ? [[key, clean]] : []
    }
    if (!/quota|limit|reset|remain|fraction|percent|model|used|period|tier|window|plan/i.test(key)) return []
    return typeof item === 'number' || typeof item === 'boolean' ? [[key, item]]
      : typeof item === 'string' && /^[\w .:%+/-]{1,120}$/.test(item) ? [[key, item]] : []
  }))
}

export function registerSettings(ctx, config, { agyPath, homeDir }, discover) {
  const handle = async (action, payload, signal) => {
    if (action === 'status') return ok({
      version: manifest.version, platform: process.platform, warmSessionMs: config.warmSessionMs ?? 180000,
      configuredPath: config.agyPath || '', effectivePath: agyPath || '', available: isExecutable(agyPath),
      homeDir, customHome: Boolean(config.homeDir), appDataDir: config.appDataDir || 'agy-acp-probe', geminiDir: config.geminiDir || '.gemini',
      canSave: Boolean(ctx.get?.('configEditor') && ctx.fiber?.entry),
    })
    if (action === 'save') {
      if (typeof payload?.path !== 'string' || payload.path.length > 4096 || /[\x00-\x1f\x7f]/.test(payload.path)) return fail('invalid-path')
      const path = payload.path.trim()
      if (path && !isExecutable(path)) return fail('invalid-path')
      const editor = ctx.get?.('configEditor'), entry = ctx.fiber?.entry
      if (!editor || !entry) return fail('save-unavailable')
      try {
        await editor.edit(entry, current => ({ ...current, agyPath: path }))
        const effectivePath = path || discover(homeDir) || ''
        return ok({ configuredPath: path, effectivePath, available: isExecutable(effectivePath) })
      } catch { return fail('save-failed') }
    }
    if (action !== 'quota') return fail('unknown-action')
    if (!isExecutable(agyPath)) return fail('cli-missing')
    try {
      const spec = spawnSpec(agyPath, ['usage', '--json'])
      const { stdout } = await run(spec.file, spec.args, {
        env: childEnv(homeDir),
        timeout: 12_000, maxBuffer: 128 * 1024, signal, windowsHide: true,
        windowsVerbatimArguments: spec.windowsVerbatimArguments,
      })
      const quota = quotaFields(JSON.parse(stdout))
      return quota && Object.keys(quota).length ? ok(quota) : fail('quota-empty')
    } catch (error) {
      return fail(/sign[ -]?in|not logged in|unauthenticated/i.test(String(error?.stderr ?? '')) ? 'quota-sign-in' : 'quota-failed')
    }
  }
  ctx.inject?.(['connection'], scope => {
    for (const action of ['status', 'save', 'quota']) {
      const method = `dsh-antigravity-settings/${action}`
      scope.connection.fetch.register({
        path: `/api/${method}`, methods: ['POST'], requestBody: 'buffered',
        async fetch(request) {
          if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
            return new Response('content type must be application/json', { status: 415 })
          }
          let body
          try { body = await request.json() } catch { return new Response('invalid JSON', { status: 400 }) }
          if (body?.type !== 'client-request' || body.method !== method || typeof body.rpcId !== 'string' || body.rpcId.length > 128) {
            return new Response('invalid RPC envelope', { status: 400 })
          }
          const result = await handle(action, body.payload, request.signal)
          return Response.json({ type: 'server-response', rpcId: body.rpcId, result })
        },
      })
    }
  })
}
