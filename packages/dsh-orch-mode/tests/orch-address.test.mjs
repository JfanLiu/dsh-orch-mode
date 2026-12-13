import test from 'node:test'
import assert from 'node:assert/strict'
import { identify,executorAddress } from '../src/orch-address.js'
function fixture(){
  const events=[]
  const session={header:{id:'c',parentSession:'p',origin:'subagent'},get seq(){return events.length},
    append(type,data){events.push({type,data})},readEvents:async(a,b)=>events.slice(a,b)}
  return {events,session,ctx:{get:()=>({get:()=>session})}}
}
test('upgrade legacy child once, no roster or model changes on repeat and concurrent navigation',async()=>{
  const {events,ctx}=fixture()
  for(let i=0;i<257;i++)events.push({type:'user/message'})
  const open=()=>executorAddress(ctx,'p','c','Review')
  await Promise.all([open(),open()]);assert.deepEqual(await open(),{parentSessionId:'p',childSessionId:'c',mode:'one-shot'})
  assert.equal(events.length,258);assert.equal(events.at(-1).data.label,'Review')
})
test('reject sibling parents, mismatched records and foreign descriptors',async()=>{
  const {events,session}=fixture()
  await assert.rejects(identify(session,'another','c'))
  await assert.rejects(identify(session,'p','another'))
  session.append('subagent/descriptor',{version:3,provider:'spawn',mode:'continuable'})
  await assert.rejects(identify(session,'p','c'));assert.equal(events.length,1)
})
