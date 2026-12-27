import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryCall } from '../src/orch-mem.js'
import { createOrchContext } from '../src/orch-context.js'

function fixture(t) {
  const log=[]
  const user=(kind,text)=>log.push({type:'turn/start'},{type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})
  user('user','private detail')
  log.push({type:'assistant/message',data:{message:{content:[{type:'reasoning',text:'hidden'},{type:'text',text:'private reply'}]}}})
  user('orch-planner','task detail')
  log.push({type:'tool/result',data:{message:{content:[{type:'text',text:'a '.repeat(4095)+'a🚀end'}]}}})
  const child={id:'child',header:{parentSession:'parent'},seq:log.length,eventAt:n=>log[n]}
  const host={context:createOrchContext(),attached:()=>true,executorSessions:new Set(['child']),taskSessions:new Set(['child'])}
  t.after(()=>host.context.dispose())
  return {host,child,task:args=>memoryCall(host,'task',child,args),direct:args=>memoryCall(host,'executor',child,args)}
}

test('same persistent child has separate task and private notes and read permissions',t=>{
  const {host,child,task,direct}=fixture(t)
  assert.deepEqual(task({action:'save',text:'work'}),{ok:true,saved:4,scope:'task'})
  assert.equal(task({action:'load',executor:'Blue'}).ok,false)
  assert.equal(task({action:'read',ref:'x:1'}).ok,false)
  assert.equal(memoryCall(host,'planner',child,{action:'load'}).ok,false)
  assert.equal(task({action:'read',ref:'p:2'}).entries.length,0)
  assert.deepEqual(task({action:'search',query:'detail'}).entries.map(e=>e.ref),['p:4'])
  host.taskSessions.clear()
  assert.equal(task({action:'save',text:'tamper'}).ok,false)
  assert.equal(direct({action:'load'}).note,'')
  assert.ok(direct({action:'save',text:'private'}).ok)
  assert.deepEqual(direct({action:'read',range:'p:1..p:5'}).entries.map(e=>e.text),['private detail','private reply'])
  host.taskSessions.add(child.id)
  assert.equal(task({action:'load'}).note,'work')
  const text='短句。'.repeat(2186)+'尾'
  assert.match(task({action:'save',text}).preview,/mem load/)
  assert.match(task({action:'save',text:'y'.repeat(8193)}).error,/8193.*1 over 8192/)
  assert.equal(task({action:'load'}).note,text)
  host.taskSessions.clear()
  assert.equal(direct({action:'load'}).note,'private')
})

test('placeholder cursors start at newest; positive cursors still page and limits stay bounded',t=>{
  const {task,host}=fixture(t)
  const q={action:'search',query:'detail'}
  assert.deepEqual(task({...q,before:0,limit:0}),task(q))
  assert.equal(task({...q,before:4}).entries.length,0)
  for(const args of [{limit:-1},{before:-1},{limit:1.2},{before:99}])assert.equal(task({...q,...args}).ok,false)
  const parent={id:'parent',seq:22,eventAt:()=>({type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text:'8223'}]}})}
  const plan=args=>memoryCall(host,'planner',parent,args)
  const page=plan({action:'recent',before:0,limit:20})
  assert.equal(page.entries.length,12);assert.equal(page.before,10)
  assert.equal(plan({action:'search',query:'8223',before:page.before,limit:20}).entries.length,10)
  host.taskMemory=(_,args)=>args
  assert.deepEqual(plan({action:'recent',executor:'Blue',limit:20,offset:5,before:0}),{action:'recent',executor:'Blue',limit:12,offset:5})
})

test('visible archive returns bounded exact unicode pages; recent omits raw outputs',t=>{
  const {task}=fixture(t)
  const opts={action:'read',ref:'p:5',range:null,executor:null,offset:null}
  const first=task(opts).entries[0]
  assert.equal(first.nextOffset,8193)
  assert.equal(first.text.at(-2)+first.text.at(-1),'🚀')
  assert.equal(task({...opts,offset:first.nextOffset}).entries[0].text,'end')
  const index=task({action:'recent',limit:1});assert.equal(index.entries[0].text,undefined)
  assert.equal(task({action:'recent',before:index.before}).entries[0].ref,'p:4')
  assert.equal(task({action:'read',ref:'p:900'}).ok,false)
  assert.equal(task({action:'search',query:''}).ok,false)
})
