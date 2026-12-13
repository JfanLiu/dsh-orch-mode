window.__ModuleLoader__.load({ id: 'dsh-antigravity-acp', factory: require => {
  const { createElement: h, useEffect, useState } = require('react')
  const name = 'dsh-antigravity-acp'
  const dictionaries = {
    en: {
      cli: 'Antigravity CLI', path: 'Executable path on the DSH host', auto: 'Leave blank to detect automatically',
      detected: 'Detected automatically', manual: 'Configured manually', missing: 'CLI not found or not executable', save: 'Save', saved: 'Path saved.',
      login: 'Google sign-in', loginHint: 'Run this command on the DSH host and follow the official prompts.', copy: 'Copy command', copied: 'Command copied.',
      quota: 'Account quota', quotaHint: 'Uses the CLI’s default sign-in for this host user. It may differ from the ACP account.', refresh: 'Check quota', checking: 'Checking…',
      'invalid-path': 'Enter the absolute path of an executable file.', 'save-unavailable': 'This DSH profile does not support editing plugin settings.',
      'save-failed': 'Could not save the path.', 'cli-missing': 'Set up the CLI first.', 'quota-sign-in': 'The CLI’s default session is not signed in. Sign in from the terminal and try again.',
      'quota-empty': 'The CLI returned no quota details.', 'quota-failed': 'Could not read quota from the CLI.', unavailable: 'Could not connect to the ACP plugin.',
      copyFailed: 'Could not copy. You can select the command and copy it manually.',
    },
    zh: {
      cli: 'Antigravity 命令行', path: 'DSH 所在机器上的 CLI 路径', auto: '留空则自动查找', detected: '自动找到', manual: '手动配置', missing: '未找到可执行的 CLI', save: '保存', saved: '路径已保存。',
      login: 'Google 登录', loginHint: '在 DSH 所在机器的终端运行此命令，按官方提示登录。', copy: '复制命令', copied: '已复制。',
      quota: '账号额度', quotaHint: '查询 CLI 默认登录的账号，可能与 ACP 使用的账号不同。', refresh: '查询额度', checking: '正在查询…',
      'invalid-path': '请输入有效可执行文件的绝对路径。', 'save-unavailable': '当前 DSH 配置不支持在这里保存插件设置。',
      'save-failed': '路径未能保存。', 'cli-missing': '请先配置 CLI。', 'quota-sign-in': 'CLI 默认会话未登录，请先在终端登录再试。',
      'quota-empty': 'CLI 没有返回额度详情。', 'quota-failed': '无法从 CLI 获取额度。', unavailable: '无法连接 ACP 插件。',
      copyFailed: '无法自动复制，可以选中命令手动复制。',
    },
  }
  const section = { borderTop: '1px solid var(--dsw-alias-border-l1)', paddingBlock: '14px', display: 'grid', gap: '8px' }
  const hint = { margin: 0, color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' }
  const field = { color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px', padding: '6px 10px', font: 'inherit' }
  const code = { ...field, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }
  const quote = arg => "'" + arg.replaceAll("'", "'\\''") + "'"

  function Settings({ t, call }) {
    const [status, setStatus] = useState(null), [path, setPath] = useState('')
    const [message, setMessage] = useState(''), [busy, setBusy] = useState(''), [quota, setQuota] = useState(null)
    useEffect(() => {
      const controller = new AbortController()
      call('status', {}, controller.signal).then(value => {
        if (controller.signal.aborted) return
        setStatus(value); setPath(value.configuredPath)
      }, () => { if (!controller.signal.aborted) setMessage('unavailable') })
      return () => controller.abort()
    }, [call])
    async function action(name, operation) {
      if (busy) return
      setBusy(name); setMessage('')
      try { await operation() } catch (err) { setMessage(Object.hasOwn(dictionaries.en, err?.code) ? err.code : 'unavailable') }
      finally { setBusy('') }
    }
    const command = status?.available && [
      ...(status.customHome ? [`HOME=${quote(status.homeDir)}`] : []), quote(status.effectivePath),
      'acp --login --app-data-dir', quote(status.appDataDir), '--gemini-dir', quote(status.geminiDir),
    ].join(' ')
    return h('div', { style: { display: 'grid', padding: '16px 20px', minWidth: 0 } },
      h('h2', null, 'Antigravity ACP', status?.version ? ` · v${status.version}` : ''),
      h('form', { style: section, onSubmit: event => { event.preventDefault(); void action('save', async () => {
        const value = await call('save', { path }); setStatus(previous => ({ ...previous, ...value })); setPath(value.configuredPath); setQuota(null); setMessage('saved')
      }) } },
      h('strong', null, t('cli')),
      status && h('p', { style: hint }, t(status.available ? status.configuredPath ? 'manual' : 'detected' : 'missing'), status.effectivePath ? ` · ${status.effectivePath}` : ''),
      h('label', { style: { display: 'grid', gap: 5 } }, t('path'), h('input', { style: field, value: path, disabled: !status?.canSave || Boolean(busy), placeholder: t('auto'), onChange: event => setPath(event.target.value) })),
      h('div', null, h('button', { style: field, disabled: !status?.canSave || Boolean(busy) || path === status.configuredPath }, t('save')))),
      command && h('section', { style: section }, h('strong', null, t('login')), h('p', { style: hint }, t('loginHint')), h('pre', { style: code }, command),
        h('div', null, h('button', { type: 'button', style: field, onClick: async () => {
          try { await navigator.clipboard.writeText(command); setMessage('copied') } catch { setMessage('copyFailed') }
        } }, t('copy')))),
      h('section', { style: section }, h('strong', null, t('quota')), h('p', { style: hint }, t('quotaHint')),
        h('div', null, h('button', { type: 'button', style: field, disabled: !status?.available || Boolean(busy), onClick: () => void action('quota', async () => {
          setQuota(null); setQuota(await call('quota', {}))
        }) }, t(busy === 'quota' ? 'checking' : 'refresh'))),
        quota && h('pre', { style: { ...code, maxHeight: '18rem', overflow: 'auto' } }, JSON.stringify(quota, null, 2))),
      h('p', { role: 'status', style: hint }, message ? t(message) : ''))
  }
  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: settings translations`)
    const call = async (method, payload, signal) => {
      const result = await ctx.connection.rpc.call('/api', `dsh-antigravity-settings/${method}`, payload, signal)
      if (!result?.ok) throw Object.assign(new Error('Antigravity ACP request failed'), { code: result?.error?.code })
      return result.value
    }
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: name, order: 17, label: 'Antigravity ACP', locale: name, inject: () => ({ call }),
    }, Settings))
  }
  return { name, inject: ['connection', 'slots', 'locale'], apply }
} })
