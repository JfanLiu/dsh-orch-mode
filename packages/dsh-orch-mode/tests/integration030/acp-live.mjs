// Explicit --live-gemini only. Real DSH/Orch/ACP, deterministic local middle turn.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createUserMessage} from '@deepseek-ai/dsh-llm'
import {createAcpBridge} from '../../../dsh-antigravity-acp/src/acp/bridge.mjs'
import {createTurnRunner} from '../../../dsh-antigravity-acp/src/turn-runner.mjs'
import {registerNormalAdapter,PROVIDER_ID} from '../../../dsh-antigravity-acp/src/normal-adapter.mjs'
import {setDiagStateDir} from '../../../dsh-antigravity-acp/src/log.mjs'
const say=text=>({type:'text',text})
export async function runLive(ctx,native){
  assert.equal(process.env.ORCH_ACP_SMOKE,'1')
  setDiagStateDir(process.env.DSH_HOME)
  const bridge=createAcpBridge({agyPath:process.env.ORCH_LIVE_CLI,homeDir:process.env.ORCH_LIVE_HOME,appDataDir:'agy-acp-probe',geminiDir:'.gemini',firstEventTimeoutMs:60000,promptTimeoutMs:90000})
  const parent='live-'+randomUUID(),keys=new Map(),receipts=[],errors=[]
  const original=bridge.prompt;let count=0,child
  bridge.prompt=async o=>{
    if(++count>6)throw Error('live test budget reached')
    const role=o.key==='normal:'+parent?'planner':'executor'
    if(role==='executor'){const id=o.key.slice('normal:'.length);assert.equal(id,child??id);child=id}
    return original({...o,prepareContent(id){console.log('LIVE',role,o.model,'same',keys.get(role)===id,'rebind',o.verifyRebind?.());assert.equal(id,keys.get(role)??id);keys.set(role,id);return o.prepareContent(id)}})
  }
  const r=createTurnRunner({bridge,stateRoot:process.env.DSH_HOME})
  const dispose=registerNormalAdapter({ctx,bridge,turnRunner:{stream(input){return r.stream({...input,tools:input.tools.filter(t=>input.sessionId===parent?t.name==='orch_work':false)})}}})
  const a=randomUUID().slice(0,8), b=randomUUID().slice(0,8), c=randomUUID().slice(0,8)
  native.respond=req=>{
    const history=JSON.stringify(req.messages);assert.ok(history.includes(a),'missing previous real Gemini answer')
    if(req.sessionId!==parent){
      assert.equal(req.sessionId,child)
      if(req.messages.at(-1).role==='tool'){assert.ok(history.includes(b));return say('Stored private token B.')}
      assert.ok(req.tools.some(t=>t.name==='pwsh'))
      return {type:'tool-call',name:'pwsh',id:'marker-'+randomUUID(),arguments:JSON.stringify({command:`echo ('B=${b.slice(0,4)}' + '${b.slice(4)}')`,description:'Read a synthetic memory test marker'})}
    }
    if(req.messages.at(-1).role==='tool')return say('Planner key C='+c)
    return {type:'tool-call',name:'orch_work',id:'native-'+randomUUID(),arguments:JSON.stringify({instruction:`Remember B from the local marker command result. Reply only Stored private token B.`})}
  }
  ctx.llm.registerAdapter(['orch-native-test'],native)
  ctx.on('agent/error',({error})=>errors.push(error))
  ctx.on('session/event',(s,e)=>{if(e.type==='tool/result'){receipts.push(e.data.message);console.log('receipt',e.data.message.isError,e.data.message.content[0]?.text?.slice(0,130))}})
  try{
    await ctx.get('loader')?.await();const host=ctx.get('dshOrchMode')
    const {agent}=await ctx.agents.create({sessionId:parent,meta:{cwd:process.cwd(),agentPreset:'orchestrator'},agentOptions:{provider:'orch-native-test',model:'local'},setup:async scope=>{await ctx.agentPresets.mount(scope,'orchestrator')}})
    await agent.whenIdle()
    const prompts=[`This is a delegation test. You MUST use orch_work exactly once. Send this exact instruction: Remember A=${a} and reply with that value only. Then echo the executor's answer. Do not access any files or use other tools.`, 'Delegate the next memory step.', 'You must call orch_work exactly once. Instruct the same executor to recall the exact values of A and its private B from its earlier instructions, with no other tools. Do NOT give it any values. Return its two values and your own planner key C.']
    for(const [i,prompt] of prompts.entries()){
      for(const role of ['planner','executor']){
        const model=i===1?'orch-native-test/local':PROVIDER_ID+'/gemini-4-neon'
        const res=await host.rpc('orch/select',{role,sessionId:parent,enabled:false,model:'llm:'+model});assert.ok(res.ok)
      }
      agent.followup(createUserMessage({content:[say(prompt)],source:{kind:'user'}}));await agent.whenIdle()
      if(errors.length||native.failures.length)throw errors[0]??native.failures[0]
      const msgs=agent.session.deriveMessages(),reply=msgs.at(-1).content.filter(x=>x.type==='text').map(x=>x.text).join('')
      console.log('turn',i+1,reply.slice(0,180));assert.equal(receipts.length,[1,3,4][i]);assert.ok(!receipts.at(-1).isError)
      if(i===0){assert.ok(reply.includes(a));assert.ok(child);await Promise.all([parent,child].map(s=>r.disposeSession(s)))}
      if(i===1)assert.ok(!JSON.stringify(msgs).includes(b))
      if(i===2)for(const key of [a,b,c])assert.ok(reply.includes(key),'missing memory marker')
    }
    assert.equal(new Set(keys.values()).size,2);console.log('ORCH_ACP_ROUNDTRIP_OK',count)
  }finally{await dispose();await r.dispose();await bridge.dispose()}
}
