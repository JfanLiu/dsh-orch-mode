import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openOrchStore } from '../src/orch-store.js'
import { MAIN, memberOf, planAdd, roster, slotKey } from '../src/orch-team.js'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'orch-team-')), dbs=new Set()
  t.after(()=>{for(const db of dbs)db.close();rmSync(root,{recursive:true,force:true})})
  return { open(id=MAIN){const db=openOrchStore(root,slotKey('owner',id));dbs.add(db);return db}, close(db){db.close();dbs.delete(db)} }
}
test('legacy executor survives adding a group; child, cursor and evidence are separate after restart',t=>{
  const {open,close}=fixture(t),main=open()
  assert.equal(memberOf(main).id,MAIN)
  main.setChildSessionId('existing');main.setHumanCursor(62)
  main.record({type:'brief',text:'main only'})
  const {members,added}=planAdd(main,[{name:'Dot'},{name:'Mish'}],true)
  assert.equal(members.length,3);main.saveTeam({members})
  const dot=open(added[0].id);dot.setChildSessionId('other');dot.setHumanCursor(7)
  dot.record({type:'brief',text:'dot only'});close(main);close(dot)
  const next=open(),other=open(memberOf(next,'DOT').id)
  assert.equal(next.childSessionId(),'existing');assert.equal(next.humanCursor(),62)
  assert.equal(other.childSessionId(),'other');assert.equal(other.humanCursor(),7)
  assert.equal(other.recall({ref:'x:1'})[0].text,'dot only')
  assert.equal(next.recall({ref:'x:1'})[0].text,'main only')
  assert.throws(()=>memberOf(next));assert.throws(()=>memberOf(next,'not here'))
})
test('a new group reuses only pristine default, validates all names before saving',t=>{
  const db=fixture(t).open()
  assert.throws(()=>planAdd(db,[{name:'Dot'},{name:'ＤＯＴ'}],true))
  assert.throws(()=>planAdd(db,[{name:'x\ny'}],true))
  assert.throws(()=>planAdd(db,[{name:'main'}],false))
  assert.equal(roster(db).length,1)
  const {members}=planAdd(db,[{name:'Dot'},{name:'Mish'}],true)
  assert.equal(members.length,2); assert.equal(members[0].id,MAIN)
  db.saveTeam({members});assert.throws(()=>planAdd(db,[{name:'mish'}],false))
  assert.deepEqual(roster(db),members)
})

test('the actual 12-slot limit counts the default only when it is not reused',t=>{
  const db=fixture(t).open(),entries=Array.from({length:12},(_,i)=>({name:`E${i}`}))
  assert.throws(()=>planAdd(db,entries,false),/count/)
  assert.throws(()=>planAdd(db,[...entries,{name:'extra'}],true),/1–12/)
  assert.throws(()=>planAdd(db,[null],true),/executor names/)
  const {members}=planAdd(db,entries,true)
  assert.equal(members.length,12);db.saveTeam({members})
  assert.throws(()=>planAdd(db,[{name:'extra'}],true),/count/)
  assert.deepEqual(roster(db),members)
})

import {mailbox} from '../src/orch-mail.js'
test('handoff remains unread until a successful matching DSH tool result; stale work is never replayed',async t=>{
  const db=fixture(t).open(),session={},team={rows:()=>roster(db),dbFor:()=>db,key:()=>MAIN}
  db.saveReceipt({task:'t1',executor:'默认',status:'running'})
  const one=mailbox(team,new Map())
  assert.equal((await one.wait(session,'any',undefined,'lost')).results[0].status,'interrupted')
  const next=mailbox(team,new Map())
  assert.equal((await next.wait(session,'any',undefined,'cancelled')).results.length,1)
  next.acknowledge(session,{toolCallId:'cancelled',isError:true})
  assert.equal((await next.wait(session,'any',undefined,'success')).results.length,1)
  next.acknowledge(session,{toolCallId:'success'})
  assert.equal((await next.wait(session,'any')).results.length,0)
})

import { setTags,trackRun } from '../src/orch-board.js'
test('timeline persists public task and tag transitions, independently of handoffs and direct chat',async t=>{
  const {open,close}=fixture(t),main=open(),{members}=planAdd(main,[{name:'Red'},{name:'Blue'}],true)
  main.saveTeam({members})
  const tag=tags=>setTags(main,[{name:'Red',tags}]),blue=open(members[1].id)
  await trackRun(main,null,async()=>{
    tag([{text:'待确认'}]);tag([{text:'待确认'}]);main.markChat()
    await trackRun(blue,null,async()=>({status:'error'}),{main,member:members[1],task:'测试'})
    setTags(main,[{name:'Red',task:'确认范围'}]);tag([{text:'已确认',color:'green'}]);tag([])
    return {status:'completed',text:'sensitive handoff'}
  },{main,member:members[0],task:'讨论方案'})
  assert.throws(()=>setTags(main,[{name:'Red',task:'nope'},{name:'Blue',task:'bad\nlabel'}]))
  assert.equal(main.timelineVersion(),8)
  close(main);const restored=open(),red=restored.timeline(MAIN)
  assert.deepEqual(red.items.map(e=>e.kind),['finish','change','change','change','change','start'])
  assert.equal(red.items[0].task,'确认范围');assert.equal(red.items[1].before.tags[0].text,'已确认')
  assert.equal(red.items[3].tags[0].text,'待确认');assert.equal(red.items.at(-1).task,'讨论方案')
  assert.equal(restored.timeline(members[1].id).items[0].status,'error')
  assert.ok(!JSON.stringify(red).includes('sensitive'))
  for(let n=0;n<24;n++)setTags(restored,[{name:'Red',task:'t'+n}])
  const first=restored.timeline(MAIN),second=restored.timeline(MAIN,first.before)
  assert.equal(first.items.length,20);assert.equal(second.items.length,10);assert.equal(second.before,null)
  assert.equal(new Set([...first.items,...second.items].map(m=>m.seq)).size,30)
})
