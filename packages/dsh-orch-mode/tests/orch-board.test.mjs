import test from 'node:test'
import assert from 'node:assert/strict'
import {createMembers} from '../src/orch-members.js'

const session=text=>({id:'s',seq:1,eventAt:()=>({seq:0,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})})
const models=['gpt-6.3-astra','gpt-6.2-sol','gpt-6.2-astra'].map(model=>({model,id:`llm:openai-codex/${model}`}))
const entries=['架构分析','开发实现','测试审查'].map((name,i)=>({name,model:models[i].id}))
const exact='创建三个执行者：架构分析、开发实现、测试审查。'
function fixture(catalog=models){
  const dbs=new Map(),busy=new Map()
  const open=id=>{
    if(!dbs.has(id)){
      let team,selected
      dbs.set(id,{team:()=>team,saveTeam:t=>team=t,childSessionId:()=>null,options:()=>({}),selection:()=>selected,select:m=>selected=m,totals:()=>({})})
    }
    return dbs.get(id)
  }
  const db=open('s')
  return {db,busy,team:createMembers({storeFor:()=>db,open,catalog:()=>catalog,selection:()=>models[1].id,busy})}
}
test('native models come from structured entries, omitted routes inherit and duplicate names still fail',()=>{
  const {team}=fixture(),s=session('按前面的方案来')
  team.add(s,{},[{...entries[0],model:'GPT-6.3 Astra'},{name:entries[1].name},entries[2]])
  assert.deepEqual(team.list(s,{}).map(m=>m.name),entries.map(m=>m.name))
  assert.deepEqual(team.list(s,{}).map(m=>m.selection),models.map(m=>m.id))
  assert.throws(()=>team.add(s,{},entries),/unique/)
})
test('reject external, missing and ambiguous models before selecting any slot',()=>{
  const catalog=[...models,{id:'llm:other/sol',model:models[1].model},{id:'external:agent',model:'agent',external:true}]
  const {team,db}=fixture(catalog),s=session(exact)
  for(const model of ['external:agent','agent','unknown','gpt-6.2-sol',false]) {
    assert.throws(()=>team.add(s,{},[entries[0],{...entries[1],model}]),/native model/)
    assert.equal(db.team(),undefined);assert.equal(db.selection(),undefined)
  }
  team.add(s,{},entries,false)
  assert.equal(team.list(s,{}).length,4)
})

import {setTags,runState,cleanTags,dispatchBoard,boardHint,trackRun} from '../src/orch-board.js'

test('dispatch title aliases, bounded public labels and no instruction fallback',()=>{
  assert.deepEqual(dispatchBoard({instruction:'private text',tags:[]}),{task:''})
  assert.deepEqual(dispatchBoard({title:'研究',task:'  '}),{task:'研究'})
  assert.equal(dispatchBoard({title:'old',task:'new'}).task,'new')
  assert.equal(dispatchBoard({title:'🚀'.repeat(51)}).task,'🚀'.repeat(47)+'…')
  assert.throws(()=>dispatchBoard({title:'bad\nlabel'}))
  assert.throws(()=>dispatchBoard({task:'safe',tags:[{}]}))
  assert.deepEqual(dispatchBoard({tags:[{text:' '}] }),{task:''})
})

test('one reminder per quiet team, reset by labels but not title edits, early on blocker',()=>{
  const {db}=fixture(),other={}
  assert.equal(boardHint(db),'');assert.equal(boardHint(db),'')
  assert.match(boardHint(db),/orch_manage/)
  setTags(db,[{name:'默认',task:'另一个任务'}])
  for(let i=0;i<15;i++)assert.equal(boardHint(db,undefined,'limited'),'')
  assert.match(boardHint(other,undefined,'error'),/blocker/)
  setTags(db,[{name:'默认',tags:[{text:'verified'}]}])
  assert.equal(boardHint(db),'');assert.match(boardHint(db,undefined,'limited'),/tags/)
  assert.equal(boardHint(db,[{text:'next'}],'error'),'')
  assert.equal(boardHint(db),'');assert.equal(boardHint(db),'');assert.match(boardHint(db),/tags/)
})

test('inline labels are atomic with start and never overwrite a later edit on finish',async()=>{
  const {db}=fixture();db.timelineVersion=()=>1
  const member={id:'main',name:'默认'}
  await trackRun({},null,async()=>{
    const active=db.team().members[0]
    assert.equal(active.task,'验收');assert.deepEqual(active.tags,[{text:'已对拍',color:'green'}])
    setTags(db,[{name:'默认',tags:[{text:'待决策'}]}]);return {status:'completed'}
  },{main:db,member,...dispatchBoard({title:'验收',tags:[{text:'已对拍',color:'GREEN'}]})})
  await trackRun({},null,async()=>({status:'completed'}),{main:db,member,...dispatchBoard({tags:[]})})
  assert.equal(db.team().members[0].tags[0].text,'待决策')
})

test('public labels retain comparisons, normalize whitespace and deduplicate without rejecting other members',()=>{
  const {db,team}=fixture(),s=session(exact)
  const long='🟢'.repeat(48)+' 速度 > 120%'
  const tags=[{text:'  误差\n<\t1% '},{text:'误差 < 1%',color:'GREEN'},{text:'\u202e'},{text:long},...['A','B','C'].map(text=>({text}))]
  team.add(s,{},[{...entries[0],tags},entries[1]])
  const expected=[{text:'误差 < 1%',color:'green'},...[long,'A','B','C'].map(text=>({text,color:'blue'}))]
  assert.deepEqual(team.list(s,{})[0].tags,expected)
  const changes=setTags(db,[{name:entries[0].name,tags:[{text:'done'}]},{name:entries[1].name,tags}])
  assert.equal(changes[0].tags[0].text,'done');assert.deepEqual(changes[1].tags,expected)
})

test('oversized labels abbreviate visibly and remain stable on replay',()=>{
  for(const input of [[{text:'🚀'.repeat(2000)}],Array.from({length:500},(_,i)=>({text:String(i)}))]) {
    const labels=cleanTags(input)
    assert.ok(labels.at(-1).text.endsWith('…'))
    assert.ok(labels.every(({text})=>text.isWellFormed()))
    assert.deepEqual(cleanTags(labels),labels)
  }
})
test('member annotations are independent from runtime, atomic and clearable',()=>{
  const {db,team,busy}=fixture(),s=session(exact)
  team.add(s,{},entries)
  busy.set('s',{})
  const change=(name,tags)=>({name,tags}),first=entries[0].name
  setTags(db,[change(first,[{text:'3/5',color:'amber'}])])
  const before=team.list(s,{},true)[0]
  assert.equal(before.status,'running');assert.equal(before.tags[0].text,'3/5')
  assert.throws(()=>setTags(db,[change(first,[]),change(entries[1].name,[{text:42}])]))
  setTags(db,[change(first,[{text:' \n\t '}])])
  assert.throws(()=>setTags(db,[change('unknown',[])]))
  assert.deepEqual(team.list(s,{},true)[0],before)
  setTags(db,[change(first,[])])
  assert.deepEqual(team.list(s,{},true)[0].tags,[])
  assert.equal(runState({lastRun:()=>({status:'running'})},false).status,'interrupted')
})

test('one mixed instruction or follow-up can retire three, create two with Neon, rename and restore',()=>{
  const neon={id:'llm:antigravity-acp/gemini-4-neon',model:'gemini-4-neon'}
  for(const text of ['回收执行者 lut_lab。回收执行者 dot_arch。回收执行者 rlse_rewrite。创建两个执行者 math_brain 和 arch_brain，都用 gemini-4-neon。','两个都用neon吧']) {
    const {team,db}=fixture([...models,neon]),s=session(text),retire=['lut_lab','dot_arch','rlse_rewrite']
    team.add(s,{},['mish',...retire].map(name=>({name})))
    db.saveTeam({...db.team(),max:1,grantSeq:0,lastEdit:{seq:0,used:[]}})
    const edit=(action,executor,new_name)=>team.manageEdit(s,{}, {action,executor,new_name})
    for(const name of retire) edit('remove',name)
    team.add(s,{},['math_brain','arch_brain'].map(name=>({name,model:neon.id})))
    assert.deepEqual(team.list(s,{}).map(m=>[m.name,m.selection]),[['mish',models[1].id],['math_brain',neon.id],['arch_brain',neon.id]])
    edit('rename','math_brain','Math');edit('restore','lut_lab')
    assert.deepEqual(team.rows(s).map(m=>m.name),['mish','Math','arch_brain','lut_lab'])
    for(const key of ['max','grantSeq','lastEdit']) assert.equal(db.team()[key],undefined)
  }
})
test('tagging the unused main before grouping does not add a fourth executor',()=>{
  for(const clear of [true,false]) {
    const {team,db}=fixture(),s=session(exact)
    setTags(db,[{name:'默认',tags:[{text:'P1'}]}]);if(clear)setTags(db,[{name:'默认',tags:[]}])
    team.add(s,{},entries)
    assert.equal(team.list(s,{}).length,3)
    assert.equal(team.list(s,{})[0].tags.length,clear?0:1)
  }
})
test('stale work is still unread and board never loads handoff text',()=>{
  const view=runState({receipt:()=>assert.fail(),receiptMeta:()=>({status:'running'})},false)
  assert.equal(view.status,'interrupted');assert.equal(view.unread,true)
})
