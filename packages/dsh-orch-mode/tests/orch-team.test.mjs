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

import {authorize} from '../src/orch-team.js'
test('literal latest human grant is bounded, not a tool or a repeated request',t=>{
  const db=fixture(t).open(),entries=[{name:'Red'},{name:'Blue'}]
  const input=(text,kind='user')=>({seq:1,eventAt:()=>({seq:0,type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})})
  const request='请新建两个执行者，分别叫 Red 和 Blue'
  assert.equal(authorize(input(request),db,entries,true),0)
  assert.equal(authorize(input('创建 2 个 Sol 执行者'),db,entries,true),0)
  assert.throws(()=>authorize(input(request,'tool'),db,entries,true))
  assert.throws(()=>authorize(input('不要'+request),db,entries,true))
  assert.throws(()=>authorize(input('任务多，请仔细研究'),db,entries,true))
  assert.throws(()=>authorize(input('创建一个执行者'),db,entries,true))
  assert.throws(()=>authorize(input('再加两个执行者'),db,entries,true))
  db.saveTeam({grantSeq:0});assert.throws(()=>authorize(input(request),db,entries,true))
})
