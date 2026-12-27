import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTurnRunner } from '../src/turn-runner.mjs'
import { registerNormalAdapter } from '../src/normal-adapter.mjs'
import { sessionStore } from '../src/session-store.mjs'
import { setDiagStateDir } from '../src/log.mjs'
const scratch = () => mkdtempSync(join(tmpdir(), 'acp-030-'))
setDiagStateDir(scratch())
const text = text => ({ type: 'text', text })
const msg = (id, s, role = 'user') => ({ id, role, content: [text(s)] })
const tool = (id, s) => ({ ...msg('t' + id, s, 'tool'), toolCallId: id })
const call = id => ({ id:'a'+id, role:'assistant', content:[{type:'tool-call', id, name:'pwsh', arguments:'{}'}] })
const request = (runner, messages, opts = {}) => Array.fromAsync(runner.stream({sessionId:'dsh-1', model:'a', messages, ...opts}))
function fixture(t, options = {}) {
  const seen = [], stateRoot = scratch()
  let created = 0
  const bridge = { resetSession: async () => {}, async prompt(o) {
    const id = o.acpSessionId ?? `remote-${++created}`
    const input = o.prepareContent(id).map(b => b.text).join('\n')
    seen.push({ id, input, model:o.model })
    if (bridge.behavior) return bridge.behavior(o, id)
    o.onEvent({ sessionUpdate:'agent_message_chunk', content:text('confirmed') })
    return {stopReason:'end_turn', text:'confirmed', sessionId:id}
  } }
  function start(namespace = 'test') {
    const r = createTurnRunner({bridge,stateRoot,namespace,normalModeTools:false,...options})
    t.after(()=>r.dispose())
    return r
  }
  return { start, seen, bridge, stateRoot }
}

test('30 turns, 5 identities, 3 runtime restarts and reattach on every turn preserve five distinct ids',async t=>{
  const {start,seen,stateRoot}=fixture(t)
  const h=Array.from({length:5},()=>[])
  for(let wave=0;wave<3;wave++) {
    const r=start()
    for(let j=0;j<10;j++) await Promise.all(h.map(async (messages,i)=>{
      const n=wave*10+j, sessionId='s'+i
      messages.push(msg('u'+n,`user-marker-${i}-${n}`))
      await request(r,messages,{sessionId,model:n%2?'gemini-a':'gemini-b'})
      messages.push(msg('a'+n,'confirmed','assistant'))
      await r.disposeSession(sessionId)
    }))
    await r.dispose()
  }
  assert.equal(seen.length,150)
  assert.equal(new Set(seen.map(s=>s.id)).size,5)
  for(let i=0;i<5;i++) {
    const turns=seen.filter(s=>s.input.includes(`user-marker-${i}-`))
    assert.equal(turns.length,30)
    assert.equal(new Set(turns.map(s=>s.id)).size,1)
    for(const s of turns)assert.equal(s.input.match(/user-marker/g).length,1)
  }
  assert.equal(readFileSync(join(stateRoot,'sessions-v1.sqlite')).includes('user-marker'),false)
})

test('cold handoff ending in tool data includes the result, not a new live copy of the original instruction',async t=>{
  const {start,seen}=fixture(t)
  await request(start(),[msg('u','write once'),call('1'),tool('1','A'.repeat(5000)+'RECEIPT-998')])
  assert.match(seen[0].input,/RECEIPT-998/)
  assert.equal(seen[0].input.match(/write once/g).length,1)
  assert.match(seen[0].input,/conversation-history/)
})

test('switch back forwards native answer and receipts once, never private reasoning or old directives',async t=>{
  const {start,seen}=fixture(t),r=start()
  const messages=[msg('u','INITIAL')]
  await request(r,messages)
  messages.push(msg('a','confirmed','assistant'),msg('u2','GREEN'),call('1'),tool('1','R-THREE'),
    {role:'assistant',id:'na',content:[{type:'reasoning',text:'HIDDEN'},text('DECIDED')]},msg('u3','NEW TASK'))
  await request(r,messages)
  assert.equal(seen[0].id,seen[1].id)
  for(const k of ['GREEN','R-THREE','DECIDED','NEW TASK'])assert.equal(seen[1].input.split(k).length,2)
  assert.doesNotMatch(seen[1].input,/HIDDEN|INITIAL|confirmed/)
  messages[0]=msg('u','REPLACED')
  await request(r,messages)
  assert.notEqual(seen[1].id,seen[2].id)
  assert.match(seen[2].input,/REPLACED/)
})

test('correct config scope; same id in a different home never acquires an existing binding',async t=>{
  const {start,seen}=fixture(t),m=[msg('u','state')]
  for (const ns of ['A','B','A']) {const r=start(ns);await request(r,m);await r.dispose()}
  assert.notEqual(seen[0].id,seen[1].id)
  assert.equal(seen[0].id,seen[2].id)
})

test('quota in chunks, cancelled and reasoning-only are not successful completions',async t=>{
  const {bridge,start,seen}=fixture(t),r=start(),messages=[]
  for(const code of ['ACP_QUOTA_EXHAUSTED','ACP_CANCELLED','ACP_EMPTY_RESPONSE']) {
    bridge.behavior=async(o,id)=>{
      if(code==='ACP_QUOTA_EXHAUSTED') for(const chunk of ['⚠',' Individual quota reached. Please upgrade your subscription to increase your limits.'])o.onEvent({sessionUpdate:'agent_message_chunk',content:text(chunk)})
      if(code==='ACP_EMPTY_RESPONSE')o.onEvent({sessionUpdate:'agent_thought_chunk',content:text('not a reply')})
      return {sessionId:id,stopReason:code==='ACP_CANCELLED'?'cancelled':'end_turn'}
    }
    messages.push(msg(code,code))
    await assert.rejects(request(r,messages),{code})
  }
  assert.equal(seen.length,5)
  assert.equal(new Set(seen.slice(0,4).map(s=>s.id)).size,1)
  assert.notEqual(seen[4].id,seen[3].id)
})

test('reasoning-only response recovers in a fresh session with original context and merged usage',async t=>{
  const {bridge,start,seen}=fixture(t),r=start(),history=[msg('u','prior context')]
  await request(r,history)
  bridge.behavior=(o,id)=>{
    if(seen.length<4)o.onEvent({sessionUpdate:'agent_thought_chunk',content:text('PRIVATE-THOUGHT')})
    return {sessionId:id,stopReason:'end_turn',text:seen.length===4?'recovered':'',usage:{inputTokens:11,outputTokens:2}}
  }
  const chunks=await request(r,[...history,msg('a','confirmed','assistant'),msg('u2','latest marker')])
  assert.equal(seen.length,4)
  assert.equal(seen[1].id,seen[2].id);assert.notEqual(seen[2].id,seen[3].id)
  assert.match(seen[3].input,/prior context/);assert.match(seen[3].input,/latest marker/)
  assert.doesNotMatch(seen[3].input,/PRIVATE-THOUGHT/)
  assert.deepEqual(chunks.filter(c=>c.type==='block-start').map(c=>c.index),[0,1,2])
  assert.deepEqual(chunks.filter(c=>c.type==='text-delta').map(c=>c.text),['recovered'])
  assert.deepEqual(chunks.find(c=>c.type==='usage').usage,{inputTokens:33,outputTokens:6})
})

test('persistent empty response reports the recovery attempts in Chinese',async t=>{
  const {bridge,start,seen}=fixture(t,{getLocale:()=> 'zh-CN'})
  bridge.behavior=(_,id)=>({sessionId:id,stopReason:'end_turn',text:''})
  await assert.rejects(request(start(),[msg('u','请总结今天的工作内容')]),error=>{
    assert.equal(error.code,'ACP_EMPTY_RESPONSE');assert.match(error.message,/续答并重建上下文/)
    assert.deepEqual(error.failure,{code:error.code,message:error.message})
    return true
  })
  assert.equal(seen.length,3)
})

test('in-flight crash does not discard identity or resend the uncertain operation',async t=>{
  const {start,bridge,seen}=fixture(t),r=start(),m=[msg('u','SEND ONCE')]
  bridge.behavior=()=>{throw Object.assign(new Error('lost'),{code:'ACP_CLOSED'})}
  await assert.rejects(request(r,m),{code:'ACP_CLOSED'})
  bridge.behavior=null
  await request(r,[...m,msg('u2','check last result')])
  assert.equal(seen[0].id,seen[1].id)
  assert.doesNotMatch(seen[1].input,/SEND ONCE/)
})

test('cannot overlap two streams for the same DSH id',async t=>{
  const {start,bridge}=fixture(t),r=start(),m=[msg('u','one')]
  const started=Promise.withResolvers(),finish=Promise.withResolvers()
  bridge.behavior=async()=>{started.resolve();return finish.promise}
  const one=request(r,m);await started.promise
  await assert.rejects(request(r,m),{code:'ACP_BUSY'})
  finish.resolve({text:'first',stopReason:'end_turn'})
  await one
})

test('catalog across mounts avoids extra probes, reports unknown models and backs off on failure',async()=>{
  const root=scratch();let n=0,adapter
  function mount(ns) {
    return registerNormalAdapter({ctx:{get:()=>({registerAdapter(ids,a){adapter=a}})},catalogStore:sessionStore(root,ns),
      bridge:{async probeCatalog(){n++;if(ns==='offline')throw Error('offline');return {models:[{id:'gemini'}],capabilities:{image:false},raw:'not-stored'}}}})
  }
  for(let i=0;i<3;i++) {
    const dispose=mount('a');assert.equal((await adapter.listModels()).length,1)
    await assert.rejects(adapter.resolveModel('antigravity-acp','absent'),{code:'ACP_MODEL_UNAVAILABLE'})
    assert.equal((await adapter.resolveModel('antigravity-acp','gemini')).context.contextWindow,131072)
    await dispose()
  }
  assert.equal(n,1)
  const dispose=mount('offline')
  for(let i=0;i<20;i++)assert.deepEqual(await adapter.listModels(),[])
  assert.equal(n,2);await dispose()
  assert.equal(readFileSync(join(root,'sessions-v1.sqlite')).includes('not-stored'),false)
})

test('editing an acknowledged answer forks on the next request, even across reload',async t=>{
  const {start,seen}=fixture(t),r=start(),m=[msg('u','initial')]
  await request(r,m);await r.dispose()
  await request(start(),[...m,msg('a','edited answer','assistant'),msg('u2','continue')])
  assert.notEqual(seen[0].id,seen[1].id)
  assert.match(seen[1].input,/edited answer/)
})

for(const scenario of ['quota','empty','empty-again','disconnect']) test(`ordinary tool boundary: ${scenario}`,{timeout:5000},async t=>{
  const {start,bridge,seen}=fixture(t,{normalModeTools:true,batchWindowMs:0})
  const r=start(),m=[msg('u','run once')],opts={tools:[{name:'pwsh',description:'test',parameters:{type:'object',properties:{}}}]}
  const dropped=Promise.withResolvers()
  bridge.behavior=async(o,id)=>{
    const send=s=>o.onEvent({sessionUpdate:'agent_message_chunk',content:text(s)})
    if(seen.length===2){
      if(scenario.startsWith('empty')){
        assert.equal(o.summaryOnly,true)
        const server=o.mcpServers[0]
        const response=await fetch(server.url,{method:'POST',headers:{'Content-Type':'application/json',...Object.fromEntries(server.headers.map(h=>[h.name,h.value]))},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',id:2,params:{name:'pwsh',arguments:{}}})})
        assert.match(await response.text(),/Summary only/)
        if(scenario==='empty-again')return {sessionId:id,text:'',stopReason:'end_turn'}
      }
      send('saved');return {sessionId:id,text:'saved',stopReason:'end_turn'}
    }
    send('checking...')
    const server=o.mcpServers[0]
    const req=fetch(server.url,{method:'POST',headers:{'Content-Type':'application/json',...Object.fromEntries(server.headers.map(h=>[h.name,h.value]))},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',id:1,params:{name:'pwsh',arguments:{}}})})
    if(scenario==='disconnect') {
      await dropped.promise
      req.catch(()=>{})
      throw new Error('CLI disconnected before receipt')
    }
    assert.match(await (await req).text(),/REAL-RECEIPT/)
    const suffix=scenario==='quota'?'\u26a0 Individual quota reached. Please upgrade your subscription to increase your limits.':''
    if(suffix)send(suffix)
    return {sessionId:id,text:'checking...'+suffix,stopReason:'end_turn'}
  }
  const first=await request(r,m,opts)
  const block=first.find(c=>c.block?.type==='tool-call').block
  dropped.resolve();await new Promise(resolve=>setImmediate(resolve))
  const second=request(r,[...m,{id:'a',role:'assistant',content:[text('checking...'),block]},tool(block.id,'REAL-RECEIPT')],opts)
  if(scenario==='disconnect') {
    assert.equal((await second).at(-1).reason.kind,'stop')
    assert.equal(seen.length,2);assert.equal(seen[1].id,seen[0].id)
    assert.match(seen[1].input,/REAL-RECEIPT/)
  }else if(scenario.startsWith('empty')){
    if(scenario==='empty-again')await assert.rejects(second,{code:'ACP_EMPTY_RESPONSE',message:/summary/i})
    else assert.deepEqual((await second).filter(c=>c.type==='text-delta').map(c=>c.text),['saved'])
    assert.equal(seen.length,2);assert.equal(seen[1].id,seen[0].id)
    assert.match(seen[1].input,/summary/);assert.doesNotMatch(seen[1].input,/run once/)
  }else{
    await assert.rejects(second,{code:'ACP_QUOTA_EXHAUSTED'})
    assert.equal(seen.length,1)
  }
})

test('reopened MCP listener gets a new exact identity; only the current server is admitted',async t=>{
  const {start,bridge,seen}=fixture(t,{normalModeTools:true}),r=start(),names=[]
  const opts={tools:[{name:'fetch_marker',parameters:{type:'object',properties:{}}}]}
  bridge.behavior=(o,id)=>{
    const name=o.mcpServers[0].name
    assert.deepEqual([...o.allowedServers],[name]);names.push(name)
    assert.ok(seen.at(-1).input.includes(name))
    return {sessionId:id,text:'ok',stopReason:'end_turn'}
  }
  const m=[msg('u','one')];await request(r,m,opts);await r.disposeSession('dsh-1')
  await request(r,[...m,msg('a','ok','assistant'),msg('v','two')],opts)
  assert.notEqual(names[0],names[1]);assert.equal(seen[0].id,seen[1].id)
  assert.ok(!seen[1].input.includes(names[0]))
})

const schema = name => ({name,parameters:{type:'object',properties:{file_path:{type:'string'}},required:['file_path']}})
async function exposed(server) {
  const response=await fetch(server.url,{method:'POST',redirect:'error',headers:{'content-type':'application/json',...Object.fromEntries(server.headers.map(h=>[h.name,h.value]))},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})})
  return (await response.json()).result.tools.map(t=>t.name)
}

test('park disables tools immediately; next turn reuses endpoint and sends only the delta',async t=>{
  const {start,seen,bridge}=fixture(t,{normalModeTools:true}),r=start(),servers=[]
  bridge.behavior=async(o,id)=>{
    const server=o.mcpServers[0];servers.push(server)
    assert.deepEqual(await exposed(server),['read','test'])
    return {sessionId:id,text:'ok',stopReason:'end_turn'}
  }
  const messages=[msg('u','first')],tools=[schema('test'),schema('read')],system='STABLE '.repeat(800)
  await request(r,messages,{tools,system});await r.parkSession('dsh-1')
  assert.deepEqual(await exposed(servers[0]),[])
  assert.match(seen[0].input,/read\(file_path\)/)
  messages.push(msg('a','ok','assistant'),msg('u2','next'))
  await request(r,messages,{tools:tools.reverse(),system})
  assert.equal(seen[1].input,'next');assert.equal(seen[0].id,seen[1].id)
  assert.equal(servers[1].name,servers[0].name)
  await r.disposeSession('dsh-1')
  messages.push(msg('a2','ok','assistant'),msg('u3','another'))
  await request(r,messages,{tools,system})
  assert.equal(seen[2].id,seen[0].id);assert.notEqual(servers[2].name,servers[0].name)
  assert.ok(seen[2].input.includes(servers[2].name));assert.doesNotMatch(seen[2].input,/STABLE/)
  await r.disposeSession('dsh-1')
  messages.push(msg('a3','ok','assistant'),msg('u4','updated'))
  await request(r,messages,{tools,system:system+'\n\nREAD ONLY'})
  assert.match(seen[3].input,/STABLE/);assert.match(seen[3].input,/READ ONLY/)
  assert.ok(seen[3].input.includes(servers[3].name))
})

test('park never bypasses a change to tool permissions',async t=>{
  const {start,seen}=fixture(t,{normalModeTools:true}),r=start(),messages=[msg('u','first')]
  await request(r,messages,{tools:[schema('old_tool')]});await r.parkSession('dsh-1')
  messages.push(msg('a','confirmed','assistant'),msg('u2','next'))
  await request(r,messages,{tools:[schema('read')]})
  assert.notEqual(seen[1].id,seen[0].id);assert.doesNotMatch(seen[1].input,/old_tool/)
})

test('idle cap, timer expiry and immediate opt-out release exactly once',async t=>{
  for(const [ttl,count] of [[0,1],[180000,5],[20,1]]){
    const {start,bridge}=fixture(t,{warmSessionMs:ttl}),r=start(),closed=[]
    bridge.resetSession=async key=>{closed.push(key)}
    for(let i=0;i<count;i++){
      const sessionId='idle'+i
      await request(r,[msg('u','first')],{sessionId});await r.parkSession(sessionId)
    }
    if(ttl===20){
      await assert.rejects(request(r,[msg('u','first')],{sessionId:'idle0',signal:AbortSignal.abort()}))
      await new Promise(resolve=>setTimeout(resolve,60))
    }
    assert.deepEqual(closed,['normal:idle0']);await r.dispose();assert.equal(closed.length,count)
  }
})

test('synthetic DSH time-context <system-reminder> injected mid-turn never interrupts active MCP tool call',async t=>{
  const {start,bridge,seen}=fixture(t,{normalModeTools:true}),r=start()
  let resets=0
  bridge.resetSession=async()=>{resets+=1}
  const opts={tools:[{name:'read_image',description:'img',parameters:{type:'object',properties:{}}}]}
  bridge.behavior=async(o,id)=>{
    const server=o.mcpServers[0]
    const res=await fetch(server.url,{method:'POST',headers:{'Content-Type':'application/json',...Object.fromEntries(server.headers.map(h=>[h.name,h.value]))},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',id:1,params:{name:'read_image',arguments:{}}})})
    const body=await res.text()
    assert.match(body,/IMAGE-OK/)
    o.onEvent({sessionUpdate:'agent_message_chunk',content:text('done-without-reset')})
    return {sessionId:id,text:'done-without-reset',stopReason:'end_turn'}
  }
  const m=[msg('u','inspect image')]
  const first=await request(r,m,opts)
  const block=first.find(c=>c.block?.type==='tool-call').block
  const timeReminder={
    id:'tc-1',
    role:'user',
    source:{kind:'time-context',form:'snapshot',sections:[{name:'time-context',text:'Time sampled while preparing turn 1, step 2: 2026-12-17T16:17:19+08:00'}]},
    content:[text('<system-reminder>\nTime sampled while preparing turn 1, step 2: 2026-12-17T16:17:19+08:00\n</system-reminder>')],
  }
  const second=await request(r,[...m,{id:'a1',role:'assistant',content:[block]},tool(block.id,'IMAGE-OK'),timeReminder],opts)
  assert.equal(resets,0)
  assert.equal(seen.length,1)
  assert.deepEqual(second.filter(c=>c.type==='text-delta').map(c=>c.text),['done-without-reset'])
})
