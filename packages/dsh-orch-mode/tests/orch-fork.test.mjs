import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { branchJournal } from '../src/orch-fork.js'
import { openOrchStore } from '../src/orch-store.js'
import { createOrchContext } from '../src/orch-context.js'
import { authorize } from '../src/orch-team.js'
import { backgroundAllowed } from '../src/orch-join.js'

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'orch-fork-')),stores=new Map(),context=createOrchContext({root})
  const open=id=>{if(!stores.has(id))stores.set(id,openOrchStore(root,id));return stores.get(id)}
  const journal=branchJournal({root,open,attached:()=>true})
  t.after(()=>{journal.close();context.dispose();for(const db of stores.values())db.close();rmSync(root,{recursive:true,force:true})})
  const session=(id,events,count=0)=>({id,header:{cwd:'test'},inheritedEventCount:count,seq:events.length,eventAt:i=>events[i],readEvents:async(a,b)=>events.slice(a,b)})
  return {open,context,journal,session}
}
const msg=(s)=>({type:'text',text:s})
const result=(id,obj)=>({type:'tool/result',data:{message:{id:'m'+id,toolCallId:id,content:[msg(JSON.stringify(obj))]}}})
const log=()=>[
  {type:'user/message',data:{id:'u1',source:{kind:'user'},content:[msg('创建一个执行者 Red')]}},
  {type:'tool/call',data:{callId:'a',name:'orch_manage'}},
  result('a',{executors:[{name:'Red',duty:'review',childId:'forged'}],max:12}),
  {type:'tool/call',data:{callId:'b',name:'context',arguments:JSON.stringify({action:'memory',summary:'before'})}},
  result('b',{ok:true,note:'before'}),{type:'turn/end',data:{}},
  {type:'user/message',data:{id:'u2',source:{kind:'user'},content:[msg('后台运行之后的任务')]}}
].map((e,seq)=>({...e,seq,time:Date.now()-100+seq}))

test('legacy receipt fallback cannot claim another executor, copy grants or inherit new direct instructions',async t=>{
  const {session,open,journal,context}=fixture(t),events=log(),s=session('legacy',events,6)
  await journal.ensure(s,context)
  const db=open(s.id)
  assert.equal(db.team().members[0].name,'Red');assert.equal(db.childSessionId(),null);assert.equal(db.team().max,undefined)
  assert.equal(context.scope(s.id,'planner').execute({action:'memory'}).note,'before')
  assert.throws(()=>authorize(session('other',events.slice(0,6),6),db,[{name:'Red'}]))
  assert.equal(backgroundAllowed(session('other',events,7)),false)
})

test('watermarks preserve prior evidence and notes; teams, permissions, receipts and changes never cross branches',async t=>{
  const {session,open,journal,context}=fixture(t),events=log(),source=session('source',events),db=open('source')
  db.saveTeam({members:[{id:'main',name:'First',duty:'work'}],max:12,grantSeq:1})
  db.saveReceipt({status:'running',background:true});db.saveRun({status:'running'});db.record({type:'evidence',text:'before'})
  events[5].time=Date.now()
  journal.observe(source,events[5])
  db.saveTeam({members:[{id:'main',name:'Future',duty:'not inherited'}]});db.record({type:'evidence',text:'after'})
  const dest=session('copy',events,6);await journal.ensure(dest,context)
  const copy=open('copy');assert.equal(copy.team().members[0].name,'First');assert.equal(copy.team().max,undefined)
  assert.equal(copy.receipt(),null);assert.equal(copy.lastRun().status,'interrupted')
  assert.deepEqual(copy.recall({}).map(r=>r.text),['before'])
  copy.saveTeam({members:[{id:'main',name:'Mine',duty:''}]});await journal.ensure(session('copy',events,6),context)
  assert.equal(copy.team().members[0].name,'Mine');assert.equal(db.team().members[0].name,'Future')
})
