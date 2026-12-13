import test from 'node:test'
import assert from 'node:assert/strict'
import { createOrchContext } from '../src/orch-context.js'
const opts = { provider:'p', model:'m', contextWindow:10240, maxTokens:1728 }
const msg = (role, text) => ({ role, content:[{ type:'text', text }] })
const pair = (id, text, name='pwsh') => [{ role:'assistant', content:[{ type:'tool-call', name, id, arguments:'{}' }] }, { ...msg('tool', text), toolCallId:id }]
const data = n => `ID${n}-abcdef\n${'abcd'.repeat(1350)}\nEND${n}`
const body = m => m.content.map(c=>c.text).join('')
const list = mem => mem.execute({action:'inspect'}).entries
function fixture(t) {
  const store = createOrchContext()
  t.after(()=>store.dispose())
  return { get:()=>store.scope('a','executor'), close:()=>store.disposeSession('a') }
}

test('same-route detached child preserves previous prefix including status, reconnects no payload before projection', t=>{
  const {get,close} = fixture(t)
  const history=[msg('user','u'),...pair('a','first result')]
  const a=get().project(history,opts)
  get().usage({ inputTokens:300,cacheReadTokens:100 })
  const ids=[list(get())[0].id]
  close()
  assert.equal(get().execute({action:'read',ids}).ok,false)
  const b=get().project([...structuredClone(history),msg('user','followup')],opts)
  assert.deepEqual(b.slice(0,a.length),a)
  assert.equal(get().meter.cache,'25%')
  assert.equal(get().execute({action:'read',ids}).text,'first result')
})

test('four long tickets survive pressure and stable clips survive detach, budget oscillation and manual overrides', t=>{
  const {get,close}=fixture(t)
  const history=[msg('user','u'.repeat(5100))]
  let last
  for(let i=1;i<=4;i++) {
    history.push(...pair(String(i),data(i)))
    const view=get().project(history,opts)
    if(i===4) assert.deepEqual(view.slice(0,last.length),last)
    for(let n=1;n<=i;n++)assert.match(body(view[2*n]),new RegExp(`ID${n}-abcdef`))
    last=view.slice() // an unchanged request now returns the original array
  }
  const target=list(get()).find(e=>e.mode==='offloaded')
  assert.ok(target)
  const ids=[target.id]
  close()
  history.push(msg('user','resume'))
  const next=get().project(history,opts)
  assert.deepEqual(next.slice(0,last.length),last)
  assert.ok(!get().meter.overBudget)
  assert.equal(get().execute({action:'read',ids,offset:400,chars:8}).text,data(4).slice(400,408))
  get().execute({action:'drop',ids})
  get().project(history,opts)
  assert.equal(list(get()).find(e=>e.id===ids[0]).mode,'dropped')
  get().execute({action:'restore',ids})
  get().project(history,{...opts,contextWindow:64000})
  assert.ok(list(get()).every(e=>e.mode==='original'))
})

test('edited old tool results and a different model cannot inherit stale usage or clips', t=>{
  const {get,close}=fixture(t), initial=[msg('user','task'),...pair('t',data(1).repeat(6))]
  get().project(initial,opts)
  get().usage({inputTokens:100,cacheReadTokens:900})
  const ids=[list(get())[0].id]
  close()
  const view=get().project([initial[0],...pair('t','new result')],{...opts,model:'other'})
  assert.equal(get().meter.cache,null)
  assert.equal(get().meter.adjustment,0)
  assert.match(body(view.at(-1)),/^new result/)
  assert.equal(get().execute({action:'read',ids}).ok,false)
})

test('a fresh context read page cannot be silently split under pressure',t=>{
  const {get}=fixture(t)
  const payload='甲'.repeat(1100)+'needle'+'乙'.repeat(800)
  const view=get().project([msg('user','x'.repeat(19600)),...pair('a',payload,'context')],opts)
  assert.ok(get().meter.overBudget || body(view.at(-1)).includes('needle'))
})

test('old bias must not reject a small replacement after a high-density result is removed', t=>{
  const {get}=fixture(t), history=[msg('user','goal'),...pair('a',data(1))]
  get().project(history,opts)
  get().usage({inputTokens:7800})
  get().execute({action:'drop',ids:[list(get())[0].id]})
  get().project([...history,...pair('b',data(2).repeat(2))],opts)
  assert.equal(list(get())[0].mode,'original')
})

test('wrapped base64 after a long plain header is not treated as ordinary prose',t=>{
  const {get}=fixture(t)
  const dense='A'.repeat(1000)+Array(190).fill('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/').join('\n')
  get().project([msg('user','u'), ...pair('t',dense)],opts)
  assert.ok(!get().meter.overBudget)
  assert.equal(list(get())[0].mode,'offloaded')
})

test('replacement invalidates calibration even when first message and total size match',t=>{
  const {get}=fixture(t)
  const history=[msg('user','u'),...pair('a','123')]
  get().project(history,opts)
  get().usage({inputTokens:6100})
  get().project([history[0],...pair('a','456')],opts)
  assert.equal(get().meter.adjustment,0)
})

test('bounded detached hints evict old handles without losing durable explicit edits',t=>{
  const s=createOrchContext(); t.after(()=>s.dispose())
  const history=[msg('user','u'),...pair('a',data(1))]
  for(let i=0;i<70;i++){
    const mem=s.scope(String(i),'executor');mem.project(history,opts)
    if(!i) mem.execute({action:'drop',ids:[list(mem)[0].id]})
    mem.usage({inputTokens:40,cacheReadTokens:100})
    s.disposeSession(String(i))
  }
  const old=s.scope('0','executor');old.project(history,opts)
  assert.equal(old.meter.cache,null)
  assert.equal(list(old)[0].mode,'dropped')
})

test('seeded pressure sweep preserves roles, tool pairing, unicode pages and source bytes',t=>{
  const {get,close}=fixture(t)
  let seed=13
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
  const texts=['你好🙂λ','a\r\n💻文字','abcd','0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/']
  for(let run=0;run<32;run++){
    const history=[msg('system','immutable'),msg('user','decision-'+run)]
    const raw=[]
    for(let i=0;i<9;i++){
      const original=texts[next(texts.length)].repeat(5+next(260))
      raw.push(original);history.push(...pair(`${run}:${i}`,original))
      if(next(4)===0) close()
      const snapshot=structuredClone(history)
      const view=get().project(history,{...opts,contextWindow:[5000,8192,16384][next(3)],model:['a','b'][next(2)]})
      assert.deepEqual(history,snapshot)
      assert.deepEqual(view.slice(0,2),history.slice(0,2))
      assert.equal(view.length,history.length)
      for(let j=2;j<view.length;j+=2){assert.deepEqual(view[j],history[j]);assert.equal(view[j+1].toolCallId,view[j].content[0].id)}
      assert.ok(!get().meter.overBudget)
      const entries=list(get()), ix=next(entries.length),ids=[entries[ix].id]
      let offset=0,value=''
      do {
        const page=get().execute({action:'read',ids,offset,chars:191})
        assert.ok(page.ok && page.text.isWellFormed()); value+=page.text;offset=page.nextOffset
      }while(offset!=null)
      assert.equal(value,raw[i-ix])
      if(i%3===0)get().execute({action:'shorten',ids,chars:128})
    }
  }
})

test('historical meter lines alone never force compaction of protected text',t=>{
  const {get}=fixture(t), history=[msg('user','u')]
  for(let i=0;i<10;i++){
    history.push(...pair(String(i),'ok'))
    get().project(history,opts)
  }
  history.push(msg('user','x'.repeat(5000)))
  const fresh=createOrchContext();t.after(()=>fresh.dispose())
  const mem=fresh.scope('other','executor');mem.project(history,opts)
  const exact={...opts,maxTokens:opts.contextWindow-320-mem.meter.used}
  const view=get().project(history,exact)
  assert.equal(get().meter.overBudget,false)
  assert.deepEqual(view,history)
})
