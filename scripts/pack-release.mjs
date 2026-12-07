import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkgs = ['dsh-antigravity-acp', 'dsh-orch-mode']
const versions = pkgs.map(name => JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8')).version)
if (new Set(versions).size !== 1) {
  throw new Error(`Package versions must match: ${pkgs.map((n, i) => `${n}@${versions[i]}`).join(', ')}`)
}
const version = versions[0]
const outDir = join(root, 'release', `acp-orch-${version}`)
if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const sums = []
for (const name of pkgs) {
  const pkgDir = join(root, 'packages', name)
  execFileSync(npmCmd, ['pack', '--pack-destination', outDir], { cwd: pkgDir, stdio: 'inherit', shell: process.platform === 'win32' })
  const filename = `${name}-${version}.tgz`
  const full = join(outDir, filename)
  const sha = createHash('sha256').update(readFileSync(full)).digest('hex')
  sums.push(`${sha}  ${filename}`)
}

copyFileSync(join(root, 'INSTALL.zh-CN.md'), join(outDir, 'INSTALL.zh-CN.md'))
writeFileSync(join(outDir, 'SHA256SUMS.txt'), sums.join('\n') + '\n')
console.log(`\nRelease bundle ready: ${outDir}`)
console.log(sums.join('\n'))
