import test from 'node:test'
import assert from 'node:assert/strict'
import { mailbox } from '../src/orch-mail.js'
import { joinScope, backgroundAllowed } from '../src/orch-join.js'

function fixture() {
  const members=['A','B','C'].map(name=>({name,id:name})),session={},busy=new Map(),pending=new Map(),messages=[]
  const dbs=members.map(()=>{let value;return {team:()=>({members}),receiptMeta:()=>value,receipt:()=>value,saveReceipt:v=>{value=v}}})
  const team={rows:()=>members,dbFor:(_,m)=>dbs[members.indexOf(m)],key:(_,m)=>m.id}
  const mail=mailbox(team,pending),join=joinScope({mail,team,storeFor:()=>dbs[0],busy,pending})
  const agent={session,steer:m=>messages.push(m)},control=new AbortController()
  function start(i,background=false) {
    const d=Promise.withResolvers(),key=members[i].id,ctrl=new AbortController()
    ctrl.signal.addEventListener('abort',()=>d.resolve({status:'aborted'}))
    busy.set(key,ctrl)
    mail.begin(dbs[i],key,members[i],key,()=>d.promise,()=>busy.delete(key),background)
    return d
  }
  const wait=(mode,name)=>join.wait(session,mode,control.signal,'call',name)
  const stop=()=>join.stopping({agent,signal:control.signal})
  return {join,agent,session,messages,control,start,wait,stop,pending,dbs,busy,ack:()=>mail.acknowledge(session,{toolCallId:'call'})}
}

test('poll never consumes; target leaves unrelated unread failures for automatic collection',async()=>{
  const f=fixture(),a=f.start(0),b=f.start(1)
  a.reject(new Error('failed A'));await f.pending.get('A')
  assert.deepEqual((await f.wait('poll')).ready,[{executor:'A',status:'error',task:'A'}])
  f.ack();assert.ok(!f.dbs[0].receipt().read)
  const waiting=f.wait('target','B');b.resolve({status:'completed',text:'ok'})
  assert.deepEqual((await waiting).results.map(r=>r.task),['B']);f.ack()
  await f.stop();assert.match(f.messages[0].content[0].text,/failed A/)
  assert.ok(!f.dbs[0].receipt().read)
  f.join.observe(f.session,{type:'user/message',data:{id:'unrelated'}})
  assert.ok(!f.dbs[0].receipt().read)
  f.join.observe(f.session,{type:'user/message',data:f.messages[0]});await f.stop()
  assert.equal(f.messages.length,1)
})

test('close waits for every foreground member; cancelling one does not touch the others',async()=>{
  const f=fixture(),a=f.start(0);f.start(1);const c=f.start(2,true)
  assert.throws(()=>f.wait('cancel'));assert.throws(()=>f.wait('target','unknown'))
  assert.equal((await f.wait('cancel','B')).results[0].status,'aborted');f.ack()
  const blocked=f.stop();await Promise.resolve();assert.equal(f.messages.length,0)
  a.resolve({status:'completed',text:'handoff A'});await blocked
  assert.equal(f.messages.length,1);assert.match(f.messages[0].content[0].text,/handoff A/)
  assert.deepEqual([...f.pending.keys()],['C']);c.resolve({status:'completed'});await f.pending.get('C')
})

test('STOP interrupts the barrier and foreground only, leaving direct chats alone',async()=>{
  const f=fixture();f.start(0);f.start(1,true);f.busy.set('C',new AbortController())
  const blocked=f.stop();f.control.abort();await assert.rejects(blocked,{name:'AbortError'})
  await f.pending.get('A');assert.equal(f.dbs[0].receipt().status,'aborted')
  assert.equal(f.busy.get('C').signal.aborted,false);assert.equal(f.messages.length,0)
  assert.equal(f.busy.get('B').signal.aborted,false);f.busy.get('B').abort();await f.pending.get('B')
})

test('aborted turn cancels foreground even outside the barrier',async()=>{
  const f=fixture();f.start(0);f.join.observe(f.session,{type:'turn/end',data:{reason:{kind:'aborted'}}})
  await f.pending.get('A');assert.equal(f.dbs[0].receipt().status,'aborted')
})

test('background requires an explicit current human instruction, not quoted content or a prior turn',()=>{
  const event=(text,kind='user')=>({type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})
  const check=(...events)=>backgroundAllowed({seq:events.length,eventAt:i=>events[i]})
  assert.ok(check(event('请在后台运行 Red 的验证')))
  assert.ok(check(event('Please run this check in the background.')))
  for(const text of ['不要在后台运行','如果在后台运行呢','解释“请在后台运行”','别在后台跑','运行几个任务']) assert.ok(!check(event(text)))
  assert.ok(!check(event('后台执行','orch-execution')))
  assert.ok(!check(event('后台执行'),{type:'turn/start'}))
  assert.ok(!check(event('后台执行'),event('不用了')))
})
