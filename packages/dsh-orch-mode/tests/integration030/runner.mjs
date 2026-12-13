// Offline, process-isolated smoke. The shipped headless driver has no preset
// roster, so use its CLI composition with a tiny preset-aware one-shot driver.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, copyFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'orch030-'))
try {
  const cwd = join(scratch, 'work')
  mkdirSync(cwd)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|lang|os|systemdrive|programfiles|programfiles\(x86\)|programdata|PSModulePath)$/i.test(key)))
  Object.assign(env, { DSH_HOME: join(scratch, 'state'), HOME: scratch, USERPROFILE: scratch,
    APPDATA: join(scratch, 'roaming'), LOCALAPPDATA: join(scratch, 'local'), DSH_PERMISSION_MODE: 'workspace-write',
    ORCH_SMOKE: '1', OTEL_SDK_DISABLED: 'true' })
  if (process.env.ORCH_TEST_ACP) env.ORCH_TEST_ACP = process.env.ORCH_TEST_ACP
  const cli = join(dirname(fileURLToPath(import.meta.resolve('@deepseek-ai/dsh/package.json'))), 'lib', 'bin.js')
  // Resolve the original bare package specifiers from the patch's location,
  // without installing anything into the CLI profile or project node_modules.
  const modules = join(scratch, 'node_modules')
  mkdirSync(modules)
  symlinkSync(resolve(here, '../..'), join(modules, 'dsh-orch-mode'), 'junction')
  symlinkSync(resolve(dirname(cli), '../..'), join(modules, '@deepseek-ai'), 'junction')
  const patch = join(scratch, 'cordis.patch.yml')
  copyFileSync(resolve(here, '../../cordis.patch.yml'), patch)
  const result = spawnSync(process.execPath, [cli, 'headless', '--patch', patch,
    '--patch', join(here, 'test.patch.yml'), 'orch-smoke'], { cwd, env, encoding: 'utf8', timeout: 60000, windowsHide: true })
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  if (result.error) throw result.error
  assert.equal(result.status, 0)
  assert.match(result.stdout, /ORCH_NATIVE_TWO_TURNS_OK/)
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 4 })
}
