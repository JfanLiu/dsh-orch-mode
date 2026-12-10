/**
 * Private shadow-Git workspace snapshots for delegation diff manifests and
 * conflict-safe undo, inspired by Freehand's snapshots.py.
 *
 * Never writes to the project's own .git repository, index, branches, or stash.
 * When the workspace lives inside a Git repo, borrows its object database zero-copy
 * via objects/info/alternates.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, readFileSync,
  readdirSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const MAX_SNAPSHOT_FILE_BYTES = 2 * 1024 * 1024
const MAX_DIRTY_SCAN_ENTRIES = 20_000
const GIT_TIMEOUT_MS = 8_000

const BASE_EXCLUDES = [
  '# dsh-orch-snapshots-base',
  '.git/',
  'node_modules/',
  '.venv/',
  'venv/',
  '__pycache__/',
  '*.pyc',
  '.pytest_cache/',
  '.mypy_cache/',
  '.ruff_cache/',
  '.tox/',
  '.next/',
  '.nuxt/',
  '.turbo/',
  '*.tgz',
  '*.zip',
  '.DS_Store',
  'Thumbs.db',
]

function runGit(args, { cwd, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      'git',
      args,
      {
        ...(cwd ? { cwd } : {}),
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        encoding: 'buffer',
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(err.message ?? err)
          rejectPromise(Object.assign(new Error(msg || 'git failed'), { cause: err }))
          return
        }
        resolvePromise(stdout)
      },
    )
  })
}

function isUnsafeBroadDirectory(realWorkdir) {
  if (dirname(realWorkdir) === realWorkdir) return true
  try {
    const home = realpathSync(homedir())
    if (realWorkdir.toLowerCase() === home.toLowerCase()) return true
  } catch {}
  return false
}

function isStrictlyInside(rootDir, targetPath) {
  const rel = relative(rootDir, targetPath)
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel)
}

export function shadowStoreDir(stateRoot, realWorkdir) {
  const norm = process.platform === 'win32' ? realWorkdir.toLowerCase() : realWorkdir
  const hash = createHash('sha256').update(norm).digest('hex').slice(0, 16)
  const label = (basename(realWorkdir) || 'workspace').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 32)
  return join(stateRoot, 'snapshots', `${label}-${hash}`)
}

function ensureBaseExcludes(gitDir, extraRelativePaths = []) {
  const infoDir = join(gitDir, 'info')
  mkdirSync(infoDir, { recursive: true })
  const excludeFile = join(infoDir, 'exclude')
  let existing = ''
  try { existing = readFileSync(excludeFile, 'utf8') } catch {}
  const lines = new Set(existing.split(/\r?\n/).map(s => s.trim()).filter(Boolean))
  let changed = !existing.includes('# dsh-orch-snapshots-base')
  for (const base of BASE_EXCLUDES) {
    if (!lines.has(base)) { lines.add(base); changed = true }
  }
  for (const rel of extraRelativePaths) {
    const rule = `/${rel.replace(/\\/g, '/').replace(/^\/+/, '')}`
    if (!lines.has(rule)) { lines.add(rule); changed = true }
  }
  if (changed) {
    writeFileSync(excludeFile, [...lines].join('\n') + '\n', 'utf8')
  }
}

async function ensureShadowRepo(stateRoot, realWorkdir) {
  const gitDir = shadowStoreDir(stateRoot, realWorkdir)
  if (!existsSync(join(gitDir, 'HEAD'))) {
    mkdirSync(gitDir, { recursive: true })
    await runGit(['--git-dir', gitDir, 'init', '--bare', '-q'])
  }
  ensureBaseExcludes(gitDir)

  // Borrow the project's existing Git object store zero-copy when inside a Git repository.
  try {
    const out = await runGit(['-C', realWorkdir, '-c', 'core.fsmonitor=false', 'rev-parse', '--git-common-dir'], { timeoutMs: 3_000 })
    const rawCommon = out.toString('utf8').trim()
    if (rawCommon) {
      const commonObjects = resolve(realWorkdir, rawCommon, 'objects')
      if (existsSync(commonObjects) && statSync(commonObjects).isDirectory()) {
        const altDir = join(gitDir, 'objects', 'info')
        mkdirSync(altDir, { recursive: true })
        const altFile = join(altDir, 'alternates')
        const entry = commonObjects.replace(/\\/g, '/')
        let cur = ''
        try { cur = readFileSync(altFile, 'utf8') } catch {}
        const curLines = cur.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        if (!curLines.includes(entry)) {
          writeFileSync(altFile, [...curLines, entry].join('\n') + '\n', 'utf8')
        }
      }
    }
  } catch { /* non-git directory is completely fine */ }

  return gitDir
}

function shadowGitArgs(gitDir, realWorkdir, subArgs) {
  return [
    '--git-dir', gitDir,
    '--work-tree', realWorkdir,
    '-c', 'core.fsmonitor=false',
    '-c', 'core.quotePath=false',
    '-c', 'core.autocrlf=false',
    '-c', 'core.safecrlf=false',
    '-c', 'user.name=dsh-orch',
    '-c', 'user.email=orch@localhost',
    '-c', 'commit.gpgsign=false',
    ...subArgs,
  ]
}

function parsePorcelainZ(buf) {
  const raw = buf.toString('utf8')
  if (!raw) return []
  const tokens = raw.split('\0')
  const paths = []
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (!tok || tok.length < 4) continue
    const status = tok.slice(0, 2)
    const p = tok.slice(3)
    paths.push(p)
    if (status[0] === 'R' || status[0] === 'C') i += 1
  }
  return paths
}

/**
 * Capture an immutable tree SHA of `workdir` in the private shadow repository.
 * Returns `{ treeSha, workdir: realWorkdir, gitDir }` or `null` if unavailable.
 */
export async function captureWorkspaceSnapshot({ stateRoot, workdir }) {
  if (!stateRoot || !workdir || typeof workdir !== 'string') return null
  let realWorkdir
  try {
    if (!existsSync(workdir) || !statSync(workdir).isDirectory()) return null
    realWorkdir = realpathSync(workdir)
  } catch { return null }
  if (isUnsafeBroadDirectory(realWorkdir)) return null

  try {
    const gitDir = await ensureShadowRepo(stateRoot, realWorkdir)
    const statusBuf = await runGit(shadowGitArgs(gitDir, realWorkdir, ['status', '--porcelain=v1', '-z', '-uall']))
    const candidatePaths = parsePorcelainZ(statusBuf)
    if (candidatePaths.length > MAX_DIRTY_SCAN_ENTRIES) return null

    const oversized = []
    for (const relPath of candidatePaths) {
      try {
        const full = resolve(realWorkdir, relPath)
        if (!isStrictlyInside(realWorkdir, full)) continue
        const st = lstatSync(full)
        if (st.isFile() && st.size > MAX_SNAPSHOT_FILE_BYTES) oversized.push(relPath)
      } catch {}
    }
    if (oversized.length > 0) ensureBaseExcludes(gitDir, oversized)

    await runGit(shadowGitArgs(gitDir, realWorkdir, ['add', '-A']))
    const treeBuf = await runGit(['--git-dir', gitDir, 'write-tree'])
    const treeSha = treeBuf.toString('utf8').trim()
    if (!/^[0-9a-f]{40}$/i.test(treeSha)) return null

    // Pin the tree under refs/orch/recent so git gc never prunes active checkpoints.
    const commitBuf = await runGit(['--git-dir', gitDir, '-c', 'user.name=dsh-orch', '-c', 'user.email=orch@localhost', 'commit-tree', treeSha, '-m', 'orch-snapshot'])
    const commitSha = commitBuf.toString('utf8').trim()
    if (/^[0-9a-f]{40}$/i.test(commitSha)) {
      await runGit(['--git-dir', gitDir, 'update-ref', `refs/orch/pin-${Date.now()}`, commitSha]).catch(() => {})
    }
    return { treeSha, commitSha, workdir: realWorkdir, gitDir }
  } catch {
    return null
  }
}

function parseNameStatusZ(buf) {
  const tokens = buf.toString('utf8').split('\0').filter(s => s.length > 0)
  const items = []
  for (let i = 0; i < tokens.length; i++) {
    const codeRaw = tokens[i]
    const status = codeRaw[0]
    if ((status === 'R' || status === 'C') && i + 2 < tokens.length) {
      const oldPath = tokens[i + 1]
      const newPath = tokens[i + 2]
      items.push({ status, path: newPath, oldPath })
      i += 2
    } else if (i + 1 < tokens.length) {
      items.push({ status, path: tokens[i + 1] })
      i += 1
    }
  }
  return items
}

function parseNumstatZ(buf) {
  const raw = buf.toString('utf8')
  const map = new Map()
  if (!raw) return map
  const tokens = raw.split('\0')
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (!tok) continue
    const tab1 = tok.indexOf('\t')
    if (tab1 === -1) continue
    const tab2 = tok.indexOf('\t', tab1 + 1)
    if (tab2 === -1) continue
    const addStr = tok.slice(0, tab1)
    const delStr = tok.slice(tab1 + 1, tab2)
    const rest = tok.slice(tab2 + 1)
    let filePath = rest
    if (rest === '' && i + 2 < tokens.length) {
      filePath = tokens[i + 2]
      i += 2
    }
    const additions = addStr === '-' ? null : Number(addStr)
    const deletions = delStr === '-' ? null : Number(delStr)
    map.set(filePath, {
      additions: Number.isFinite(additions) ? additions : null,
      deletions: Number.isFinite(deletions) ? deletions : null,
    })
  }
  return map
}

/**
 * Compute deterministic file-level diff stats between two shadow tree SHAs.
 */
export async function diffWorkspaceSnapshots({ stateRoot, workdir, beforeSha, afterSha, cap = 50 }) {
  if (!stateRoot || !workdir || !beforeSha || !afterSha || beforeSha === afterSha) {
    return { changed: false, totalChanged: 0, changedFiles: [], allFiles: [] }
  }
  try {
    const realWorkdir = realpathSync(workdir)
    const gitDir = shadowStoreDir(stateRoot, realWorkdir)
    if (!existsSync(join(gitDir, 'HEAD'))) {
      return { changed: false, totalChanged: 0, changedFiles: [], allFiles: [] }
    }
    const [nsBuf, numBuf] = await Promise.all([
      runGit(['--git-dir', gitDir, '-c', 'core.quotePath=false', 'diff', '--name-status', '-z', '-M', beforeSha, afterSha]),
      runGit(['--git-dir', gitDir, '-c', 'core.quotePath=false', 'diff', '--numstat', '-z', '-M', beforeSha, afterSha]),
    ])
    const nameItems = parseNameStatusZ(nsBuf)
    const numMap = parseNumstatZ(numBuf)
    const allFiles = nameItems.map(item => {
      const counts = numMap.get(item.path) ?? { additions: 0, deletions: 0 }
      return {
        path: item.path,
        status: item.status,
        ...(item.oldPath ? { oldPath: item.oldPath } : {}),
        ...(counts.additions !== null ? { additions: counts.additions } : {}),
        ...(counts.deletions !== null ? { deletions: counts.deletions } : {}),
      }
    })
    return {
      changed: allFiles.length > 0,
      totalChanged: allFiles.length,
      changedFiles: cap > 0 ? allFiles.slice(0, cap) : allFiles,
      allFiles,
    }
  } catch {
    return { changed: false, totalChanged: 0, changedFiles: [], allFiles: [] }
  }
}

function pruneEmptyParents(realWorkdir, targetFile) {
  let dir = dirname(targetFile)
  while (isStrictlyInside(realWorkdir, dir)) {
    try {
      if (readdirSync(dir).length > 0) break
      rmdirSync(dir)
      dir = dirname(dir)
    } catch { break }
  }
}

/**
 * Conflict-safe rollback of one recorded delegation checkpoint (`beforeSha` -> `afterSha`).
 * Refuses to overwrite files modified AFTER `afterSha` unless `force === true`.
 */
export async function undoWorkspaceCheckpoint({ stateRoot, checkpoint, force = false, dryRun = false }) {
  if (!stateRoot || !checkpoint?.workdir || !checkpoint?.beforeSha || !checkpoint?.afterSha) {
    return { status: 'unavailable', text: 'Checkpoint metadata is incomplete or unavailable.' }
  }
  const { id: checkpointId, workdir, beforeSha, afterSha } = checkpoint
  const current = await captureWorkspaceSnapshot({ stateRoot, workdir })
  if (!current) {
    return { status: 'unavailable', checkpoint: checkpointId, text: 'Workspace snapshot service is unavailable for this directory.' }
  }
  const delegationDiff = await diffWorkspaceSnapshots({ stateRoot, workdir: current.workdir, beforeSha, afterSha, cap: 0 })
  if (!delegationDiff.changed) {
    return { status: 'noop', checkpoint: checkpointId, restoredFiles: [], text: `Checkpoint ${checkpointId} recorded no file changes.` }
  }

  const postDiff = await diffWorkspaceSnapshots({ stateRoot, workdir: current.workdir, beforeSha: afterSha, afterSha: current.treeSha, cap: 0 })
  const drifted = new Set()
  for (const item of postDiff.allFiles) {
    drifted.add(item.path)
    if (item.oldPath) drifted.add(item.oldPath)
  }

  const conflicts = []
  for (const item of delegationDiff.allFiles) {
    if (drifted.has(item.path) || (item.oldPath && drifted.has(item.oldPath))) {
      conflicts.push(item.path)
    }
  }

  if (conflicts.length > 0 && !force) {
    const shown = conflicts.slice(0, 10).join(', ') + (conflicts.length > 10 ? ` (+${conflicts.length - 10} more)` : '')
    return {
      status: 'conflict',
      checkpoint: checkpointId,
      conflictingFiles: conflicts,
      text: `Undo refused due to post-delegation edits in: ${shown}. Nothing was overwritten; pass undo_force: true only if you intend to discard later edits on those files.`,
    }
  }

  const toRestore = []
  const toDelete = []
  for (const item of delegationDiff.allFiles) {
    if (item.status === 'A') {
      toDelete.push(item.path)
    } else if (item.status === 'R') {
      toDelete.push(item.path)
      if (item.oldPath) toRestore.push(item.oldPath)
    } else {
      toRestore.push(item.path)
    }
  }

  if (dryRun) {
    return {
      status: 'dry_run',
      checkpoint: checkpointId,
      restoreFiles: toRestore,
      deleteFiles: toDelete,
      text: `Dry run for ${checkpointId}: would restore ${toRestore.length} file(s) and remove ${toDelete.length} newly added file(s).`,
    }
  }

  for (const rel of toDelete) {
    const full = resolve(current.workdir, rel)
    if (!isStrictlyInside(current.workdir, full)) continue
    try {
      if (existsSync(full) && !lstatSync(full).isDirectory()) {
        rmSync(full, { force: true })
        pruneEmptyParents(current.workdir, full)
      }
    } catch {}
  }

  const chunkSize = 64
  for (let i = 0; i < toRestore.length; i += chunkSize) {
    const batch = toRestore.slice(i, i + chunkSize).filter(rel => isStrictlyInside(current.workdir, resolve(current.workdir, rel)))
    if (batch.length > 0) {
      await runGit(shadowGitArgs(current.gitDir, current.workdir, ['checkout', beforeSha, '--', ...batch]))
    }
  }

  await runGit(shadowGitArgs(current.gitDir, current.workdir, ['add', '-A'])).catch(() => {})

  const touchedNames = [...new Set([...toRestore, ...toDelete])]
  return {
    status: 'reverted',
    checkpoint: checkpointId,
    restoredFiles: toRestore,
    deletedFiles: toDelete,
    text: `Reverted checkpoint ${checkpointId}: restored ${toRestore.length} file(s) and removed ${toDelete.length} newly added file(s) (${touchedNames.slice(0, 8).join(', ')}${touchedNames.length > 8 ? ', …' : ''}).`,
  }
}
