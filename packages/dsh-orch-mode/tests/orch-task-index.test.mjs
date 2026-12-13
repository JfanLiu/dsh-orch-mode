import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openOrchStore } from '../src/orch-store.js'
import { openTaskIndex } from '../src/orch-task-index.js'
import { recallTask } from '../src/orch-memory.js'
import { runNativeExecutor } from '../src/orch-native.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'orch-task-index-'))
  const stores=[]
  t.after(()=>{for(const s of stores) s.close();rmSync(dir,{recursive:true,force:true})})
  return name=>{const db=openOrchStore(dir,name);stores.push(db);return db}
}
const recent=db=>recallTask(db,{action:'recent'}).entries
const read=(db,ref,offset=0)=>recallTask(db,{action:'read',ref,offset}).entries

test('running x: reference resolves after completion, never crosses slot or fork watermark',t=>{
  const open=fixture(t),db=open('A'),other=open('B')
  const brief=db.record({type:'brief',text:'brief words'})
  const startRef=db.record({type:'task-start',tool:'bash',text:'secret argument',label:'command'})
  const atStart=db.branchPoint()
  assert.equal(recent(db)[0].status,'running');assert.equal(recent(db)[0].ref,startRef)
  assert.deepEqual(read(db,startRef),[]);assert.deepEqual(read(other,startRef),[])
  const ref=db.record({type:'evidence',runId:'a',tool:'bash',phase:'succeeded',startRef,text:'evidence words'})
  const finish=db.record({type:'finish',status:'completed',text:'handoff words'})
  assert.equal(read(db,startRef)[0].text,'evidence words')
  assert.deepEqual(recent(db).map(x=>x.ref),[finish,ref,brief]);assert.doesNotMatch(JSON.stringify(recent(db)),/words|secret|command/)
  const fork=open('branch');fork.branchImport(db,atStart,null,Date.now())
  assert.deepEqual(recent(fork).map(x=>x.ref),[brief]);assert.deepEqual(read(fork,startRef),[])
  const after=open('after');after.branchImport(db,db.branchPoint(),null,Date.now());assert.deepEqual(recent(after),recent(db))
  assert.deepEqual(recallTask(db,{action:'search',query:'WORDS'}).entries.map(x=>x.ref),[finish,ref,brief])
  const page=recallTask(db,{action:'read',range:`${brief}..${finish}`,limit:2})
  assert.deepEqual(page.entries.map(x=>x.ref),[brief,ref]);assert.equal(page.nextRange,`${finish}..${finish}`)
  const unfinished=db.record({type:'task-start',tool:'pwsh'})
  db.record({type:'task-stop',startRef:unfinished});assert.equal(recent(db)[0].ref,finish)
})

test('fail closed on private records, unsupported references and non-task tool history',t=>{
  const db=fixture(t)('A')
  for (const event of [
    {type:'notice'},{type:'usage',requestId:'a'},{type:'thought'},{type:'reasoning'},
    {type:'finish',direct:true},{type:'brief',private:true},{type:'evidence',tool:'bash',phase:'succeeded',source:'private'},
    ...['mem','context','orch_memory','read_dsh_session',undefined].map(tool=>({type:'evidence',tool,phase:'succeeded'})),
  ]) {const ref=db.record({...event,text:'PRIVATE'});if(ref)assert.deepEqual(read(db,ref),[])}
  assert.deepEqual(recent(db),[]);assert.deepEqual(recallTask(db,{action:'search',query:'PRIVATE'}).entries,[])
  for (const args of [{action:'save'},{action:'recent',limit:0},{action:'read',ref:'p:1'},{action:'read',ref:'x:2',offset:-1},
    {action:'read',range:'x:2..p:3'},{action:'read',range:'x:9..x:1'},{action:'search',query:' '},{action:'read',range:'x:1..x:2',ref:'x:2'}]) {
    assert.equal(recallTask(db,args).ok,false)
  }
  const ref=db.record({type:'evidence',tool:'pwsh',phase:'failed',text:'word '.repeat(1400)+'needle password=VERYPRIVATE'})
  const first=read(db,ref)[0],second=read(db,ref,first.nextOffset)[0]
  assert.equal(first.nextOffset,6000);assert.match(second.text,/needle/);assert.doesNotMatch(second.text,/VERYPRIVATE/)
  const found=recallTask(db,{action:'search',query:'needle'}).entries[0];assert.match(found.text,/needle/);assert.equal(found.status,'failed')
})

test('pre-upgrade activity identifies public evidence without importing legacy context or mismatched runs',()=>{
  const d=new DatabaseSync(':memory:')
  try {
    d.exec('CREATE TABLE evidence(id INTEGER PRIMARY KEY,at INTEGER,run TEXT,kind TEXT,text TEXT); CREATE TABLE orch_activity(run TEXT,event TEXT,evidence INTEGER)')
    for(const [id,name,run] of [[1,'context','A'],[2,'bash','B'],[3,'pwsh','A']]) {
      d.prepare('INSERT INTO evidence VALUES(?,1,?,?,?)').run(id,'A','evidence','value '+id)
      d.prepare('INSERT INTO orch_activity VALUES(?,?,?)').run(run,JSON.stringify({kind:'action',tool:name,phase:'succeeded',label:'SECRET'}),id)
    }
    const db={taskRows:openTaskIndex(d).rows}
    assert.deepEqual(recent(db).map(x=>x.ref),['x:3']);assert.equal(read(db,'x:3')[0].text,'value 3')
  } finally { d.close() }
})

test('native shared child: no direct chat, reasoning or mem material in delegated evidence or activity',async t=>{
  const db=fixture(t)('A'),events=[],host={executorSessions:new Set(),taskSessions:new Set(),context:{scope:()=>({meter:null})}}
  for(const direct of [true,false]) {
    let handler,guard
    const parent={id:'P',ctx:{tools:{get:n=>n==='bash'?{name:n}:null},get:()=>null}},session={id:'C',header:{parentSession:'P'}}
    const emit=(type,data)=>handler(session,{type,data,seq:events.length})
    const scope={tools:{register(){},restrict(){},guard(fn){guard=fn}},systemPrompt:{section(){}},on(k,f){handler=f}}
    const child={session,model:{select(){}},followup(){},async whenIdle(){
      assert.equal(host.taskSessions.has('C'),!direct)
      assert.equal(guard({agent:child,name:'mem'}),undefined)
      for(const name of ['mem','bash']) {
        emit('tool/call',{name,arguments:JSON.stringify({command:direct||name==='mem'?'PRIVATE':'safe'}),callId:name})
        if (!direct && name==='bash') assert.equal(recent(db)[0].status,'running')
        emit('tool/result',{message:{toolCallId:name,content:[{type:'text',text:direct||name==='mem'?'PRIVATE':'task result'}]}})
      }
      emit('assistant/message',{usage:{inputTokens:21,cacheReadTokens:300,cacheWriteTokens:4,outputTokens:123},message:{content:[{type:'reasoning',text:'PRIVATE'},{type:'text',text:direct?'PRIVATE':'task done'}]}})
      emit('turn/end',{reason:{kind:'completed'}})
    }}
    const agents={async resume(opts){await opts.setup(scope,child);return {agent:child,dispose(){}}}}
    await runNativeExecutor({agent:parent,ctx:{agents,dshOrchMode:host},toolContext:{toolStep:{declares:()=>true}},access:'workspace',
      signal:new AbortController().signal,direct,instruction:'task',context:()=>({}),store:{getChild:()=>session.id,record(e){events.push(e);if(e.type!=='action') return db.record(e)}}})
    assert.equal(host.taskSessions.size,0)
    if(direct)assert.deepEqual(recent(db),[])
  }
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE/)
  assert.deepEqual(events.filter(e=>e.type==='meter'),Array(2).fill({type:'meter',contextTokens:325}))
  assert.deepEqual(recent(db).map(x=>x.kind),['finish','evidence'])
})
