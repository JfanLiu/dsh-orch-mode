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
