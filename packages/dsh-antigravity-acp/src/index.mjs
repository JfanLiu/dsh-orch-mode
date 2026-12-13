import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { createAcpBridge } from './acp/bridge.mjs'
import { PROVIDER_ID, registerNormalAdapter } from './normal-adapter.mjs'
import { installAutoPolicy } from './auto-compaction.mjs'
import { forkRegistry } from './fork-history.mjs'
import { sessionStore } from './session-store.mjs'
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
  enableNormalMode: Schema.boolean().default(true).description('Register the shared DSH 0.3 model route for chat and Orch.'),
  normalModeTools: Schema.boolean().default(true).description('Expose only DSH-admitted tools to the official CLI on this route.'),
  warmSessionMs: Schema.number().min(0).max(600000).default(180000).description('Retain up to four idle CLI bindings after DSH releases a handle. Zero closes immediately.'),
  contextWindow: Schema.number().min(1024).default(131072).description('DSH history budget for model switching, not a provider capacity claim.'),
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
  if (!runNormal) return
  installAutoPolicy(ctx, PROVIDER_ID)
  const logger = resolveLogger(ctx)
  logLine(
    logger,
    'info',
    '[dsh-antigravity-acp] registering',
    `keys=[${Object.keys(config).sort().join(',')}] normalMode=${runNormal} `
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
  if (normalModeTools) ctx.inject?.(['tools'], scoped => {
    scoped.tools.include(forkRegistry(PROVIDER_ID))
  })
  const stateDir = ctx.get?.('homePaths')?.stateDir || (process.env.DSH_HOME && join(process.env.DSH_HOME, 'state'))
  const stateRoot = stateDir && isAbsolute(stateDir) ? join(stateDir, name) : undefined
  const namespace = [agyPath, homeDir, config.appDataDir || 'agy-acp-probe', config.geminiDir || '.gemini']
  const catalogStore = sessionStore(stateRoot, namespace)
  const turnRunner = createTurnRunner({
    bridge, attachments, getLocale, cwdForSession, normalModeTools, stateRoot, namespace, warmSessionMs: config.warmSessionMs,
  })

  // DSH owns both Orch identities. Do not register a competing external
  // executor or a second planner waterfall for the same provider/model.
  const unregister = registerNormalAdapter({ ctx, bridge, turnRunner, logger, catalogStore, contextWindow: config.contextWindow })
  ctx.on?.('session/disposed', session => {
    if (session?.id) return turnRunner.parkSession(session.id)
  })
  ctx.on?.('dispose', async () => {
    try { await unregister() } finally {
      try { await turnRunner.dispose() } finally { await bridge.dispose() }
    }
  })
}
