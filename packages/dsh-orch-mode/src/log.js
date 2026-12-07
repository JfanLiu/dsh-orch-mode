import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Dedicated diagnostics sink for dsh-orch-mode (<stateDir>/dsh-orch-mode/diag.log).
 * Kept separate from antigravity-acp/diag.log so Planner ACP wire events and
 * Executor model/delegation diagnostics do not interleave in one file.
 *
 * Every path here is best-effort: diagnostics must never break plugin startup.
 */

const DIAG_MAX_BYTES = 256 * 1024
const DIAG_KEEP_BYTES = 64 * 1024

function defaultStateDir() {
  try {
    return join(homedir(), '.dsh', 'state')
  } catch {
    return null
  }
}

let diagStateDir = defaultStateDir()

/** Point diagnostics at a specific state directory (pass null to reset to default). */
export function setDiagStateDir(stateDir) {
  try {
    if (stateDir === null) diagStateDir = defaultStateDir()
    else if (typeof stateDir === 'string' && stateDir) diagStateDir = stateDir
  } catch {
    /* ignore */
  }
}

export function diagFilePath() {
  try {
    const base = diagStateDir ?? defaultStateDir()
    return base ? join(base, 'dsh-orch-mode', 'diag.log') : null
  } catch {
    return null
  }
}

function rotateIfNeeded(file) {
  try {
    if (statSync(file).size <= DIAG_MAX_BYTES) return
    const buf = readFileSync(file)
    writeFileSync(file, buf.subarray(Math.max(0, buf.length - DIAG_KEEP_BYTES)))
  } catch {
    /* rotation is best-effort */
  }
}

/** Write one `[ORCH-DIAG]` line to stderr and to dsh-orch-mode/diag.log. Never throws. */
export function diag(message) {
  const line = `[ORCH-DIAG] ${message}`
  try {
    process.stderr.write(`${line}\n`)
  } catch {
    /* ignore */
  }
  try {
    const file = diagFilePath()
    if (!file) return
    mkdirSync(dirname(file), { recursive: true })
    rotateIfNeeded(file)
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* ignore */
  }
}
