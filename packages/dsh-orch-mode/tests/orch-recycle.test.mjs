import test from 'node:test'
import assert from 'node:assert/strict'
import { createMembers } from '../src/orch-members.js'
import { slotKey } from '../src/orch-team.js'

function setup(){
  let state={members:[{id:'main',name:'A',duty:''},{id:'blue',name:'Blue',duty:'qa',tags:[{text:'ok'}]}],max:5}
  const events=[],busy=new Map(),closed=[],db={team:()=>state,saveTeam:v=>{state=v}},other={}
  const session={id:'parent',get seq(){return events.length},eventAt:i=>events[i]}
  const team=createMembers({storeFor:()=>db,open:()=>other,busy,release:key=>closed.push(key)})
  const say=(text,kind='user')=>events.push({seq:events.length,type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})
  const edit=(action,executor='Blue',new_name)=>team.manageEdit(session,{}, {action,executor,new_name})
  return {session,events,busy,other,closed,say,edit,db}
}

test('recycle needs explicit live authority, never a creation grant, quote, tool message or stale turn',()=>{
  const {say,edit,events,session}=setup()
  for(const text of ['不用改','回收执行者 Blue?','请不要回收执行者 Blue','回收执行者 Blue2','“回收执行者 Blue”','请翻译：\n回收执行者 Blue','如果可以，回收执行者 Blue']) {
    say(text);assert.throws(()=>edit('remove'))
  }
  say('回收执行者 Blue','orch-execution');assert.throws(()=>edit('remove'))
  say('回收执行者 Blue');session.inheritedEventCount=events.length;assert.throws(()=>edit('remove'))
  say('回收执行者 Blue');events.push({type:'turn/end'});assert.throws(()=>edit('remove'))
})

test('protect main, busy and unread members, release only retired slot and restore its identity',()=>{
  const {busy,closed,other,say,edit,db}=setup(),key=slotKey('parent','blue')
  say('删除执行者 A');assert.throws(()=>edit('remove','A'),/protected/)
  say('将执行者 Blue 改成 A');assert.throws(()=>edit('rename','Blue','A'),/unique/)
  say('请把执行者 Blue 改名为 Sky');assert.throws(()=>edit('rename','Blue','Wrong'))
  edit('rename','Blue','Sky');say('回收执行者 Sky');busy.set(key,true)
  assert.throws(()=>edit('remove','Sky'),/finish/);busy.clear();other.receipt=()=>({read:false})
  assert.throws(()=>edit('remove','Sky'),/collect/i);assert.deepEqual(closed,[])
  other.receipt=()=>({read:true});edit('remove','Sky');assert.deepEqual(closed,[key]);assert.equal(db.team().members.length,1)
  assert.throws(()=>edit('restore','Sky'));say('恢复执行者 Sky');edit('restore','Sky')
  assert.deepEqual(db.team().members[1],{id:'blue',name:'Sky',duty:'qa',tags:[{text:'ok'}]})
  assert.deepEqual(db.team().archived,[]);assert.deepEqual(db.team().retired,[])
})
