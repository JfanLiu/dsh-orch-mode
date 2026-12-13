import test from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import Engine from '@deepseek-ai/dsh-compaction-basic'
import { installAutoPolicy } from '../src/auto-compaction.mjs'

const acp='antigravity-acp', api='other-api'
const header=provider=>({config:{provider,model:'same-model'}})
const agentFor=provider=>({session:{requestHeader:()=>header(provider)}})

test('real DSH automatic hooks in an isolated Cordis preset, switch and disposal',async()=>{
  const ctx=new Context(), calls=[]
  const preset=ctx.isolate('compaction')
  ctx.provide('sessionProjections',{register:()=>Promise.resolve({stateOf:()=>header(acp).config})})
  ctx.provide('llm',{})
  ctx.provide('sessions',{})
  ctx.provide('tokenMeter',{measure(){throw Error('unexpected token pricing')}})
  installAutoPolicy(ctx,acp)
  const fiber=preset.plugin(Engine,{auto:true})
  await fiber.await()
  const engine=preset.get('compaction')
  assert.ok(engine)
  assert.ok(Object.hasOwn(engine,'compactPressure'))
  const agent=agentFor(acp), signal=new AbortController().signal
  for(const trigger of ['pressure','context-overflow']) assert.equal(await engine.compactIfNeeded(agent,trigger,signal),null)
  assert.equal(await engine.compactPressure(agentFor(api),header(acp),signal,true),null)
  for(const provider of [api,acp]) await preset.waterfall('agent/pre-step',{agent:agentFor(provider),signal,modelSelection:header(acp).config},()=>{calls.push(provider)})
  assert.deepEqual(calls,[api,acp])
  await assert.rejects(engine.compactPressure(agent,header(api),signal,true),/unexpected token pricing/)
  await assert.rejects(engine.compactIfNeeded(agentFor(api),'pressure',signal),/unexpected token pricing/)
  await fiber.dispose()
  assert.equal(Object.hasOwn(engine,'compactPressure'),false)
})

test('automatic summaries after ACP use the destination API without changing ordinary or manual routes',async()=>{
  const hooks={},ctx={on:(k,f)=>{hooks[k]=f}}
  class BasicCompactionEngine {
    answeredRoute={stateOf:s=>s.answer}
    compactPressure(agent){return this.answeredRoute.stateOf(agent.session)}
    compactIfNeeded(agent){return this.answeredRoute.stateOf(agent.session)}
    compactNow(){return 'manual'}
  }
  class Custom extends BasicCompactionEngine {}
  installAutoPolicy(ctx,acp)
  const e=new BasicCompactionEngine(),custom=new Custom(),a=agentFor(api)
  for(const engine of [e,e,custom]) hooks['internal/service']('compaction',engine)
  a.session.answer=header(acp).config
  assert.deepEqual(await e.compactPressure(a,header(api)),header(api).config)
  assert.deepEqual(await e.compactIfNeeded(a,'context-overflow'),header(api).config)
  assert.equal(e.answeredRoute.stateOf(a.session).provider,acp)
  assert.equal(e.compactNow(),'manual');assert.equal(custom.compactPressure(a).provider,acp)
  a.session.answer=header('earlier-api').config
  assert.equal((await e.compactPressure(a,header(api))).provider,'earlier-api')
  hooks.dispose();assert.equal(e.compactPressure,BasicCompactionEngine.prototype.compactPressure)
})
