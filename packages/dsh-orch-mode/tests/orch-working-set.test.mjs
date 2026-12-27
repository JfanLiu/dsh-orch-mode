import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CONTEXT_WINDOW_EXCEEDED_CODE } from '@deepseek-ai/dsh-llm'
import { createOrchContext,withOrchContext } from '../src/orch-context.js'
const text = text=>({type:'text',text})
const user = (id,s,kind='user')=>({role:'user',id,source:{kind},content:[text(s)]})
const sessionOf = rows=>({seq:rows.length,eventAt:i=>rows[i]})
const old=user('first','old objective '+('abc '.repeat(50000)))
const ask=user('last','continue carefully')
const session=sessionOf([{type:'user/message',data:old},{type:'user/message',data:ask}])
const options={archiveSession:session,provider:'xm',model:'small',contextWindow:8192,maxTokens:1024,tools:[{name:'context'}]}
function scope(t,role='planner') { const ctx=createOrchContext(); t.after(()=>ctx.dispose());return ctx.scope('unit',role) }

test('archive is scoped to visible content, pages by event, redacts credentials and excludes reasoning',t=>{
  const mem=scope(t,'executor')
  const s=sessionOf([{type:'user/message',data:user('1','never show this','runtime-context')},
    {type:'assistant/message',data:{message:{content:[{type:'reasoning',text:'private'},text('ok password=abc123')]}}},
    {type:'user/message',data:user('2','😀details','orch-planner')}])
  const read=args=>mem.execute({action:'history',...args},s)
  assert.equal(read({seq:0}).ok,false)
  assert.equal(read({query:'private'}).entries.length,0)
  assert.equal(read({query:'abc123'}).entries.length,0)
  assert.equal(read({before:2}).entries[0].kind,'answer')
  const p=read({seq:2,chars:1});assert.equal(p.text,'😀');assert.equal(read({seq:2,offset:p.nextOffset}).text,'details')
  for(const args of [{seq:-1},{seq:3},{chars:2049},{before:5},{seq:2,query:'x'}])assert.equal(read(args).ok,false)
})

test('working note survives reopening but never crosses role or session and may be cleared',t=>{
  const root=mkdtempSync(join(tmpdir(),'orch-note-'))
  let ctx=createOrchContext({root});t.after(()=>{ctx.dispose();rmSync(root,{recursive:true,force:true})})
  const read={action:'memory'},save=summary=>ctx.scope('a','planner').execute({...read,summary},session)
  assert.equal(save('x'.repeat(3201)).ok,false);assert.equal(save('check event 1').ok,true)
  ctx.dispose();ctx=createOrchContext({root})
  assert.equal(ctx.scope('a','executor').execute(read).note,'');assert.equal(ctx.scope('b','planner').execute(read).note,'')
  const mem=ctx.scope('a','planner');assert.equal(mem.execute(read).note,'check event 1')
  assert.ok(JSON.stringify(mem.project([old,ask],options)).includes('check event 1'))
  assert.equal(save('').note,'')
})

test('new assignments supersede older notes; full text survives bounded replay and reload',t=>{
  const root=mkdtempSync(join(tmpdir(),'orch-preview-'))
  let ctx=createOrchContext({root});t.after(()=>{ctx.dispose();rmSync(root,{recursive:true,force:true})})
  const brief=user('wave','use v0.2.5','orch-planner')
  const opts={...options,tools:[{name:'mem'}],archiveSession:sessionOf([{type:'user/message',data:old},{type:'user/message',data:brief}])}
  const summary='v0.2.3 '+ '🚀'.repeat(1400)+'MIDDLE'+'ok. '.repeat(850)+' do not push'
  const task=()=>ctx.scope('child','task')
  assert.ok(task().execute({action:'memory',summary},{seq:1},true).ok)
  const view=()=>task().project([old,brief],opts)
  const result=view(),guide=result.at(-1).content[0].text
  assert.match(guide,/newer request p:1/);assert.match(guide,/v0\.2\.3/);assert.match(guide,/mem load/)
  assert.match(guide,/do not push/);assert.doesNotMatch(guide,/MIDDLE/);assert.ok(guide.isWellFormed())
  assert.equal(result.at(-1).content.at(-1).text,'use v0.2.5')
  ctx.dispose();ctx=createOrchContext({root})
  assert.deepEqual(view(),result);assert.equal(task().execute({action:'memory'}).note,summary)
})

test('32K executor keeps current instructions, atomic recent calls and page; returning to a large model recovers history',t=>{
  const mem=scope(t,'executor'),policy=user('cfg','current permission policy','agent-instructions')
  const call={role:'assistant',content:['a','b'].map(id=>({type:'tool-call',name:'context',id,arguments:'{}'}))}
  const messages=[policy,old,ask,call,...['a','b'].map(toolCallId=>({role:'tool',toolCallId,content:[text('evidence '+toolCallId)]}))]
  const before=JSON.stringify(messages),view=mem.project(messages,{...options,contextWindow:32768})
  assert.ok(mem.meter.workingSet && !mem.meter.overBudget && mem.meter.used<32768-mem.meter.reserve)
  assert.equal(view[0],policy);assert.equal(view.at(-3),call);assert.deepEqual(view.slice(-2),messages.slice(-2))
  assert.equal(JSON.stringify(messages),before);assert.ok(!view.includes(old))
  assert.ok(mem.project(messages,{...options,model:'large',contextWindow:256000}).includes(old))
})

test('oversized completed call arguments leave a receipt, never an orphan result',t=>{
  const mem=scope(t),call={role:'assistant',content:[{type:'tool-call',id:'sent',name:'pwsh',arguments:'large '.repeat(9000)}]}
  const result={role:'tool',toolCallId:'sent',content:[text('already done')]}
  const archiveSession=sessionOf([{type:'user/message',data:ask},{type:'tool/result',data:{message:result}}])
  const view=mem.project([ask,call,result],{...options,archiveSession})
  assert.equal(view.length,1);assert.match(view[0].content[0].text,/newest seq=1/)
  assert.equal(mem.execute({action:'history',seq:1},archiveSession).text,'already done')
})

test('oversize live request points to exact original and never truncates required images',t=>{
  const mem=scope(t);const [m]=mem.project([old],options)
  assert.ok(mem.meter.workingSet && m.content[0].text.includes('seq=0'))
  assert.ok(mem.execute({action:'history',seq:0,offset:18000},session).text.length)
  const image={...old,content:[...old.content,{type:'image'}]}
  assert.equal(mem.project([image],options)[0],image);assert.ok(mem.meter.overBudget)
})

const modern={...options,tools:[{name:'mem'}]}
const exchange=(id,name,s)=>[{role:'assistant',content:[{type:'tool-call',id,name,arguments:'{}'}]},
  {role:'tool',toolCallId:id,content:[text(s)]}]

test('rehydrate exact append-only prefix after disposal and database restart, not a moving tail',t=>{
  const root=mkdtempSync(join(tmpdir(),'orch-prefix-'))
  let ctx=createOrchContext({root})
  t.after(()=>{ctx.dispose();rmSync(root,{recursive:true,force:true})})
  const task=()=>ctx.scope('persistent','task')
  const first=[old,user('a','prior brief','orch-planner'),ask,...exchange('check','read','sensitive-tool-output')]
  task().execute({action:'memory',summary:'frozen checkpoint'},session)
  const prefix=task().project(first,modern)
  assert.ok(task().meter.workingSet && !prefix.includes(old))
  task().execute({action:'memory',summary:'updated after projection'},session)
  ctx.disposeSession('persistent')
  const more=[...structuredClone(first),user('next','delegation two','orch-planner')]
  const expected=[...prefix,more.at(-1)]
  assert.deepEqual(task().project(more,modern),expected)
  ctx.dispose();ctx=createOrchContext({root})
  const third=user('third','delegation three','orch-planner')
  const history=[...more,third]
  assert.deepEqual(task().project(history,modern),[...expected,third])
  assert.equal(task().execute({action:'memory'}).note,'updated after projection')
  assert.doesNotMatch(JSON.stringify(ctx.scope('persistent','executor').project(history,modern)),/frozen checkpoint/)
  assert.doesNotMatch(JSON.stringify(ctx.scope('other','task').project(history,modern)),/frozen checkpoint/)
  for(const change of [{model:'different'},{maxTokens:1200},{system:'new policy'},{tools:[{name:'mem'},{name:'read'}]}]) {
    task().project(history,modern)
    ctx.disposeSession('persistent')
    const result=task().project([...history,user('four','new instruction')],{...modern,...change})
    assert.match(result.at(-1).content[0].text,/Orch working set/)
  }
  task().project(history,modern);ctx.disposeSession('persistent')
  const replaced=[user('replacement','new first message'),...history.slice(1)]
  assert.deepEqual(task().project(replaced,modern),replaced)
})

test('oversized brief reconstructs the exact excerpt and renewed pressure rolls the boundary',t=>{
  const ctx=createOrchContext();t.after(()=>ctx.dispose())
  const task=()=>ctx.scope('example','task')
  const prefix=task().project([old],modern)
  ctx.disposeSession('example')
  assert.deepEqual(task().project([old,ask],modern),[...prefix,ask])
  const next=[old,ask,user('massive','bulk '.repeat(8000)),user('end','last brief')]
  const rebuilt=task().project(next,modern)
  assert.match(rebuilt.at(-1).content[0].text,/Orch working set/)
  ctx.disposeSession('example')
  assert.deepEqual(task().project([...next,ask],modern),[...rebuilt,ask])
})

test('mem is quiet until pressure, warns once even in a tiny window and retains a stable compact prefix',t=>{
  for (const window of [2048,8192]) {
    const m=scope(t),cfg={...modern,contextWindow:window,maxTokens:window/8}
    const events=[ask,...exchange('one','read','small output')]
    assert.equal(m.project(events,cfg),events)
    const budget=window-m.meter.reserve
    const payload='a'.repeat(Math.floor((budget*0.83-m.meter.used)*3))
    const full=[ask,...exchange('one','read',payload)]
    const near=m.project(full,cfg)
    assert.match(JSON.stringify(near),/mem\(\{action:'save',text:/)
    assert.equal(near.at(-1).content[0].text,payload)
    assert.equal(m.meter.offloaded,0)
    m.execute({action:'memory',summary:'use the archived benchmark'},session)
    assert.doesNotMatch(JSON.stringify(m.project(full,cfg)),/mem\(\{action:'save'/)
    const next=[...full,...exchange('w','orch_wait','final evidence '.repeat(Math.ceil(budget/40)))]
    const small=m.project(next,cfg)
    assert.equal(m.meter.workingSet,true);assert.ok(!m.meter.overBudget)
    assert.equal(small.at(-1),next.at(-1));assert.match(JSON.stringify(small),/use the archived benchmark/)
    assert.doesNotMatch(JSON.stringify(small),/\[ctx ~|offloaded|context action=/)
    const more=m.project([...structuredClone(next),...exchange('s','mem','saved')],cfg)
    assert.deepEqual(more.slice(0,small.length),small)
    const replaced=m.project([ask,...exchange('a','read','totally different')],cfg)
    assert.doesNotMatch(JSON.stringify(replaced),/benchmark|final evidence/)
  }
})

test('task and direct contexts never share notes, wait handoff survives a later save and fresh groups',t=>{
  const ctx=createOrchContext();t.after(()=>ctx.dispose())
  const task=ctx.scope('role','task')
  task.execute({action:'memory',summary:'task note'},session)
  const policy=user('policy','permission limited','agent-instructions')
  const receipt=exchange('wait','orch_wait','decision details '.repeat(700))
  const messages=[policy,old,ask,...receipt,...exchange('poll','orch_wait','{"running":["A"],"ready":[]}'),...exchange('page','mem','task note')]
  const compact=task.project(messages,modern)
  assert.deepEqual(compact.slice(-2),messages.slice(-2));assert.equal(compact[0],policy)
  assert.ok(receipt.every(m=>compact.includes(m)))
  assert.ok(task.meter.workingSet && !task.meter.overBudget)
  ctx.disposeSession('role')
  assert.equal(ctx.scope('role','executor').execute({action:'memory'}).note,'')
  assert.equal(ctx.scope('role','task').execute({action:'memory'}).note,'task note')
  assert.equal(ctx.scope('role','task').meter,null)
})

test('ACP bypasses stale local pressure, warnings, usage calibration and legacy edits; task dispatch uses its own note',async t=>{
  const context=createOrchContext();t.after(()=>context.dispose())
  const task=context.scope('kid','task'),remote={...modern,provider:'antigravity-acp'}
  const messages=[old,ask,...exchange('wait','orch_wait','COMPLETE handoff')]
  task.execute({action:'memory',summary:'task only'},session)
  task.project(messages,modern)
  const id=task.execute({action:'inspect'}).entries[0].id
  task.execute({action:'drop',ids:[id]})
  const host={context,executorSessions:new Set(['kid']),taskSessions:new Set(['kid'])}
  const sent=[]
  const llm={resolveModelInfo:async provider=>{assert.notEqual(provider,remote.provider);return {context:{contextWindow:8192}}},stream:req=>{sent.push(req.messages);return []}}
  const handle=withOrchContext({llm,sessions:new Map([['kid',session]])},host)
  const run=opts=>Array.fromAsync(handle({...opts,sessionId:'kid',messages},()=>{sent.push(messages);return []}))
  await run(remote);assert.equal(sent[0],messages);assert.equal(task.meter,null)
  task.usage({inputTokens:280000})
  await run(remote);assert.equal(sent[1],messages);assert.equal(task.meter,null)
  await run(modern);assert.match(JSON.stringify(sent[2]),/task only/)
  assert.equal(sent[2].at(-1),messages.at(-1))
})

test('oversize wait receipt identifies its own event, not a later unrelated tool result',t=>{
  const m=scope(t),w=exchange('w','orch_wait','huge '.repeat(6000)),b=exchange('b','mem','done')
  const archiveSession=sessionOf([{type:'user/message',data:ask},...([w,b].map(([,message])=>({type:'tool/result',data:{message}})))])
  const result=m.project([ask,...w,...b],{...modern,archiveSession})
  assert.match(JSON.stringify(result),/orch_wait results p:1.*ref:'p:1'/)
  assert.deepEqual(result.slice(-2),b);assert.equal(result.length,3)
})

test('one smaller retry for early provider overflow, never replay after a visible delta',async t=>{
  const context=createOrchContext();t.after(()=>context.dispose())
  const fail={type:'finish',reason:{kind:'error',failure:{code:CONTEXT_WINDOW_EXCEEDED_CODE}}}
  const req={...options,sessionId:'unit',messages:[user('a','hello '.repeat(2300)),ask]}
  const llm={resolveModelInfo:async()=>({context:{contextWindow:8192}}),stream:target=>{sent.push(target);return [fail]}}
  const sent=[];const handle=withOrchContext({llm,sessions:new Map([['unit',session]])},{context,attached:()=>true})
  assert.deepEqual(await Array.fromAsync(handle(req,()=>[fail])),[fail]);assert.equal(sent.length,1)
  assert.ok(JSON.stringify(sent[0].messages).length<JSON.stringify(req.messages).length)
  const delta={type:'text-delta',text:'partial'};assert.deepEqual(await Array.fromAsync(handle(req,()=>[delta,fail])),[delta,fail]);assert.equal(sent.length,1)
})
