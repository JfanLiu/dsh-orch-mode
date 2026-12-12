import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatHistory } from '../src/orch-chat-history.js'

const header = { id:'child', origin:'subagent', parentSession:'parent' }
const text = text => ({ type:'text', text })
const user = (seq, value, kind = 'user') => ({ seq, type:'user/message', data:{ role:'user', source:{kind}, content:[text(value)] } })
const read = (ctx, before) => chatHistory(ctx, 'parent', 'child', before)
function source(events, { active=false, inherited=0, count=true, statHeader=header, actualHeader=header, fail=false } = {}) {
  const calls = []
  const session = { header:actualHeader, inheritedEventCount:inherited }
  const services = {
    sessions:{ get(id) {
      assert.equal(id,'child')
      if (active) return { ...session, seq:events.length, async readEvents(start,end) {
        calls.push(['live',start,end]); return events.slice(start,end)
      } }
    } },
    sessionPersistence:{
      async stat(id) { assert.equal(id,'child'); return {header:statHeader,eventCount:count ? events.length : undefined} },
      async open(id,mode) {
        assert.equal(id,'child'); assert.equal(mode,'read'); calls.push(['open'])
        return { ...session, async read(start,length) {
          calls.push(['read',start,length]); if (fail) throw Error('test read failed')
          return { events:events.slice(start, length === undefined ? undefined : start + length), eventState:'frozen' }
        }, async close() { calls.push(['close']) } }
      },
    },
  }
  return {get:key=>services[key],calls}
}

test('live and persisted DSH events project only public child text, not reasoning, streams, notices or private metadata',async()=>{
  const events = [user(0,'private inherited'), user(1,'plan','orch-planner'), user(2,'private notice','skill-catalog'),
    user(3,'user followup'), {seq:4,type:'assistant/attempt',data:{stream:['private retry']}},
    {seq:5,type:'assistant/message',data:{stream:['private stream'],message:{role:'assistant',content:[{type:'reasoning',text:'private reasoning'},text('reply'),{type:'tool-call',arguments:'private duplicate'}]}}},
    {seq:6,type:'tool/call',data:{callId:'c',name:'pwsh',arguments:'{"command":"echo 42"}'}},
    {seq:7,type:'tool/result',data:{meta:'private meta',error:{reason:'private reason'},message:{role:'tool',toolCallId:'c',isError:true,content:[text('failed'),{type:'image',data:'private bytes'}]}}},
    {seq:8,type:'assistant/message',data:{message:{content:[{type:'reasoning',text:'private'}]}}},
    {seq:9,type:'system/message',data:{content:[text('private system')]}}, user(10,'password=private')]
  for (const active of [true,false]) {
    const ctx=source(events,{active,inherited:1})
    const page=await read(ctx)
    assert.deepEqual(page,{messages:[{seq:1,role:'planner',text:'plan'},{seq:3,role:'user',text:'user followup'},
      {seq:5,role:'assistant',text:'reply'}, {seq:6,role:'tool',tool:'pwsh',text:'{"command":"echo 42"}'},
      {seq:7,role:'tool',tool:'pwsh',text:'failed',isError:true},{seq:10,role:'user',text:'password=[redacted]'}]})
    assert.deepEqual(ctx.calls,active ? [['live',1,11]] : [['open'],['read',1,10],['close']])
  }
})

test('paging uses exclusive event seq, ignores appends and crosses sparse windows with or without stat count',async()=>{
  for (const opts of [{active:true},{count:true},{count:false}]) {
    const events=Array.from({length:630},(_,i)=>i>=56 && i<590 ? {seq:i,type:'turn/start'} : user(i,String(i)))
    const ctx=source(events,opts)
    let page=await read(ctx), seen=page.messages, pages=1
    events.push(user(630,'new'))
    while (page.before !== undefined) {
      assert.ok(pages++<6)
      const end=page.before
      page=await read(ctx,end)
      assert.ok(page.before === undefined || page.before < end)
      assert.ok(page.messages.length <= 48)
      seen=page.messages.concat(seen)
    }
    assert.deepEqual(seen.map(m=>m.seq),events.slice(0,630).filter(e=>e.type==='user/message').map(e=>e.seq))
    assert.deepEqual(await read(ctx,0),{messages:[]})
  }
})

test('history rejects wrong origin, parent, child and invalid cursors; read leases close on failure',async()=>{
  for (const bad of [{...header,id:'other'},{...header,parentSession:'different'},{...header,origin:'side'}]) {
    for (const opts of [{active:true,actualHeader:bad},{statHeader:bad},{actualHeader:bad}]) {
      const ctx=source([user(0,'test')],opts)
      await assert.rejects(read(ctx),/unavailable/)
      assert.deepEqual(ctx.calls,opts.active || opts.statHeader ? [] : [['open'],['close']])
    }
  }
  for (const cursor of [-1,1.5,'2',null,NaN,Infinity]) await assert.rejects(read(source([]),cursor),/cursor/)
  const ctx=source([user(0,'test')],{fail:true})
  await assert.rejects(read(ctx),/test read failed/)
  assert.deepEqual(ctx.calls.at(-1),['close'])
})

test('large text has an explicit truncation marker and a bounded page without dropping the next row',async()=>{
  const ctx=source(Array.from({length:14},(_,i)=>user(i,'甲🍊'.repeat(6000))))
  const first=await read(ctx)
  assert.ok(first.messages.reduce((n,m)=>n+m.text.length,0)<=96*1024)
  for (const m of first.messages) assert.ok(m.text.isWellFormed() && m.text.endsWith('[truncated]'))
  const prev=await read(ctx,first.before)
  assert.equal(prev.messages.at(-1).seq+1,first.messages[0].seq)
})
