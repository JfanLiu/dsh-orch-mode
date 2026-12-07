import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { createAcpBridge } from './acp/bridge.mjs'
import { registerNormalAdapter } from './normal-adapter.mjs'
import { registerOrchProvider } from './orch-provider.mjs'
import { createTurnRunner } from './turn-runner.mjs'
import { findCommand, registerSettings } from './settings.mjs'
import { configureDiag, diag, logLine, resolveLogger } from './log.mjs'

export const name = 'dsh-antigravity-acp'
// Only the hard requirement is injected; agents/attachments/locale/sessions are
// resolved at call time via ctx.get(...) so a missing optional service can never
// block the mount.
export const inject = ['llm']

export const Config = Schema.object({
  agyPath: Schema.string().default('').description('Absolute Antigravity CLI path. Leave empty to find it in PATH or the standard install directory.'),
  homeDir: Schema.string().default('').description('Absolute HOME directory holding the Antigravity CLI session state.'),
  appDataDir: Schema.string().default('agy-acp-probe').description('App data directory name passed to Antigravity ACP.'),
  geminiDir: Schema.string().default('.gemini').description('Gemini CLI config directory name passed to Antigravity ACP.'),
  enableNormalMode: Schema.boolean().default(true).description(
    'Register antigravity-acp as a standard DSH LLM provider for normal conversations. '
    + 'Only DSH conversation turns may enter the ACP model stream; background requests are skipped.',
  ),
  normalModeTools: Schema.boolean().default(true).description(
    'Expose the current DSH session’s tools to Antigravity in normal conversations. '
    + 'Set false for chat without tools. Orch routes keep their own tool wiring.',
  ),
  enableOrchMode: Schema.boolean().default(true).description('Expose Antigravity ACP planner/executor routes for Pure Orch mode.'),
  promptTimeoutMs: Schema.number().default(600_000).description('Inactivity deadline (ms) while waiting for model progress within a prompt step. Default 600000 (10 min).'),
  firstEventTimeoutMs: Schema.number().default(300_000).description('Deadline (ms) waiting for the first model event of a prompt. Default 300000 (5 min).'),
})

const PATCH_HINT = 'set it under `- id: dsh-antigravity-acp` in the profile\'s cordis.patch.yml'

const discoverAgyPath = homeDir => findCommand(homeDir)

export function apply(ctx, config = {}) {
  try {
    return applyInner(ctx, config)
  } catch (err) {
    diag(`apply threw: ${err?.message ?? err}`)
    throw err
  }
}

function applyInner(ctx, config = {}) {
  configureDiag(ctx)
  const homeDir = config.homeDir || homedir()
  if ((config.agyPath && !isAbsolute(config.agyPath)) || !isAbsolute(homeDir)) {
    throw new Error(
      `dsh-antigravity-acp: config.agyPath and config.homeDir must be absolute paths `
      + `(got agyPath=${JSON.stringify(config.agyPath)}, homeDir=${JSON.stringify(homeDir)}) — ${PATCH_HINT}`,
    )
  }

  const agyPath = config.agyPath || discoverAgyPath(homeDir)
  registerSettings(ctx, config, { agyPath, homeDir }, discoverAgyPath)
  if (!agyPath) {
    diag(`Antigravity CLI not found; install it or ${PATCH_HINT}`)
    return
  }

  const runNormal = config.enableNormalMode !== false
  const runOrch = config.enableOrchMode !== false
  const logger = resolveLogger(ctx)
  logLine(
    logger,
    'info',
    '[dsh-antigravity-acp] registering',
    `keys=[${Object.keys(config).sort().join(',')}] normalMode=${runNormal} orchMode=${runOrch} `
    + `agyPath=${agyPath} homeDir=${homeDir}`,
  )

  const bridge = createAcpBridge({
    agyPath,
    homeDir,
    appDataDir: config.appDataDir || 'agy-acp-probe',
    geminiDir: config.geminiDir || '.gemini',
    ...(Number.isFinite(config.promptTimeoutMs) && config.promptTimeoutMs > 0 ? { promptTimeoutMs: config.promptTimeoutMs } : {}),
    ...(Number.isFinite(config.firstEventTimeoutMs) && config.firstEventTimeoutMs > 0 ? { firstEventTimeoutMs: config.firstEventTimeoutMs } : {}),
  })

  const getLocale = () => ctx.get?.('locale')?.current?.() ?? 'en'
  const cwdForSession = id => ctx.get?.('sessions')?.get?.(id)?.header?.cwd
  const attachments = ctx.get?.('attachments')
  const normalModeTools = config.normalModeTools !== false
  const turnRunner = createTurnRunner({
    bridge, attachments, getLocale, cwdForSession, normalModeTools,
  })

  // Planner routes live under the host state dir so they survive profile rebuilds.
  const stateDir = (() => {
    try {
      const fromHost = ctx.get?.('homePaths')?.stateDir
      return typeof fromHost === 'string' && fromHost ? fromHost : join(homedir(), '.dsh', 'state')
    } catch {
      return join(homedir(), '.dsh', 'state')
    }
  })()

  const disposers = []
  if (runNormal) {
    disposers.push(registerNormalAdapter({
      ctx,
      bridge,
      turnRunner,
      attachments,
      getLocale,
      cwdForSession,
      logger,
      normalModeTools,
    }))
  }
  if (runOrch) {
    disposers.push(registerOrchProvider({
      ctx,
      bridge,
      turnRunner,
      attachments,
      getLocale,
      cwdForSession,
      logger,
      stateDir,
    }))
  }

  ctx.on?.('dispose', () => {
    for (const d of disposers) void d?.()
    void turnRunner.dispose().catch(() => {})
    void bridge.dispose().catch(() => {})
  })
}
