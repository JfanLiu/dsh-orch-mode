#!/usr/bin/env node
/**
 * Extract the release notes for a version from the historical README template:
 * - the `## <version>` section of packages/dsh-orch-mode/README.md (content
 *   between the heading and the next `## ` heading or EOF), and
 * - the `Version <version>:` paragraph of packages/dsh-antigravity-acp/README.md,
 *   appended under a `### dsh-antigravity-acp` heading.
 * Prints the combined markdown to stdout. Prints nothing (exit 0) when neither
 * README has an entry for the version, so callers can fall back.
 */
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

function extractOrchSection(readme) {
  const lines = readme.split(/\r?\n/)
  const heading = new RegExp(`^##\\s+${escaped}\\s*$`)
  const out = []
  let started = false
  for (const line of lines) {
    if (started && /^##\s/.test(line)) break
    if (started) out.push(line)
    else if (heading.test(line)) started = true
  }
  return started ? out.join('\n').trim() : ''
}

function extractAcpParagraph(readme) {
  const lines = readme.split(/\r?\n/)
  const marker = `Version ${version}:`
  const start = lines.findIndex(line => line.startsWith(marker))
  if (start < 0) return ''
  const out = [lines[start]]
  for (let i = start + 1; i < lines.length; i++) {
    if (!lines[i].trim()) break
    out.push(lines[i])
  }
  return out.join('\n').trim()
}

const parts = []
const orch = extractOrchSection(read('packages/dsh-orch-mode/README.md'))
if (orch) parts.push(orch)
const acp = extractAcpParagraph(read('packages/dsh-antigravity-acp/README.md'))
if (acp) parts.push(`### dsh-antigravity-acp\n\n${acp}`)
if (parts.length) process.stdout.write(parts.join('\n\n') + '\n')
