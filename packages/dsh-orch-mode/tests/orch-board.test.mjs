import test from 'node:test'
import assert from 'node:assert/strict'
import {createMembers} from '../src/orch-members.js'
import {authorize} from '../src/orch-team.js'

const session=text=>({id:'s',seq:1,eventAt:()=>({seq:0,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})})
const models=['gpt-6.3-astra','gpt-6.2-sol','gpt-6.2-astra'].map(model=>({model,id:`llm:openai-codex/${model}`}))
const entries=['架构分析','开发实现','测试审查'].map((name,i)=>({name,model:models[i].id}))
const exact='创建三个执行者：架构分析、开发实现、测试审查。'
function fixture(){
  const dbs=new Map(),busy=new Map()
  const open=id=>{
    if(!dbs.has(id)){
      let team,selected
      dbs.set(id,{team:()=>team,saveTeam:t=>team=t,childSessionId:()=>null,options:()=>({}),selection:()=>selected,select:m=>selected=m,totals:()=>({})})
    }
    return dbs.get(id)
  }
  const db=open('s')
  return {db,busy,team:createMembers({storeFor:()=>db,open,catalog:()=>models,selection:()=>models[1].id,busy})}
}
test('explicit screenshot request: role names are not blocked verbs, unsolicited overrides inherit',()=>{
  const {team,db}=fixture(),s=session(exact)
  assert.throws(()=>authorize(session('请分析上次为什么'+exact),db,entries))
  assert.throws(()=>authorize(s,db,[{name:'分析'},...entries.slice(1)]))
  team.add(s,{},entries)
  assert.deepEqual(team.list(s,{}).map(m=>m.name),entries.map(m=>m.name))
  assert.deepEqual(team.list(s,{}).map(m=>m.selection),entries.map(()=>models[1].id))
  assert.throws(()=>team.add(s,{},entries))
})
test('accept model names with spaces or hyphens in explicit request',()=>{
  const {team}=fixture(),s=session(exact+'分别用 GPT-6.3 Astra、GPT-6.2 Sol、GPT-6.2 Astra。')
  team.add(s,{},entries)
  assert.deepEqual(team.list(s,{}).map(m=>m.selection),models.map(m=>m.id))
})

import {setTags,runState} from '../src/orch-board.js'
test('member annotations are independent from runtime, atomic and clearable',()=>{
  const {db,team,busy}=fixture(),s=session(exact)
  team.add(s,{},entries)
  busy.set('s',{})
  const change=(name,tags)=>({name,tags}),first=entries[0].name
  setTags(db,[change(first,[{text:'3/5',color:'amber'}])])
  const before=team.list(s,{},true)[0]
  assert.equal(before.status,'running');assert.equal(before.tags[0].text,'3/5')
  assert.throws(()=>setTags(db,[change(first,[]),change(entries[1].name,[{text:'<script>'}])]))
  assert.throws(()=>setTags(db,[change(first,[{text:'x'.repeat(25)}])]))
  assert.throws(()=>setTags(db,[change('unknown',[])]))
  assert.deepEqual(team.list(s,{},true)[0],before)
  setTags(db,[change(first,[])])
  assert.deepEqual(team.list(s,{},true)[0].tags,[])
  assert.equal(runState({lastRun:()=>({status:'running'})},false).status,'interrupted')
})
