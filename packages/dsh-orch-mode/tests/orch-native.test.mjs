import test from 'node:test'
import assert from 'node:assert/strict'
import { shellFor, runNativeExecutor } from '../src/orch-native.js'

function fixture() {
  const control = new AbortController(), definition = { name: 'bash' }
  const calls = []
  const registry = {
    get: name => name === 'bash' ? definition : undefined,
    async execute(input) {
      calls.push(input)
      return { results: [{ callId: input.calls[0].id, result: {
        content: [{type:'text',text:'nonzero exit'}], value: {kind:'foreground',exitCode:7},
      } }] }
    },
  }
  const agent = { id:'P', session:{header:{}}, ctx:{tools:registry,get:() => null} }
  const request = {agent, toolContext:{toolStep:{declares:d => d === definition}}, signal:control.signal, access:'workspace'}
  return {request, registry, calls, control}
}

test('shell requires a live declared tool; no direct spawn, stale fallback or readonly delegation', async () => {
  const {request, registry, calls} = fixture()
  assert.equal(shellFor({...request, access:'read-only'}), null)
  assert.equal(shellFor({...request, toolContext:{}}), null)
  const shell = shellFor(request)
  registry.get = () => ({name:'bash'})
  await assert.rejects(shell.execute({command:'echo test'}, {signal:request.signal}), /admission changed/)
  assert.equal(calls.length, 0)
})

test('nonzero shell exits are errors; same agent and tool step apply to execution', async () => {
  const {request, calls} = fixture()
  await assert.rejects(shellFor(request).execute({command:'exit 7'}, {signal:request.signal}), /nonzero exit/)
  assert.equal(calls[0].agent, request.agent)
  assert.equal(calls[0].toolStep, request.toolContext.toolStep)
  assert.deepEqual(JSON.parse(calls[0].calls[0].arguments), {command:'exit 7', description:'Executor shell'})
})

test('direct chat crosses both delegation limits; planner tasks still stop at each cap', async () => {
  for (const [direct, limits, expected] of [[true, {}, null], [false, {}, 'max_iterations'], [false, {maxToolCalls:2}, 'max_tool_calls']]) {
    const {request} = fixture()
    const host = {executorSessions:new Set(), context:{scope:()=>({})}}
    const session = {id:'C',header:{parentSession:'P'}}
    let onEvent, guard, cancelled = 0, seq = 0
    const emit = (type,data)=>onEvent(session,{type,data,seq:++seq})
    const scope = {tools:{register(){},restrict(){},guard(fn){guard=fn}},systemPrompt:{section(){}},on(_,fn){onEvent=fn}}
    const child = {session,model:{select(){}},followup(){},cancel(){cancelled++},async whenIdle(){
      for (let i=1;i<=81;i++) {
        emit('assistant/message',{message:{content:[]}})
        emit('tool/call',{name:'mem',callId:String(i)})
        if (guard({agent:child,name:'mem'})) break
        emit('tool/result',{message:{toolCallId:String(i)}})
      }
      await Promise.resolve()
      if (!cancelled) emit('assistant/message',{message:{content:[{type:'text',text:'done'}]}})
      emit('turn/end',{reason:{kind:cancelled?'aborted':'completed'}})
    }}
    const agents = {async resume(opts){await opts.setup(scope,child);return {agent:child,dispose(){}}}}
    const result = await runNativeExecutor({...request,ctx:{agents,dshOrchMode:host},direct,limits,
      context:()=>({}),instruction:'test',store:{getChild:()=>session.id,record(){}}})
    assert.equal(result.status,expected?'limited':'completed')
    assert.equal(result.limitReason,expected??undefined)
    assert.equal(cancelled,expected?1:0)
    assert.equal(result.toolCalls,direct?81:limits.maxToolCalls?3:60)
  }
})

test('a mismatched persisted child is rejected before submitting a brief', async () => {
  const {request} = fixture()
  const host = {executorSessions:new Set()}
  const agents = {resume:opts => opts.setup({}, {session:{header:{parentSession:'someone-else'}}})}
  await assert.rejects(runNativeExecutor({...request,ctx:{dshOrchMode:host,agents},store:{getChild:()=>'C'}}), /parent mismatch/)
  assert.equal(host.executorSessions.size,0)
})

test('cancellation stops the native child and releases the handle and role marker', async () => {
  const {request, control} = fixture()
  const host = {executorSessions:new Set()}
  const states = []
  const agent = {model:{select() {}}, followup() { control.abort() }, whenIdle:async()=>{}, cancel(cause) {states.push(cause.kind)}}
  const agents = {create:async({sessionId,meta})=>{
    agent.session={header:{...meta,id:sessionId},seq:0,append(type,data){assert.equal(type,'subagent/descriptor');assert.equal(data.provider,'dsh-orch-mode')}}
    return {agent,dispose:async()=>states.push('disposed')}
  }}
  await assert.rejects(runNativeExecutor({...request, ctx:{dshOrchMode:host,agents},store:{getChild:()=>null,setChild:()=>{}},context:()=>({text:''})}), {name:'AbortError'})
  assert.deepEqual(states,['user','disposed'])
  assert.equal(host.executorSessions.size,0)
})
