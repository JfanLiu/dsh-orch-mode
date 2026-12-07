import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Tiny, throw-proof logging bridge for the host logger.
 *
 * The host may expose the logger as `ctx.logger` or as a service obtained with
 * `ctx.get('logger')`, and it may only implement a subset of the levels. Every
 * accessor here is optional and guarded: logging must never be the reason a
 * plugin fails to load.
 */

/** Resolve the host logger, or `null`. Never throws. */
export function resolveLogger(ctx) {
  try {
    const candidates = [ctx?.get?.('logger'), ctx?.logger]
    for (const candidate of candidates) {
      if (!candidate) continue
      if (typeof candidate.info === 'function' || typeof candidate.debug === 'function') return candidate
      if (typeof candidate === 'function') return { info: candidate }
    }
  } catch {
    /* a broken logger lookup must not break plugin startup */
  }
  return null
}

/** Pick the most appropriate method for `level`, falling back to info/debug. Never throws. */
function pickMethod(logger, level) {
  if (!logger) return null
  const order = [level, 'info', 'debug', 'warn', 'log'].filter(Boolean)
  for (const name of order) {
    const fn = logger[name]
    if (typeof fn === 'function') return fn
  }
  return null
}

/** Emit one line to the host logger. Never throws, never returns a promise. */
export function logLine(logger, level, message, detail) {
  try {
    const fn = pickMethod(logger, level)
    if (!fn) return
    if (detail === undefined) fn.call(logger, message)
    else fn.call(logger, `${message} ${detail}`)
  } catch {
    /* swallow: logging is best-effort */
  }
}

/* ------------------------------------------------------------------ *
 * Temporary bring-up diagnostics (stderr + rotating file sink).
 * The host pipes stderr away, so the file is the durable record.
 * ------------------------------------------------------------------ */

const DIAG_MAX_BYTES = 256 * 1024
const DIAG_KEEP_BYTES = 64 * 1024

/** `~/.dsh/state`, resolved once at module load. Never throws. */
function defaultStateDir() {
  try {
    return join(homedir(), '.dsh', 'state')
  } catch {
    return null
  }
}

let diagStateDir = defaultStateDir()

/** Point the file sink at a specific state directory (e.g. `ctx.get('homePaths').stateDir`). */
export function setDiagStateDir(stateDir) {
  try {
    if (typeof stateDir === 'string' && stateDir) diagStateDir = stateDir
  } catch {
    /* ignore */
  }
}

/** Prefer the host's state dir when it is reachable. Never throws. */
export function configureDiag(ctx) {
  try {
    setDiagStateDir(ctx?.get?.('homePaths')?.stateDir)
  } catch {
    /* ignore */
  }
}

/** Absolute path of the diagnostic log, or `null` when no state dir is known. */
export function diagFilePath() {
  try {
    const base = diagStateDir ?? defaultStateDir()
    return base ? join(base, 'antigravity-acp', 'diag.log') : null
  } catch {
    return null
  }
}

/** Keep the file bounded: if it grew past 256 KB, drop all but the last 64 KB. */
function rotateIfNeeded(file) {
  try {
    if (statSync(file).size <= DIAG_MAX_BYTES) return
    const buf = readFileSync(file)
    writeFileSync(file, buf.subarray(Math.max(0, buf.length - DIAG_KEEP_BYTES)))
  } catch {
    /* rotation is best-effort */
  }
}

/**
 * Temporary bring-up diagnostics: written to stderr so a terminal launch shows
 * them, and appended to `<stateDir>/antigravity-acp/diag.log` so a GUI launch
 * leaves a durable trail. Never throws.
 */
function appendLine(line) {
  try {
    const file = diagFilePath()
    if (!file) return
    mkdirSync(dirname(file), { recursive: true })
    rotateIfNeeded(file)
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* a failed file write must never break the plugin */
  }
}

export function diag(message) {
  const line = `[AGY-DIAG] ${message}`
  try {
    process.stderr.write(`${line}\n`)
  } catch {
    /* diagnostics must never break the plugin */
  }
  appendLine(line)
}

/**
 * Raw JSON-RPC wire logging, gated by `AGY_WIRE=1` so it stays out of normal runs.
 * Set it on the HOST process (`AGY_WIRE=1 "/Applications/DeepSeek Harness.app/...`);
 * the child's own env is a whitelist, but this logging happens in-process here.
 */
export function wire(direction, payload) {
  try {
    if (process.env.AGY_WIRE !== '1') return
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
    const clipped = text.length > 2000 ? `${text.slice(0, 2000)}…<${text.length} chars>` : text
    const line = `[AGY-WIRE] ${direction} ${clipped}`
    try {
      process.stderr.write(`${line}\n`)
    } catch {
      /* ignore */
    }
    appendLine(line)
  } catch {
    /* wire logging must never break the bridge */
  }
}
