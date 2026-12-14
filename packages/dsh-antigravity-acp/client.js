window.__ModuleLoader__.load({ id: 'dsh-antigravity-acp', factory: require => {
  const { createElement: h, useEffect, useState, useRef, useSyncExternalStore } = require('react')
  const name = 'dsh-antigravity-acp'
  const dictionaries = {
    en: {
      display:'Composer quota', off:'Off', percent:'Percent', bar:'Bars', displayHint:'Shows the CLI default account for the active ACP model. Click to refresh.', noSession:'No usage yet', remaining:'remaining',
      overview:'Overview', setup:'Sign-in & setup', updated:'Updated', quotaTitle:'Remaining quota', weekly:'Weekly', five:'5 hours', group:'Group', empty:'Exhausted', unknown:'No reset time available', due:'Reset time reached. Refresh to check.', until:'Reset in', days:'d', hours:'h', minutes:'m', soon:'<1 min', raw:'Quota details', cmd:'View sign-in command', loginSteps:'Copy the command, run it on the DSH host, then complete Google sign-in in the browser.', host:'Host terminal', modeAuto:'Automatic', modeManual:'Custom path', executable:'Executable', retry:'Retry', checked:'CLI found', checkHint:'Refresh on demand. The countdown does not query the CLI.', loading:'Checking CLI…', unrecognized:'This CLI returned an unfamiliar format. Open quota details below.',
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
      display:'输入框额度', off:'关闭', percent:'百分比', bar:'进度条', displayHint:'仅在使用 ACP 模型时显示 CLI 默认账号的额度，点击可刷新。', noSession:'暂无额度数据', remaining:'剩余',
      overview:'概览', setup:'登录与配置', updated:'更新于', quotaTitle:'剩余额度', weekly:'每周额度', five:'5 小时额度', group:'额度组', empty:'已用完', unknown:'未提供重置时间', due:'已到重置时间，请刷新确认', until:'后重置', days:'天', hours:'小时', minutes:'分钟', soon:'不到 1 分钟', raw:'额度详情', cmd:'查看登录命令', loginSteps:'复制命令，在 DSH 所在机器上运行，然后在浏览器里完成 Google 登录。', host:'主机终端', modeAuto:'自动查找', modeManual:'指定路径', executable:'可执行文件', retry:'重试', checked:'已检测到 CLI', checkHint:'按需查询，倒计时不会自动请求额度。', loading:'正在检测 CLI…', unrecognized:'未识别此版本的额度格式，请展开下方详情。',
      cli: 'Antigravity CLI', path: 'DSH 所在机器上的 CLI 路径', auto: '留空则自动查找', detected: '自动找到', manual: '手动配置', missing: '未找到可执行的 CLI', save: '保存', saved: '路径已保存。',
      login: 'Google 登录', loginHint: '在 DSH 所在机器的终端运行此命令，按官方提示登录。', copy: '复制命令', copied: '已复制。',
      quota: '账号额度', quotaHint: '查询 CLI 默认登录的账号，可能与 ACP 使用的账号不同。', refresh: '查询额度', checking: '正在查询…',
      'invalid-path': '请输入有效可执行文件的绝对路径。', 'save-unavailable': '当前 DSH 配置不支持在这里保存插件设置。',
      'save-failed': '路径未能保存。', 'cli-missing': '请先配置 CLI。', 'quota-sign-in': 'CLI 默认会话未登录，请先在终端登录再试。',
      'quota-empty': 'CLI 没有返回额度详情。', 'quota-failed': '无法从 CLI 获取额度。', unavailable: '无法连接 ACP 插件。',
      copyFailed: '无法自动复制，可以选中命令手动复制。',
    },
  }
  const css = `
.agySettings{--edge:var(--dsw-alias-border-l2,#e3e4e7);--soft:color-mix(in srgb,currentColor 4%,transparent);--muted:var(--dsw-alias-label-secondary);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.5;container-type:inline-size;min-width:0;overflow-wrap:anywhere;padding-bottom:16px}
.agySettings *{box-sizing:border-box}.agySettings :is(h2,h3,p,pre){margin:0}.agySettings h2,.agySettings h3{font:inherit;font-weight:500}.agySettings h2{font-size:16px;min-height:28px}
.agySettings .agRow,.agySettings button,.agySettings h2,.agySettings .agTabs,.agySettings summary{display:flex;align-items:center;gap:8px}.agySettings .agRow{justify-content:space-between;flex-wrap:wrap}.agySettings .agTitle{min-height:58px;padding:10px 0}
.agySettings button,.agySettings input{font:inherit;line-height:20px;padding:7px 12px;color:inherit;background:transparent;border:1px solid var(--edge);border-radius:9px}.agySettings button{cursor:pointer;justify-content:center}.agySettings button:hover:enabled,.agySettings .agSwitch{background:var(--soft)}.agySettings button:disabled{opacity:.48;cursor:default}
.agySettings .agTabs{margin:10px 0 18px;gap:20px;border-bottom:1px solid var(--edge)}.agySettings .agTabs button{padding:6px 1px;border:0;border-bottom:1.5px solid transparent;border-radius:0;color:var(--muted)}.agySettings .agTabs button[aria-pressed=true]{border-color:currentColor;color:inherit}
.agySettings section{border:1px solid var(--edge);border-radius:10px;padding:0 16px;margin-bottom:16px}.agySettings .agRule{border-top:1px solid var(--edge)}.agySettings .agNote,.agySettings small{color:var(--muted);font-size:12px;font-weight:400}.agySettings .agNote{display:block;margin:10px 0 13px}.agySettings .agVersion{border-radius:5px;padding:2px 6px;background:var(--soft)}
.agySettings .agDot:before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;background:#209e74;margin-right:6px;vertical-align:1px}.agySettings .agGroup{margin:14px 0}.agySettings .agGroup h3{margin-bottom:8px}.agySettings .agGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.agySettings .agMeter,.agySettings pre,.agySettings .agPath{padding:12px;border-radius:8px;background:var(--soft)}.agySettings .agMeter b{font-size:17px;font-weight:600}.agySettings .agMeter small{display:block}.agySettings .agMeter[data-empty=true] b,.agySettings [role=alert]{color:var(--dsw-alias-state-error-primary,#c14533)}.agySettings .agMeter b em{font-size:11px;font-style:normal;font-weight:400;margin-right:7px}
.agySettings .agBar{height:4px;background:color-mix(in srgb,currentColor 9%,transparent);border-radius:5px;margin:6px 0 9px}.agySettings .agBar i{display:block;height:100%;background:currentColor;border-radius:inherit}.agySettings time{display:block;font-size:12px;font-variant-numeric:tabular-nums}
.agySettings summary{cursor:pointer;min-height:44px;justify-content:space-between;font-size:13px}.agySettings summary:after{content:'';width:7px;height:7px;border:solid var(--muted);border-width:0 1px 1px 0;transform:rotate(45deg);margin-right:4px}.agySettings details[open] summary:after{transform:rotate(225deg)}.agySettings pre,.agySettings .agPath{font:12px/1.7 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:16rem;overflow:auto;margin-bottom:12px;user-select:text}
.agySettings .agSwitch{display:flex;gap:2px;padding:3px;border-radius:8px}.agySettings .agSwitch button{font-size:12px;border:none;border-radius:6px;color:var(--muted);padding:3px 10px}.agySettings .agSwitch button[aria-pressed=true]{background:var(--dsw-alias-bg-base);color:inherit;box-shadow:0 1px 4px #101e3217}.agySettings input{width:100%;margin-bottom:12px}.agySettings .agSave{margin:0 0 12px auto}.agySettings .agSave:enabled{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}.agySettings .agIntro{padding-bottom:6px}
@container(max-width:430px){.agySettings .agGrid{grid-template-columns:1fr}.agySettings section{padding:0 12px}.agySettings .agTitle{gap:10px}}
`
  function glyph(d, size = 15) {
    return h('svg', { width:size, height:size, viewBox:'0 0 20 20', stroke:'currentColor', fill:'none', strokeWidth:1.55, strokeLinecap:'round', strokeLinejoin:'round', 'aria-hidden':true }, h('path',{d}))
  }
  const Icon = () => glyph('M2 16C6 15 6 4 10 4s4 11 8 12M6 15q4-4 8 0M10 10v1',16)
  function loginCommand(s) {
    const win = s.platform ? s.platform==='win32' : /^(?:[a-z]:[\\/]|\\\\)/i.test(s.effectivePath)
    const quote = value => "'" + value.replace(win ? /['‘’‚‛]/g : /'/g, c => win ? "'"+c : "'\\''") + "'"
    const argv = `${quote(s.effectivePath)} acp --login --app-data-dir ${quote(s.appDataDir)} --gemini-dir ${quote(s.geminiDir)}`
    if (!win) return { shell:'sh', command:(s.customHome ? `HOME=${quote(s.homeDir)} ` : '') + argv }
    const cmd = '& ' + argv
    return { shell:'PowerShell', command:s.customHome ? `& { $oldHome = $env:HOME; try { $env:HOME = ${quote(s.homeDir)}; ${cmd} } finally { $env:HOME = $oldHome } }` : cmd }
  }
  function countdown(ms,t) {
    if (ms <= 0) return t('due')
    const m = Math.floor(ms / 60000), hr = Math.floor(m / 60), days = Math.floor(hr / 24)
    const amount = days ? `${days} ${t('days')} ${hr%24} ${t('hours')}` : hr ? `${hr} ${t('hours')} ${m%60} ${t('minutes')}` : m ? `${m} ${t('minutes')}` : t('soon')
    return t('until').includes('后') ? amount + t('until') : `${t('until')} ${amount}`
  }
  const stamp = date => date.toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  function Quota({data,t}) {
    const [now,tick] = useState(Date.now)
    useEffect(()=>{ const timer=setInterval(()=>tick(Date.now()),15000); return ()=>clearInterval(timer) },[])
    const groups=data?.command?.data?.groups
    const groupNodes=Array.isArray(groups) && groups.map((group,i)=>{
      const buckets = Array.isArray(group?.buckets) ? group.buckets.filter(b=>Number.isFinite(b?.remaining_fraction) && b.remaining_fraction>=0 && b.remaining_fraction<=1).sort((a,b)=>Number(b.window==='5h')-Number(a.window==='5h')) : []
      if(!buckets.length) return null
      const label=['Gemini','Claude / GPT'][i] || `${t('group')} ${i+1}`
      return h('div',{className:'agGroup',key:i},h('h3',null,label),h('div',{className:'agGrid'},buckets.map((b,j)=>{
        const pct=b.remaining_fraction*100, date=new Date(b.reset_time || NaN)
        const windowName=b.window==='5h'?t('five'):b.window==='weekly'?t('weekly'):String(b.window||t('quota'))
        return h('div',{key:j,className:'agMeter','data-empty':pct===0},
          h('div',{className:'agRow'},h('small',null,windowName),h('b',null,pct===0 && h('em',null,t('empty')),pct>0 && pct<1 ? '<1%' : `${Math.round(pct)}%`)),
          h('div',{className:'agBar',role:'meter','aria-label':`${label} ${windowName}`,'aria-valuenow':pct,'aria-valuemin':0,'aria-valuemax':100},h('i',{style:{width:`${pct}%`}})),
          Number.isFinite(+date) ? h('time',{dateTime:date.toISOString(),title:date.toLocaleString()},countdown(date-now,t),h('small',null,stamp(date))) : h('small',null,t('unknown')))
      })))
    })
    return h('div',{className:'agRule'},groupNodes && groupNodes.some(Boolean) ? groupNodes : h('p',{className:'agNote'},t('unrecognized')),
      h('p',{className:'agNote'},t('quotaHint')),h('details',{className:'agRule'},h('summary',null,t('raw')),h('pre',null,JSON.stringify(data,null,2))))
  }

  const displayKey = name + ':usage-display'
  function usageStore(call) {
    let display='percent', pending, controller, epoch=0
    try { const saved=localStorage.getItem(displayKey); if (['off','percent','bar'].includes(saved)) display=saved } catch {}
    let value={display, data:null, at:0, loading:false, error:''}
    const listeners=new Set()
    function patch(next) { value={...value,...next}; for (const notify of listeners) notify() }
    function clear() {
      epoch++; controller?.abort(); pending=null
      patch({at:0,data:null,error:'',loading:false})
    }
    function refresh(force=false) {
      if (pending) return pending
      if (!force && Date.now()-value.at < (value.error?60000:300000)) return
      const id=epoch
      controller=new AbortController()
      patch({loading:true,error:''})
      pending=call('quota',{},controller.signal).then(data=>{
        if(id===epoch) patch({data,at:Date.now()})
      },e=>{
        if(id===epoch) patch({error:Object.hasOwn(dictionaries.en,e?.code)?e.code:'quota-failed',data:null,at:Date.now()})
      }).finally(()=>{if(id===epoch){pending=null;patch({loading:false})}})
      return pending
    }
    return {subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},read:()=>value,clear,refresh,
      choose(display){try{localStorage.setItem(displayKey,display)}catch{} patch({display})},
      dispose(){listeners.clear();clear()}}
  }
  const useUsage=store=>useSyncExternalStore(store.subscribe,store.read,store.read)
  function choose(t, options, value, select, label, disabled=false) {
    return h('div',{className:'agSwitch',role:'group','aria-label':t(label)},options.map(option=>h('button',{type:'button',key:option,'aria-pressed':option===value,disabled,onClick:()=>select(option)},t(option))))
  }
  function Settings({t,call,store}) {
    const [status,setStatus]=useState(null), [path,setPath]=useState(''), [auto,setAuto]=useState(true)
    const [page,pageTo]=useState('overview'), [retry,reload]=useState(0)
    const [message,feedback]=useState(''), [busy,lock]=useState(false), [error,fail]=useState('')
    const usage=useUsage(store)
    const accept=s=>{setStatus(s);setPath(s.configuredPath || '');setAuto(!s.configuredPath)}
    useEffect(()=>{
      const controller=new AbortController()
      fail('')
      call('status',{},controller.signal).then(s=>{
        if(controller.signal.aborted)return
        accept(s)
        if(s.available) store.refresh()
      },()=>{if(!controller.signal.aborted)fail('unavailable')})
      return ()=>controller.abort()
    },[call,store,retry])
    const login=status?.available && loginCommand(status)
    async function copy(){
      fail('');feedback('')
      try { await navigator.clipboard.writeText(login.command);feedback('copied');return } catch {}
      // Clipboard writes may require TLS. Select the actual command on LAN HTTP.
      const node=commandRef.current
      if(node){
        node.parentElement.open=true
        const selection=node.ownerDocument.getSelection(),range=node.ownerDocument.createRange()
        range.selectNodeContents(node);selection?.removeAllRanges();selection?.addRange(range)
        try {if(node.ownerDocument.execCommand('copy')){feedback('copied');return}}catch{}
      }
      fail('copyFailed')
    }
    const commandRef=useRef(null), nextPath=auto?'':path.trim()
    async function save(e){
      e.preventDefault()
      if(!status.canSave || busy || (!auto && !nextPath) || nextPath===status.configuredPath)return
      lock(true);feedback('');fail('')
      try{
        const updated=await call('save',{path:nextPath})
        accept({...status,...updated});store.clear();feedback('saved')
      }catch(err){fail(Object.hasOwn(dictionaries.en,err?.code)?err.code:'save-failed')}
      finally{lock(false)}
    }
    const button=(label,onClick,disabled=false,icon)=>h('button',{type:'button',onClick,disabled},icon,t(label))
    const title=(heading,note,action,found=false)=>h('div',{className:'agRow agTitle'},h('div',null,h('h3',null,t(heading)),note&&h('small',{className:found?'agDot':''},note)),action)
    const go=tab=>{pageTo(tab);feedback('');fail('')}
    const overview=status && h('div',null,
      h('section',null,title('cli',status.available?`${t(status.configuredPath?'manual':'detected')} · ${status.effectivePath.split(/[\\/]/).at(-1)}`:t('missing'),button('setup',()=>go('setup')),status.available)),
      h('section',null,title('quotaTitle',usage.data?`${t('updated')} ${stamp(new Date(usage.at))}`:null,button(usage.loading?'checking':'refresh',()=>store.refresh(true),!status.available||usage.loading,glyph('M16 7a7 7 0 1 0 .3 5M16 3v4h-4'))),
        usage.error && h('p',{className:'agNote',role:'alert'},t(usage.error)),
        usage.data?h(Quota,{data:usage.data,t}):h('p',{className:'agNote'},t(status.available?'quotaHint':'cli-missing'))),
      h('section',null,title('display',null,choose(t,['off','percent','bar'],usage.display,store.choose,'display')),
        h('p',{className:'agNote',style:{marginTop:0}},t('displayHint'))))
    const settings=status && h('div',null,
      h('section',null,title('login',login && `${t('host')} · ${login.shell}`,button(message==='copied'?'copied':'copy',copy,!login||busy,glyph('M7 7h10v11H7zM13 4V2H3v12h1'))),
        h('p',{className:'agNote',style:{marginTop:0}},t(login?'loginSteps':'cli-missing')),
        login && h('details',{className:'agRule'},h('summary',null,t('cmd')),h('pre',{ref:commandRef},login.command))),
      h('section',null,h('form',{onSubmit:save},title('cli',t(status.available?'checked':'missing'),null,status.available),
        h('div',{className:'agRule agTitle agRow'},t('executable'),choose(t,['modeAuto','modeManual'],auto?'modeAuto':'modeManual',key=>{setAuto(key==='modeAuto');feedback('');fail('')},'executable',!status.canSave||busy)),
        auto ? h('div',{className:'agPath'},status.configuredPath?t('auto'):status.effectivePath||t('missing')):
          h('input',{value:path,required:true,disabled:busy||!status.canSave,placeholder:t('path'),'aria-label':t('path'),onChange:e=>{setPath(e.target.value);feedback('')}}),
        !status.canSave && h('p',{className:'agNote'},t('save-unavailable')),
        status.canSave && (nextPath!==status.configuredPath || !auto) && h('button',{className:'agSave',type:'submit',disabled:busy || (!auto&&!nextPath) || nextPath===status.configuredPath},t('save')))))
    return h('div',{className:'agySettings'},h('style',null,css),
      h('h2',null,'Antigravity ACP',status?.version && h('small',{className:'agVersion'},`v${status.version}`)),
      h('div',{className:'agTabs'},['overview','setup'].map(k=>h('button',{key:k,type:'button','aria-pressed':page===k,onClick:()=>go(k),disabled:!status||busy},t(k)))),
      !status && !error && h('p',{className:'agNote'},t('loading')),
      error && h('div',{role:'alert',className:'agNote'},t(error),!status && button('retry',()=>reload(n=>n+1))),
      page==='overview'?overview:settings,
      message==='saved' && h('p',{role:'status',className:'agNote'},t(message)))
  }
  const empty=()=>null, noSubscribe=()=>()=>{}
  function ComposerQuota({t,store,directory}) {
    const current=useSyncExternalStore(directory?.subscribe || noSubscribe,directory?.read || empty,empty)?.current
    const usage=useUsage(store), model=String(current?.model||'')
    const index=/gemini/i.test(model)?0:/claude|gpt/i.test(model)?1:-1
    const enabled=current?.provider==='antigravity-acp' && index>=0 && usage.display!=='off'
    useEffect(()=>{
      if(!enabled)return
      const refresh=()=>{if(!document.hidden)store.refresh()}
      refresh()
      window.addEventListener('focus',refresh)
      return ()=>window.removeEventListener('focus',refresh)
    },[enabled,model,store])
    if(!enabled)return null
    const buckets=usage.data?.command?.data?.groups?.[index]?.buckets
    const values=['5h','weekly'].map(k=>Array.isArray(buckets)?buckets.find(b=>b?.window===k):null).filter(b=>Number.isFinite(b?.remaining_fraction) && b.remaining_fraction>=0 && b.remaining_fraction<=1)
    const title=[index===0?'Gemini':'Claude / GPT',...values.map(b=>`${t(b.window==='5h'?'five':'weekly')} ${Math.round(b.remaining_fraction*100)}%`),usage.error?t(usage.error):usage.at?`${t('updated')} ${stamp(new Date(usage.at))}`:'',t('quotaHint'),t('refresh')].filter(Boolean).join('\n')
    return h('button',{type:'button',className:'agyComposerQuota',title,'aria-label':title,disabled:usage.loading,onClick:()=>store.refresh(true),
      style:{display:'inline-flex',alignItems:'center',gap:7,border:'none',background:'none',padding:'4px 5px',borderRadius:6,font:'inherit',fontSize:12,fontVariantNumeric:'tabular-nums',color:'var(--dsw-alias-label-secondary)',cursor:'pointer',whiteSpace:'nowrap'}},
      values.length?values.map(b=>h('span',{key:b.window,style:{display:'inline-flex',alignItems:'center',gap:4}},b.window==='5h'?'5h':'7d',usage.display==='bar'?
        h('span',{style:{background:'color-mix(in srgb,currentColor 14%,transparent)',width:30,height:4,borderRadius:3}},h('span',{style:{display:'block',width:`${b.remaining_fraction*100}%`,height:'100%',borderRadius:3,background:'currentColor'}})):
        h('span',{style:{color:'var(--dsw-alias-label-primary)'}},Math.round(b.remaining_fraction*100)+'%'))):usage.loading?'…':t('quota'))
  }
  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: settings translations`)
    const call = async (method, payload, signal) => {
      const result = await ctx.connection.rpc.call('/api', `dsh-antigravity-settings/${method}`, payload, signal)
      if (!result?.ok) throw Object.assign(new Error('Antigravity ACP request failed'), { code: result?.error?.code })
      return result.value
    }
    const store=usageStore(call), directories=ctx.get('modelDirectories')
    ctx.effect(()=>()=>store.dispose(), `${name}: quota cache`)
    ctx.slots.inject('settings.section.icon',()=>ctx.slots.register({name:'settings.section.icon',id:name},Icon))
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: name, order: 17, label: 'Antigravity ACP', locale: name, inject: () => ({ call,store }),
    }, Settings))
    ctx.slots.inject('conversation.input.right',()=>ctx.slots.register({
      name:'conversation.input.right',id:`${name}-quota`,order:13,locale:name,inject:id=>{
        let dir
        try {dir=id && directories?.directoryFor(id)?.store}catch{}
        return {store,directory:dir?{subscribe:fn=>dir.subscribe(fn),read:()=>dir.getSnapshot()}:null}
      },
    },ComposerQuota))
  }
  return { name, inject: ['connection', 'slots', 'locale','modelDirectories'], apply }
} })
