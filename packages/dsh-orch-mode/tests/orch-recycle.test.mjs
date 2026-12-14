import test from 'node:test'
import assert from 'node:assert/strict'
import { createMembers } from '../src/orch-members.js'
import { slotKey } from '../src/orch-team.js'

function setup(){
  let state={members:[{id:'main',name:'A',duty:''},{id:'blue',name:'Blue',duty:'qa',tags:[{text:'ok'}]}],max:5}
  const busy=new Map(),closed=[],db={team:()=>state,saveTeam:v=>{state=v}},other={}
  const session={id:'parent',seq:2,eventAt:()=>assert.fail('Roster must not read human text')}
  const team=createMembers({storeFor:()=>db,open:()=>other,busy,release:key=>closed.push(key)})
  const edit=(action,executor='Blue',new_name)=>team.manageEdit(session,{}, {action,executor,new_name})
  return {busy,other,closed,edit,db}
}

test('direct roster operations validate structured input without forwarding UI-only actions',()=>{
  const {edit,db}=setup(),state=db.team()
  for(const args of [['remove',''],['remove','missing'],['remove','Blue','extra'],['select','Blue'],['add','Blue'],['rename','Blue'],['restore','Blue']]) {
    assert.throws(()=>edit(...args),{code:'invalid-input'})
    assert.equal(db.team(),state)
  }
})

test('protect main, busy and unread members, release only retired slot and restore its identity',()=>{
  const {busy,closed,other,edit,db}=setup(),key=slotKey('parent','blue')
  assert.throws(()=>edit('remove','A'),/protected/)
  assert.throws(()=>edit('rename','Blue','A'),/unique/)
  edit('rename','Blue','Sky');busy.set(key,true)
  assert.throws(()=>edit('remove','Sky'),/finish/);assert.throws(()=>edit('rename','Sky','X'),/finish/)
  busy.clear();other.receipt=()=>({read:false})
  assert.throws(()=>edit('remove','Sky'),/collect/i);assert.throws(()=>edit('rename','Sky','X'),/collect/i);assert.deepEqual(closed,[])
  other.receipt=()=>({read:true});edit('remove','Sky');assert.deepEqual(closed,[key]);assert.equal(db.team().members.length,1)
  busy.set(key,true);assert.throws(()=>edit('restore','Sky'),/finish/);busy.clear()
  edit('restore','Sky')
  assert.deepEqual(db.team().members[1],{id:'blue',name:'Sky',duty:'qa',tags:[{text:'ok'}]})
  assert.deepEqual(db.team().archived,[]);assert.deepEqual(db.team().retired,[])
})

test('restore cannot exceed the team cap or replace a member of the same name',()=>{
  const {edit,db}=setup();edit('remove','Blue')
  const one=db.team(),more=Array.from({length:11},(_,i)=>({id:`id${i}`,name:`X${i}`,duty:''}))
  db.saveTeam({...one,members:[...one.members,...more]});assert.throws(()=>edit('restore'),/count/)
  db.saveTeam({...one,members:[...one.members,{...more[0],name:'blue'}]});assert.throws(()=>edit('restore'),/unique/)
  assert.deepEqual(db.team().archived,['blue'])
})
