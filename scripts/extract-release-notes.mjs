#!/usr/bin/env node
/**
 * Build the release notes for a version.
 *
 * When `docs/releases/v<version>.md` exists, its `### 一、改了什么，解决了什么问题`
 * and `### 二、有什么提升` sections become the body, and a `### 三、安装包与
 * SHA-256 校验（适配 DeepSeek Harness <dshVer>）` section is appended from the
 * freshly built `release/acp-orch-<version>/` artifacts (SHA256SUMS.txt plus the
 * SHA-256 of `release/acp-orch-<version>.zip` when present). Otherwise this
 * falls back to the historical README template: the `## <version>` section of
 * packages/dsh-orch-mode/README.md plus the `Version <version>:` paragraph of
 * packages/dsh-antigravity-acp/README.md.
 *
 * Prints the combined markdown to stdout; prints nothing (exit 0) when no
 * entry exists so callers can fall back.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const version = String(process.argv[2] ?? '').replace(/^v/i, '').trim()
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Usage: node scripts/extract-release-notes.mjs <version>   (e.g. 0.1.8 or v0.1.8)')
  process.exit(2)
}
const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function read(relative) {
  try { return readFileSync(join(root, relative), 'utf8') } catch { return '' }
}

/**
 * Everything from a heading line (matched by `isHeading` on the trimmed line)
 * to the next heading of the same-or-shallow level or EOF, the heading included.
 */
function extractHeadingSection(text, isHeading, level = 3) {
  const stopper = new RegExp(`^#{1,${level}}\\s`)
  const lines = String(text ?? '').split(/\r?\n/)
  const out = []
  let started = false
  for (const line of lines) {
    if (started && stopper.test(line)) break
    if (started) out.push(line)
    else if (isHeading(line.trim())) { started = true; out.push(line) }
  }
  return started ? out.join('\n').trim() : ''
}

function sha256Of(relative) {
  try { return createHash('sha256').update(readFileSync(join(root, relative))).digest('hex') } catch { return '' }
}

/** Section 三 from the freshly built release artifacts; empty when nothing exists yet. */
function buildChecksumSection() {
  const rows = []
  const zipHash = sha256Of(join('release', `acp-orch-${version}.zip`))
  if (zipHash) rows.push([`acp-orch-${version}.zip`, zipHash])
  for (const line of read(join('release', `acp-orch-${version}`, 'SHA256SUMS.txt')).split(/\r?\n/)) {
    const m = line.match(/^([0-9a-f]{64})\s+(\S+)$/)
    if (m) rows.push([m[2], m[1]])
  }
  if (!rows.length) return ''
  const order = name => (name.endsWith('.zip') ? 0 : name.startsWith('dsh-orch-mode') ? 1 : 2)
  rows.sort((a, b) => order(a[0]) - order(b[0]))
  const dshVer = (read('INSTALL.zh-CN.md').match(/DeepSeek Harness\s*\*\*([^*]+)\*\*/) ?? [])[1] ?? '0.2.2-rc.5'
  const table = [
    '| 文件 | SHA-256 |',
    '| --- | --- |',
    ...rows.map(([name, hash]) => `| \`${name}\` | \`${hash}\` |`),
  ].join('\n')
  return [
    `### 三、安装包与 SHA-256 校验（适配 DeepSeek Harness ${dshVer}）`,
    '',
    table,
    '',
    '安装与配置步骤见压缩包内的 `INSTALL.zh-CN.md`。',
  ].join('\n')
}

const parts = []
const doc = read(join('docs', 'releases', `v${version}.md`))
if (doc) {
  const sectionOne = extractHeadingSection(doc, line => line === '### 一、改了什么，解决了什么问题')
  const sectionTwo = extractHeadingSection(doc, line => line === '### 二、有什么提升')
  if (sectionOne) parts.push(sectionOne)
  if (sectionTwo) parts.push(sectionTwo)
}

if (parts.length) {
  const sectionThree = buildChecksumSection()
  if (sectionThree) parts.push(sectionThree)
} else {
  // Historical fallback: README template (section content without the heading).
  const orchHeading = new RegExp(`^##\\s+${escaped}\\s*$`)
  const orch = extractHeadingSection(read('packages/dsh-orch-mode/README.md'), line => orchHeading.test(line), 2)
  if (orch) parts.push(orch.split('\n').slice(1).join('\n').trim())
  const acpLines = read('packages/dsh-antigravity-acp/README.md').split(/\r?\n/)
  const marker = `Version ${version}:`
  const start = acpLines.findIndex(line => line.startsWith(marker))
  if (start >= 0) {
    const out = [acpLines[start]]
    for (let i = start + 1; i < acpLines.length; i++) {
      if (!acpLines[i].trim()) break
      out.push(acpLines[i])
    }
    parts.push(`### dsh-antigravity-acp\n\n${out.join('\n').trim()}`)
  }
}

if (parts.length) process.stdout.write(parts.join('\n\n') + '\n')
