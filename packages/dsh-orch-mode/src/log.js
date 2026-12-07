import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Temporary bring-up diagnostics, mirroring dsh-antigravity-acp/src/log.mjs so both
 * plugins write to the same durable trail. The host pipes stderr away, so the file
 * is the only record a GUI launch leaves behind.
 *
 * Every path here is best-effort: diagnostics must never break plugin startup.
 */

const DIAG_MAX_BYTES = 256 * 1024
const DIAG_KEEP_BYTES = 64 * 1024

function diagFilePath() {
  try {
    return join(homedir(), '.dsh', 'state', 'antigravity-acp', 'diag.log')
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

/** Write one `[AGY-DIAG]` line to stderr and to the shared diag log. Never throws. */
export function diag(message) {
  const line = `[AGY-DIAG] ${message}`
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
