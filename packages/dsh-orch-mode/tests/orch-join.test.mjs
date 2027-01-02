import test from 'node:test'
import assert from 'node:assert/strict'
import { mailbox } from '../src/orch-mail.js'
import { joinScope, backgroundAllowed } from '../src/orch-join.js'

function fixture(options={}) {
  const members=['A','B','C'].map(name=>({name,id:name})),session={},busy=new Map(),pending=new Map(),messages=[]
  const dbs=members.map(()=>{let value;return {team:()=>({members}),receiptMeta:()=>value,receipt:()=>value,saveReceipt:v=>{value=v}}})
  const team={rows:()=>members,dbFor:(_,m)=>dbs[members.indexOf(m)],key:(_,m)=>m.id}
  const mail=mailbox(team,pending),join=joinScope({mail,team,storeFor:()=>dbs[0],busy,pending,...options})
  const agent={session,steer:m=>messages.push(m)},control=new AbortController()
  function start(i,background=false) {
    const d=Promise.withResolvers(),key=members[i].id,ctrl=new AbortController()
    ctrl.signal.addEventListener('abort',()=>d.resolve({status:'aborted'}))
    busy.set(key,ctrl)
    mail.begin(dbs[i],key,members[i],key,()=>d.promise,()=>busy.delete(key),background,()=>join.completed(agent))
    return d
  }
  const wait=(mode,name,ms)=>join.wait(session,mode,control.signal,'call',name,ms)
  const stop=()=>join.stopping({agent,signal:control.signal})
  return {join,agent,session,messages,control,start,wait,stop,pending,dbs,busy,ack:()=>mail.acknowledge(session,{toolCallId:'call'})}
}

test('all on a soft timeout returns only completed results, then accepts more work',async()=>{
  const f=fixture(),a=f.start(0),b=f.start(1)
  const waiting=f.wait('all',undefined,12)
  a.resolve({status:'completed',text:'one',checkpoint:'cp:1',changedFiles:['a']})
  const partial=await waiting
  assert.ok(partial.timedOut);assert.deepEqual(partial.running,['B'])
  assert.deepEqual(partial.results.map(r=>r.task),['A']);assert.equal(partial.results[0].checkpoint,'cp:1')
  assert.ok(!f.dbs[0].receipt().read);f.ack();assert.ok(f.dbs[0].receipt().read)
  assert.equal(f.busy.get('B').signal.aborted,false)
  const c=f.start(2);c.resolve({status:'completed',text:'three'})
  const next=await f.wait('any');assert.equal(next.timedOut,false);assert.deepEqual(next.results.map(r=>r.task),['C']);f.ack()
  b.resolve({status:'completed',text:'two'});await f.pending.get('B');await f.stop();assert.match(f.messages[0].content[0].text,/two/)
})

test('target and any can wake without cancellation, invalid timeout has no effects',async()=>{
  const f=fixture(),a=f.start(0)
  for(const ms of [null,0,-2,1.1,900001,'5']) assert.throws(()=>f.wait('any',undefined,ms),/timeout_ms/)
  for(const mode of ['poll','cancel']) assert.throws(()=>f.wait(mode,'A',10),/timeout_ms/)
  for(const [mode,name] of [['target','A'],['any',undefined]]) {
    assert.deepEqual(await f.wait(mode,name,5),{running:['A'],results:[],timedOut:true})
    f.ack();assert.equal(f.dbs[0].receipt().status,'running');assert.equal(f.busy.get('A').signal.aborted,false)
  }
  a.resolve({status:'completed'});assert.equal((await f.wait('all')).timedOut,false);f.ack()
  assert.deepEqual(await f.wait('any'),{running:[],results:[],timedOut:false})
})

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

const tick=()=>new Promise(resolve=>setImmediate(resolve))

test('idle does not wait for all; cancelling one does not touch the others',async()=>{
  const f=fixture(),a=f.start(0);f.start(1);const c=f.start(2,true)
  assert.throws(()=>f.wait('cancel'));assert.throws(()=>f.wait('target','unknown'))
  assert.equal((await f.wait('cancel','B')).results[0].status,'aborted');f.ack()
  await f.stop();assert.equal(f.messages.length,0);f.agent.status='idle'
  a.resolve({status:'completed',text:'handoff A'});await f.pending.get('A');await tick()
  assert.equal(f.messages.length,1);assert.match(f.messages[0].content[0].text,/handoff A/)
  assert.deepEqual([...f.pending.keys()],['C']);c.resolve({status:'completed'});await f.pending.get('C')
})

test('steer and cancel are scoped to one live dispatch; stale IDs never touch replacements or private chat',async()=>{
  const steering=new WeakMap(), f=fixture({steering}),seen=[]
  f.start(0);const b=f.start(1,true)
  const send=(mode,executor,task,instruction)=>f.join.wait(f.session,mode,f.control.signal,'call',executor,undefined,f.agent,{task,instruction})
  const ctrl=f.busy.get('A')
  steering.set(ctrl,text=>{seen.push(text);return 'update-id'})
  assert.throws(()=>send('cancel','A','B'),/mismatched/)
  assert.throws(()=>send('cancel',undefined,'unknown'),/stale/)
  assert.throws(()=>send('steer','A',undefined,'   '),/instruction/)
  assert.throws(()=>send('steer','B',undefined,'wrong'),/Not queued/)
  assert.equal(send('steer',undefined,'A','correct').status,'queued')
  assert.deepEqual(seen,['correct']);assert.equal(ctrl.signal.aborted,false)
  const cancelling=send('cancel',undefined,'A')
  assert.throws(()=>send('steer','A',undefined,'late'),/Not queued/)
  assert.equal((await cancelling).status,'aborted');f.ack()
  const privateChat=new AbortController();f.busy.set('A',privateChat)
  assert.equal((await send('cancel','A')).status,'idle');assert.equal(privateChat.signal.aborted,false)
  assert.equal(f.busy.get('B').signal.aborted,false)
  b.resolve({status:'completed'});await f.pending.get('B')
  const done=await send('cancel','B');assert.equal(done.status,'completed');assert.equal(done.cancelRequested,false)
})

test('slow cancellation reports stopping without freeing the slot or swallowing the final receipt',async()=>{
  const f=fixture(),job=f.start(0),slow=new AbortController()
  f.busy.set('A',slow)
  const reply=await f.wait('cancel','A')
  assert.equal(slow.signal.aborted,true);assert.equal(reply.status,'stopping')
  assert.equal(reply.cancelRequested,true);assert.deepEqual(reply.running,['A'])
  assert.equal(f.pending.has('A'),true);assert.deepEqual(reply.results,[])
  job.resolve({status:'aborted'});await f.pending.get('A')
  assert.equal((await f.wait('target','A')).results[0].status,'aborted')
})

const userMessage=id=>({id,source:{kind:'user'},content:[{type:'text',text:id}]})

test('ordinary human followups move once in order; notices, deleted input and detached agents do not move',async()=>{
  let live=true
  const f=fixture({live:()=>live}),{agent,join}=f
  const first=userMessage('first'), second=userMessage('second'), dropped=userMessage('dropped')
  const notice={...userMessage('notice'),source:{kind:'orch-execution'}}
  const nextTurn=[notice,first,second,dropped],nextStep=[]
  agent.status='running';agent.inbox={nextTurn,nextStep,remove(id){const i=nextTurn.findIndex(m=>m.id===id);if(i<0)return false;nextTurn.splice(i,1);return true}}
  agent.steer=m=>{nextStep.push(m);join.inserted(agent,m)}
  for(const message of nextTurn) join.inserted(agent,message)
  agent.inbox.remove(dropped.id);await tick()
  assert.deepEqual(nextStep,[first,second]);assert.deepEqual(nextTurn,[notice])
  nextTurn.push(dropped);join.inserted(agent,dropped);live=false;await tick()
  assert.deepEqual(nextTurn,[notice,dropped]);assert.equal(nextStep.length,2)
})

test('human input releases all, preserves ready results, and never cancels unfinished work',async()=>{
  const f=fixture(),a=f.start(0),b=f.start(1)
  f.agent.status='running';f.agent.inbox={nextStep:[],nextTurn:[]}
  const waiting=f.wait('all',undefined,10000)
  a.resolve({status:'completed',text:'already done'});await f.pending.get('A')
  const msg=userMessage('change');f.agent.inbox.nextStep.push(msg)
  f.join.inserted(f.agent,msg)
  const partial=await waiting
  assert.equal(partial.interrupted,true);assert.equal(partial.timedOut,false)
  assert.deepEqual(partial.running,['B']);assert.equal(partial.results[0].text,'already done');f.ack()
  assert.ok(!f.busy.get('B').signal.aborted)
  for(const mode of ['any','target']) {
    const interrupted=await f.join.wait(f.session,mode,f.control.signal,'early',mode==='target'?'B':undefined,10000,f.agent)
    assert.equal(interrupted.interrupted,true);assert.deepEqual(interrupted.results,[])
  }
  f.agent.inbox.nextStep=[]
  const remaining=f.wait('any');f.join.inserted(f.agent,{...msg,source:{kind:'goal'}})
  b.resolve({status:'completed',text:'later'})
  const final=await remaining;assert.equal(final.interrupted,undefined);assert.deepEqual(final.results.map(r=>r.text),['later'])
})

test('armed goal yields on first handoff or user input, not on every idle round',async()=>{
  const f=fixture({armed:()=>true}),a=f.start(0),b=f.start(1)
  let ended=false
  const parked=f.stop().then(()=>{ended=true})
  await tick();assert.equal(ended,false)
  f.join.nudge(f.agent);await parked;assert.equal(f.messages.length,0)
  const parkedAgain=f.stop();a.resolve({status:'completed',text:'ready A'});await parkedAgain
  assert.equal(f.messages.length,1);assert.match(f.messages[0].content[0].text,/ready A/)
  assert.ok(f.pending.has('B'));b.resolve({status:'completed'});await tick()
})

test('active planner gets one merged batch; explicit wait consumes only its result',async()=>{
  const f=fixture(),a=f.start(0),b=f.start(1),c=f.start(2)
  f.agent.status='running'
  const wait=f.wait('target','A')
  a.resolve({status:'completed',text:'explicit'});b.resolve({status:'completed',text:'other B'});c.reject(Error('other C'))
  await wait;f.ack();await tick();assert.equal(f.messages.length,0)
  const step={kind:'enter',messages:[{id:'user'}]}
  const next=f.join.beforeStep(f.agent,step)
  assert.equal(next.messages.length,2)
  const message=next.messages[1],text=message.content[0].text
  assert.match(text,/other B/);assert.match(text,/other C/);assert.doesNotMatch(text,/explicit/)
  assert.equal(f.dbs[1].receipt().read,undefined)
  f.join.observe(f.session,{type:'user/message',data:message});await f.stop()
  assert.equal(f.messages.length,0);assert.equal(f.dbs[2].receipt().read,true)
})

test('idle bursts wake once and stale handles or aborted turns never wake',async()=>{
  let live=true
  const f=fixture({live:()=>live});f.agent.status='idle'
  f.start(0).resolve({status:'completed',text:'one'});f.start(1).resolve({status:'completed',text:'two'})
  await tick();await tick();assert.equal(f.messages.length,1)
  assert.match(f.messages[0].content[0].text,/one.*two/)
  f.join.observe(f.session,{type:'user/message',data:f.messages[0]})
  const c=f.start(2);c.resolve({status:'completed'});await f.pending.get('C');live=false
  await tick();assert.equal(f.messages.length,1);assert.ok(!f.dbs[2].receipt().read)
  const g=fixture();g.agent.status='idle';g.start(0)
  g.join.observe(g.session,{type:'turn/end',data:{reason:{kind:'aborted'}}});await tick();await tick()
  assert.equal(g.messages.length,0)
})

test('STOP interrupts the armed goal and foreground only, leaving direct chats alone',async()=>{
  const f=fixture({armed:()=>true});f.start(0);f.start(1,true);f.busy.set('C',new AbortController())
  const blocked=f.stop();f.control.abort();await assert.rejects(blocked,{name:'AbortError'})
  f.join.observe(f.session,{type:'turn/end',data:{reason:{kind:'aborted'}}})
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

test('join handoffs include budget reason, iterations, toolCalls and resolved caps', async () => {
  for (const sample of [
    { status: 'limited', iterations: 100, toolCalls: 121,
      budget: { maxIterations: 100, maxToolCalls: 120, hit: true, reason: 'max_tool_calls' }, reason: 'max_tool_calls' },
    { status: 'completed', iterations: 7, toolCalls: 9,
      budget: { maxIterations: 100, maxToolCalls: 120, hit: false }, reason: null },
  ]) {
    const f = fixture(), job = f.start(0)
    f.agent.status = 'idle'
    job.resolve({ status: sample.status, text: 'handoff', iterations: sample.iterations,
      toolCalls: sample.toolCalls, budget: sample.budget })
    await f.pending.get('A'); await tick()
    assert.equal(f.dbs[0].receipt().iterations, sample.iterations)
    assert.equal(f.messages.length, 1)
    const text = f.messages[0].content[0].text
    const payload = JSON.parse(text.slice(text.indexOf('{')))
    assert.deepEqual(payload.results[0].budget, {
      reason: sample.reason,
      iterations: sample.iterations,
      toolCalls: sample.toolCalls,
      maxIterations: sample.budget.maxIterations,
      maxToolCalls: sample.budget.maxToolCalls,
    })
  }
})
