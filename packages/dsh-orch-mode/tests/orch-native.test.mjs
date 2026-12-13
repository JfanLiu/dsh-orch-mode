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
