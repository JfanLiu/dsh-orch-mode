/** Readable projection; this module receives only final text blocks and selected operator arguments. */
export const ARCHIVE_CAP = 256 * 1024
export const PREVIEW_CAP = 12_000

export function clipText(s, n, note = '') {
  if (s.length <= n) return s
  const suffix = note ? `; ${note}` : ''
  const marker = `\n[truncated middle; original length ${s.length} characters${suffix}]\n`
  if (n <= marker.length + 16) return s.slice(0, Math.max(0, n))
  const head = Math.floor((n - marker.length) * 0.6), tail = n - head - marker.length
  return s.slice(0, head) + marker + (tail > 0 ? s.slice(-tail) : '')
}

const sensitivePath = /(?:^|[\s/\\"'=])(?:\.env(?:\.[\w-]+)?|\.ssh|\.aws|\.kube|\.netrc|\.npmrc|\.pypirc|\.git-credentials|credentials?\.(?:json|ya?ml|ini|toml|txt|xml)|auth\.json|secrets?\.(?:json|ya?ml|ini|toml|env|txt)|id_(?:rsa|ed25519|ecdsa)|[^\s/\\]+\.(?:p12|pfx|pem|key))(?=$|[\s/\\"';])/i
const sensitiveShellTarget = /(?:^|[\s/\\"'=])(?:\.env(?:\.[\w-]+)?|\.ssh|\.aws|\.kube|\.netrc|\.npmrc|\.pypirc|\.git-credentials|credentials?\.(?:json|ya?ml|ini|toml|txt|xml)|auth\.json|secrets?\.(?:json|ya?ml|ini|toml|env|txt)|id_(?:rsa|ed25519|ecdsa)|[^\s/\\]+\.(?:p12|pfx|pem)|(?:[^\s/\\"']*[/\\]|(?:private|server|client|tls|ssl|ca|host|signing|master|api)[._-])[^\s/\\"']*\.key)(?=$|[\s/\\"';])/i
const sensitiveCredCmd = /\b(?:security\s+find-[\w-]*password|git\s+credential|gh\s+auth\s+token|Get-Secret(?:Info)?)\b/i
const sensitiveEnvDump = /(?:^|[;&|\n]\s*)(?:printenv(?:\s+(?:[^\s;|&]*(?:key|token|secret|pass|auth|cred)[^\s;|&]*))?(?=\s*(?:$|[;&|\n]))|env(?=\s*(?:$|[;&|\n]))|(?:Get-ChildItem|gci|dir|ls)\s+env:(?:(?:[^\s;|&]*(?:key|token|secret|pass|auth|cred)[^\s;|&]*))?(?=\s*(?:$|[;&|\n])))/i
const omit = '[Sensitive target or command; contents omitted.]'

function stripSshClientKeyArgs(command) {
  const raw = String(command)
  let cmd = raw
    // Strip key/config paths passed strictly as ssh/scp/sftp client flags or -IdentityFile/--identity-file flags
    .replace(/(\b(?:ssh|scp|sftp)\b[^\n;|&]*?)\s-(?:i|F)\s+(?:"[^"]*"|'[^']*'|[^\s;|&]+)/gi, '$1')
    .replace(/(\b(?:ssh|scp|sftp)\b[^\n;|&]*?)\s-o\s+(?:"?(?:IdentityFile|UserKnownHostsFile|CertificateFile)=[^"\s;|&]+"?|'(?:IdentityFile|UserKnownHostsFile|CertificateFile)=[^']+')/gi, '$1')
    .replace(/(?:^|\s)--?(?:IdentityFile|identity-file|ssh-key|key-file|keyfile)(?:\s+|=)(?:"[^"]*"|'[^']*'|[^\s;|&]+)/gi, ' ')
  // Strip key-path variable assignments (e.g. $key = "$HOME\.ssh\foo.pem") when used as ssh/scp/IdentityFile arg and not passed to a file reader
  const varAssign = /(?:^|[;\n]\s*)(?:\$([A-Za-z_]\w*)\s*=\s*|(?:export\s+)?([A-Za-z_]\w*)=)(?:"[^"\n]*(?:\.ssh|\.pem|\.key|id_(?:rsa|ed25519|ecdsa))[^"\n]*"|'[^'\n]*(?:\.ssh|\.pem|\.key|id_(?:rsa|ed25519|ecdsa))[^'\n]*'|[^\s;|&]*(?:\.ssh|\.pem|\.key|id_(?:rsa|ed25519|ecdsa))[^\s;|&]*)/gi
  cmd = cmd.replace(varAssign, (match, psVar, shVar) => {
    const name = psVar || shVar
    const usedForSsh = new RegExp(String.raw`(?:-(?:i|F|IdentityFile|identity-file|ssh-key)\s+|IdentityFile=)["']?\$\{?` + name + String.raw`\}?["']?`, 'i').test(raw)
    const readByCmd = new RegExp(String.raw`\b(?:cat|type|more|less|head|tail|sed|awk|grep|rg|base64|xxd|od|strings|Get-Content|gc|Select-String|ReadAllText|ReadAllBytes|ReadLines|open\s*\()\b[^\n;|&]*\$\{?` + name + String.raw`\}?\b`, 'i').test(raw)
    return usedForSsh && !readByCmd ? '' : match
  })
  return cmd
}

export function isSensitiveOperation(call) {
  const a = argsOf(call)
  const paths = [a.file_path, a.path].filter(Boolean).join(' ')
  if (paths && sensitivePath.test(paths)) return true
  if (!isShell(call) || typeof a.command !== 'string') return false
  let scrubbedCmd = a.command
  for (let i = 0; i < 4; i++) {
    const next = stripSshClientKeyArgs(scrubbedCmd)
    if (next === scrubbedCmd) break
    scrubbedCmd = next
  }
  return sensitiveShellTarget.test(scrubbedCmd) || sensitiveCredCmd.test(scrubbedCmd) || sensitiveEnvDump.test(scrubbedCmd)
}
const argsOf = call => { try { return JSON.parse(call.arguments) ?? {} } catch { return {} } }
const isShell = call => call.name === 'bash' || call.name === 'pwsh'

export function scrubText(text) {
  return String(text)
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi, '[private key omitted]')
    .replace(/(?:Bearer|Basic)\s+[\w.+=\/-]+/gi, '[authorization omitted]')
    .replace(/\b(?:sk-[a-z\d_-]{12,}|gh[pousr]_[a-z\d]{12,}|github_pat_[\w]{12,}|xox[baprs]-[\w-]{12,}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/gi, '[redacted]')
    .replace(/(["']?(?:[\w-]*[_-])?(?:token|password|passwd|secret|api[_-]?key|encrypted_content|cookie|set-cookie)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi, '$1[redacted]')
    .replace(/\b(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/data:[\w.+-]+\/[\w.+-]+;base64,[\w+/=\r\n]+/gi, '[binary content omitted]')
    .replace(/\b[A-Za-z\d+/=]{160,}\b/g, '[opaque content omitted]')
}

export function readable(text, max = PREVIEW_CAP) {
  return clipText(scrubText(text), max)
}

export async function formatHandoffAnswer(rawText, archiveAnswer) {
  const scrubbed = scrubText(rawText)
  if (scrubbed.length <= PREVIEW_CAP) return { text: scrubbed }
  const capped = scrubbed.length > ARCHIVE_CAP
  const archived = capped ? clipText(scrubbed, ARCHIVE_CAP, `capped at ${ARCHIVE_CAP} chars`) : scrubbed
  const ref = typeof archiveAnswer === 'function' ? await archiveAnswer(archived) : undefined
  const validRef = typeof ref === 'string' && /^x:[\w.:-]{1,150}$/.test(ref) ? ref : undefined
  const note = validRef
    ? (capped
      ? `archived at ${validRef} (capped at ${ARCHIVE_CAP} chars) — read via orch_memory`
      : `full text archived at ${validRef} — read via orch_memory`)
    : ''
  return {
    text: clipText(scrubbed, PREVIEW_CAP, note),
    ...(validRef ? { answerRef: validRef } : {}),
  }
}

const normalizedOverlap = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
function bigramsOf(text) {
  const grams = new Set()
  for (let i = 0; i < text.length - 1; i++) grams.add(text.slice(i, i + 2))
  return grams
}

/**
 * Drop report bodies that duplicate the final handoff text. A report summary
 * counts as redundant when it equals the text, is fully contained in it (in
 * either direction), or overlaps it in character-bigram similarity; such a
 * report keeps only its non-duplicated metadata (ref, question). Distinct
 * summaries pass through untouched.
 */
export function dedupeReportsAgainstText(reports = [], text = '') {
  if (!Array.isArray(reports) || !reports.length || typeof text !== 'string') return reports
  const textNorm = normalizedOverlap(text)
  if (!textNorm) return reports
  const textGrams = bigramsOf(textNorm)
  const redundant = summary => {
    const norm = normalizedOverlap(summary)
    if (!norm) return false
    if (textNorm === norm || textNorm.includes(norm) || norm.includes(textNorm)) return true
    if (norm.length < 40 || textGrams.size < 20) return false
    const grams = bigramsOf(norm)
    if (grams.size < 8) return false
    let hits = 0
    for (const gram of grams) if (textGrams.has(gram)) hits++
    return hits / grams.size >= 0.8
  }
  const kept = []
  for (const report of reports) {
    const summary = typeof report?.summary === 'string' ? report.summary : ''
    if (!redundant(summary)) { kept.push(report); continue }
    const trimmed = {
      ...(typeof report.ref === 'string' && report.ref ? { ref: report.ref } : {}),
      ...(typeof report.question === 'string' && report.question.trim() ? { question: report.question } : {}),
    }
    if (Object.keys(trimmed).length) kept.push(trimmed)
  }
  return kept
}

/**
 * Compact a long evidence-ref list for the planner handoff: runs of three or
 * more consecutive refs collapse into refsRange entries (e.g. "x:209..x:241"),
 * while short runs and the requested key refs (failures, the archived answer)
 * stay individually listed. orch_memory reads any range, so nothing is lost.
 */
export function compactEvidenceRefs(refs = [], keep = []) {
  const unique = [...new Set((Array.isArray(refs) ? refs : []).filter(r => /^x:\d{1,12}$/.test(r)))]
  if (unique.length <= 8) return { refs: unique }
  const keepSet = new Set((Array.isArray(keep) ? keep : []).filter(r => typeof r === 'string'))
  const nums = unique.map(r => Number(r.slice(2))).sort((a, b) => a - b)
  const runs = []
  for (const n of nums) {
    const last = runs.at(-1)
    if (last && n === last.end + 1) last.end = n
    else runs.push({ start: n, end: n })
  }
  const ranges = [], singles = []
  for (const run of runs) {
    if (run.end - run.start >= 2) ranges.push(`x:${run.start}..x:${run.end}`)
    else for (let n = run.start; n <= run.end; n++) singles.push(`x:${n}`)
  }
  const refsRange = ranges.join(', ')
  const kept = [...new Set([...singles, ...unique.filter(r => keepSet.has(r))])]
  return { refs: kept, ...(refsRange ? { refsRange } : {}) }
}

export function operatorInput(call) {
  const a = argsOf(call)
  const value = isShell(call) ? a.command : ['grep', 'glob'].includes(call.name) ? a.pattern : ['read', 'write', 'edit'].includes(call.name) ? a.file_path : undefined
  return typeof value === 'string' ? readable(value.replace(/\r\n?/g, '\n'), 600) : ''
}

export function operatorLabel(call) {
  const a = argsOf(call)
  const detail = ['read', 'write', 'edit'].includes(call.name) ? a.file_path : ['grep', 'glob'].includes(call.name) ? a.path : a.description
  return typeof detail === 'string' && detail ? `${call.name}: ${readable(detail.replace(/[\r\n]+/g, ' '), 150)}` : call.name
}

export function operatorEvidence(call, output) {
  const a = argsOf(call), label = operatorLabel(call)
  if (isSensitiveOperation(call)) return `${label}\n${omit}`
  const input = isShell(call) ? a.command : ['grep', 'glob'].includes(call.name) ? a.pattern : undefined
  const operation = typeof input === 'string' ? `${label}\n${readable(input, 4096)}` : label
  return `${operation}\n${output.includes('\0') ? '[Non-text output omitted.]' : readable(output, ARCHIVE_CAP - operation.length - 1)}`
}
