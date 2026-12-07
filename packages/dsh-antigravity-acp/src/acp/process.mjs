import { delimiter, extname } from 'node:path'

/**
 * Environment for the Antigravity CLI child.
 *
 * Only `HOME` is redirected (the CLI keeps its state there); everything else the
 * operating system provides is inherited. Replacing the whole environment broke
 * Windows, where a child needs SystemRoot, ComSpec, PATHEXT, TEMP, APPDATA and
 * USERPROFILE to start a shell or resolve an executable at all.
 */
export function childEnv(homeDir) {
  const env = { ...process.env }
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
  delete env.NODE_OPTIONS
  if (!homeDir) return env
  env.HOME = homeDir
  if (process.platform === 'win32') env.USERPROFILE = homeDir
  return env
}

/** Extend PATH without dropping the inherited one. */
export function withPath(env, dirs = []) {
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH'
  const current = env[key] ?? ''
  const seen = new Set(current.split(delimiter).filter(Boolean))
  const extra = dirs.filter(dir => dir && !seen.has(dir))
  if (!extra.length) return env
  env[key] = [...extra, current].filter(Boolean).join(delimiter)
  return env
}

const CMD_SHIM = new Set(['.cmd', '.bat'])

/**
 * `spawn()` on Windows cannot start a `.cmd`/`.bat` file without a shell, which
 * is exactly how npm-style CLI installs are shipped. Run those through cmd.exe
 * explicitly; real executables stay on the direct path.
 */
export function spawnSpec(file, args = []) {
  if (process.platform !== 'win32' || !CMD_SHIM.has(extname(file).toLowerCase())) {
    return { file, args, windowsVerbatimArguments: false }
  }
  const quote = value => (/[\s"&|<>^()]/.test(value) ? `"${String(value).replaceAll('"', '""')}"` : value)
  const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe'
  // /d skips AutoRun, /s makes the quoting rules deterministic.
  return {
    file: comspec,
    args: ['/d', '/s', '/c', `"${[file, ...args].map(quote).join(' ')}"`],
    windowsVerbatimArguments: true,
  }
}