// Explicit opt-in: four short official Gemini ACP prompts, no host tools.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAcpBridge} from '../../packages/dsh-antigravity-acp/src/acp/bridge.mjs'
import {createTurnRunner} from '../../packages/dsh-antigravity-acp/src/turn-runner.mjs'
import {aggregateUsage} from '../../packages/dsh-antigravity-acp/src/acp/usage.mjs'
import {setDiagStateDir} from '../../packages/dsh-antigravity-acp/src/log.mjs'
assert.equal(process.argv[2],'--live-gemini')
const stateRoot=mkdtempSync(join(tmpdir(),'acp-cache-'));setDiagStateDir(stateRoot)
const bridge=createAcpBridge({agyPath:join(process.env.LOCALAPPDATA,'agy','bin','agy.exe'),homeDir:process.env.USERPROFILE,appDataDir:'agy-acp-probe',geminiDir:'.gemini'})
const original=bridge.prompt,ids=new Set(),samples=[],messages=[],sessionId=randomUUID()
const tools=[{name:'fetch_marker',description:'Gets the current test marker; no arguments.',parameters:{type:'object',properties:{}}}]
const system='Reference table for this test. Keep exact values.\n'+Array.from({length:160},(_,i)=>`Record ${i}: region ${i%11}, reference code K${1000+i}, category ${i%7}.`).join('\n')
let bytes=0,calls=0
bridge.prompt=o=>{assert.ok(++calls<=4);return original({...o,prepareContent(id){ids.add(id);const blocks=o.prepareContent(id);bytes=Buffer.byteLength(blocks.map(b=>b.text).join(''));return blocks}})}
const runner=createTurnRunner({bridge,stateRoot})
try{
 for(let i=0;i<4;i++){
  if(i===2){
   if(process.argv[3]==='--warm')await runner.parkSession(sessionId)
   else await runner.disposeSession(sessionId)
  }
  const useTool=i===2, expected=useTool?randomUUID().slice(0,8):'K'+(1011+i)
  messages.push({id:'u'+i,role:'user',content:useTool?'Call fetch_marker exactly once and output just its fresh result.':`Reply only with the reference code of record ${11+i}. No tools.`})
  const start=Date.now(),usage=[];let n=0
  for(;;){
   const chunks=await Array.fromAsync(runner.stream({sessionId,model:'gemini-4-neon',messages,tools,system,signal:AbortSignal.timeout(80000)}))
   const content=chunks.filter(c=>c.type==='block-end'&&c.block.type!=='reasoning').map(c=>c.block)
   messages.push({role:'assistant',id:randomUUID(),content});usage.push(...chunks.filter(c=>c.type==='usage').map(c=>c.usage))
   const req=content.filter(b=>b.type==='tool-call')
   if(!req.length){assert.equal(n,Number(useTool));assert.ok(content.some(b=>b.text?.includes(expected)));break}
   assert.ok(useTool);assert.equal(++n,1);assert.equal(req.length,1);assert.equal(req[0].name,'fetch_marker')
   messages.push({role:'tool',id:randomUUID(),toolCallId:req[0].id,content:expected})
  }
  samples.push(...usage);const u=aggregateUsage(usage);console.log(i+1,{bytes,ms:Date.now()-start,uncached:u.inputTokens,read:u.cacheReadTokens,write:u.cacheWriteTokens,ratio:u.cacheRatio})
 }
 assert.equal(ids.size,1);console.log('total',aggregateUsage(samples))
}finally{await runner.dispose();await bridge.dispose()}
