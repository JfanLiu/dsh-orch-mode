// node tests/integration030/acp-runner.mjs — Node 24 + local DSH 0.3 SDK.
// No Antigravity CLI, profile installation or account; only the real localhost MCP servers.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(dirname(fileURLToPath(import.meta.resolve('@deepseek-ai/dsh/package.json'))), 'lib', 'bin.js')
const scratch = mkdtempSync(join(tmpdir(), 'orch030-acp-'))
try {
  const cwd = join(scratch, 'work')
  mkdirSync(cwd)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|lang|os|systemdrive|programfiles|programfiles\(x86\)|programdata|PSModulePath)$/i.test(key)))
  Object.assign(env, { DSH_HOME: join(scratch, 'state'), HOME: scratch, USERPROFILE: scratch,
    APPDATA: join(scratch, 'roaming'), LOCALAPPDATA: join(scratch, 'local'), DSH_PERMISSION_MODE: 'workspace-write',
    ORCH_ACP_SMOKE: '1', OTEL_SDK_DISABLED: 'true' })
  const modules = join(scratch, 'node_modules')
  mkdirSync(modules)
  symlinkSync(resolve(here, '../..'), join(modules, 'dsh-orch-mode'), 'junction')
  symlinkSync(resolve(dirname(cli), '../..'), join(modules, '@deepseek-ai'), 'junction')
  const patch = join(scratch, 'cordis.patch.yml')
  copyFileSync(resolve(here, '../../cordis.patch.yml'), patch)
  if (process.argv[2] === '--warm') env.ORCH_ACP_PARK = '1'
  const live = process.argv[2] === '--live-gemini'
  if (live) Object.assign(env, { ORCH_LIVE_HOME: process.env.USERPROFILE, ORCH_LIVE_CLI: join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') })
  const result = spawnSync(process.execPath, [cli, 'headless', '--patch', patch,
    '--patch', join(here, 'test.patch.yml'), '--patch', join(here, 'acp-test.patch.yml'), 'orch-acp-smoke'],
  { cwd, env, encoding: 'utf8', timeout: live ? 300000 : 60000, windowsHide: true })
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  if (result.error) throw result.error
  assert.equal(result.status, 0)
  assert.match(result.stdout, /ORCH_ACP_ROUNDTRIP_OK/)
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 4 })
}
