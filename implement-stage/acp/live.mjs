// Explicit opt-in only. Real inference; no host tool dispatch.
import { createAcpBridge } from '../../packages/dsh-antigravity-acp/src/acp/bridge.mjs'
import { createTurnRunner } from '../../packages/dsh-antigravity-acp/src/turn-runner.mjs'
import { setDiagStateDir } from '../../packages/dsh-antigravity-acp/src/log.mjs'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
const mode=process.argv[2];assert.ok(['chat','tools','long','cancel'].includes(mode))
const stateRoot=mkdtempSync(join(tmpdir(),'live-030-'));setDiagStateDir(stateRoot)
const ids=new Set();let calls=0,bridge,r,tools
function start(){
bridge=createAcpBridge({agyPath:process.env.LOCALAPPDATA+'/agy/bin/agy.exe',homeDir:process.env.USERPROFILE,appDataDir:'agy-acp-probe',geminiDir:'.gemini'})
tools=['tools','long'].includes(mode)?[{name:'fetch_marker',description:'Returns the secret marker for this test. No arguments.',parameters:{type:'object',properties:{},additionalProperties:false}}]:[]
const original=bridge.prompt
bridge.prompt=async o=>{
  if(++calls>6)throw Error('budget')
  const start=Date.now()
  return original({...o,prepareContent(id){
    ids.add(id)
    console.log('binding',ids.size,!!o.acpSessionId,o.acpSessionId===id,'model',o.model,'fresh MCP',o.verifyRebind?.())
    return o.prepareContent(id)
  },onEvent(e){
    if(mode==='cancel'&&calls===2&&e.sessionUpdate?.startsWith('agent_'))controller.abort(new Error('intentional cancel'))
    o.onEvent(e)
  }}).finally(()=>console.log('elapsed',Date.now()-start))
}
r=createTurnRunner({bridge,stateRoot,normalModeTools:!!tools.length})
}
const sessionId=randomUUID(),messages=[],marker=()=>randomUUID().slice(0,8),first=marker(),second=marker(),controller=new AbortController()
start()
const append=(role,text,extra={})=>messages.push({role,id:randomUUID(),content:[{type:'text',text}],...extra})
async function ask(prompt,model='gemini-4-neon',signal){append('user',prompt);const deadline=AbortSignal.timeout(135000);let n=0,secret
 for(;;){const chunks=await Array.fromAsync(r.stream({sessionId,model,messages,tools,signal:signal?AbortSignal.any([signal,deadline]):deadline}));const blocks=chunks.filter(c=>c.type==='block-end').map(c=>c.block).filter(b=>b.type!=='reasoning');messages.push({role:'assistant',id:randomUUID(),content:blocks});const reply=blocks.filter(b=>b.type==='text').map(b=>b.text).join('');const requests=blocks.filter(b=>b.type==='tool-call');console.log('reply',reply.slice(0,100),'tools',requests.map(b=>b.name),'usage',chunks.find(c=>c.type==='usage')?.usage?.outputTokens);if(!requests.length){if(tools.length){assert.equal(n,1);assert.ok(reply.includes(secret))}return reply}
 assert.equal(requests.length,1);assert.equal(requests[0].name,'fetch_marker');assert.equal(++n,1);secret=marker();if(mode==='long')await delay(68000);append('tool',secret,{toolCallId:requests[0].id})}}
try{
 if(tools.length){await ask('Call fetch_marker exactly once now. Reply only with its marker.');if(mode==='tools'){await r.disposeSession(sessionId);await ask('Call fetch_marker once again for a fresh value. Reply only with the NEW marker.');await r.dispose();await bridge.dispose();start();await ask('Call fetch_marker exactly once for a third fresh result. Output that value only.')}}else{
 assert.ok((await ask(`Remember key A=${first}. Reply only ACK.`)).includes('ACK'))
 if(mode==='cancel'){await assert.rejects(ask('List 100 short words, one per line.','gemini-4-neon',controller.signal),/intentional cancel/);assert.ok((await ask('What is key A? Output its exact value alone.')).includes(first))}
 else {assert.ok((await ask('What is key A? Output its exact value alone.','gemini-4-carbon')).includes(first));await r.disposeSession(sessionId);append('user','Pick a value for key B.');append('assistant',`I selected B=${second}.`);const answer=await ask('Give the exact values for keys A and B, separated by a space.');assert.ok(answer.includes(first)&&answer.includes(second))}}
 assert.equal(ids.size,1);console.log('PASS',mode,calls)
}finally{await r.dispose();await bridge.dispose()}
