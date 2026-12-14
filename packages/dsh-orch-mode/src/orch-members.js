import { MAIN, roster, slotKey, memberOf, planAdd, validateRoster, authorize, authorizeEdit, invalid } from './orch-team.js'
import { cleanTags, cleanTask, saveAnnotations, runState } from './orch-board.js'
import { executorRoute } from './orch-executor.js'

const modelKey = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'')

// Resolve human assignments independently of the order proposed by the planner.
function requestedModels(text,entries,models) {
  const result=new Map(), names=entries.map(e=>modelKey(e.name))
  if (!text) return result
  const match=value=>{
    const candidates=models.filter(m=>!m.external && [m.id,m.model,m.name].some(s=>s && modelKey(s)===value))
    return candidates.length===1 ? candidates[0] : null
  }
  const parts=text.normalize('NFKC').toLowerCase().split(/[。;！!\n]/)
  for (const sentence of parts) {
    const ordered=sentence.match(/分别(?:使用|用|采用|指定为|为)\s*(.+)$/)
    if (ordered) {
      const prefix=modelKey(text.slice(0,text.indexOf(ordered[0].slice(0,2))))
      const order=names.map(n=>[n,prefix.indexOf(n)]).sort((a,b)=>a[1]-b[1])
      const picks=ordered[1].split(/[,、]/).map(s=>match(modelKey(s)))
      if (order[0][1]>=0 && picks.length===order.length && picks.every(Boolean)) order.forEach(([name],i)=>result.set(name,picks[i]))
      continue
    }
    for (const clause of sentence.split(/[,、]/)) {
      const part=modelKey(clause)
      const all=part.match(/^(?:全部|全员|统一|都|均)(?:使用|采用|用)(.+)$/)
      if (all && match(all[1])) { for(const name of names)result.set(name,match(all[1])); continue }
      const item=part.replace(/^.*?(?:执行者|执行模型|执行器):/,'')
      for (const name of names) {
        if (!item.startsWith(name)) continue
        const target=match(item.slice(name.length).replace(/^(?:使用|采用|用|指定为|模型为|:|—|=|→)/,''))
        if(target) result.set(name,target)
      }
    }
  }
  return result
}

export function createMembers({ storeFor, open, catalog, selection, busy, select, controlsFor, release }) {
  const key = (session, member) => slotKey(session.id,member.id)
  const dbFor = (session, member) => member.id === MAIN ? storeFor(session) : open(key(session,member))
  const rows = session => roster(storeFor(session))
  const owner = (session,childId) => rows(session).find(m=>dbFor(session,m).childSessionId()===childId)
  function list(session,agent,brief=false) {
    const models=brief ? [] : catalog()
    return rows(session).map(m=>{
      const db=dbFor(session,m), picked=db.selection() || selection(db,models,session,agent)
      const {provider,model}=executorRoute(picked)
      const info={...m,tags:m.tags ?? [],model,selection:picked,childId:db.childSessionId(),...runState(db,busy.has(key(session,m)))}
      return brief ? info : {...info,options:db.options('executor',provider,model),usage:db.totals().executor}
    })
  }
  function native(model, models) {
    const exact=models.filter(m=>!m.external && m.id===model)
    const named=models.filter(m=>!m.external && [m.name,m.model].some(s=>s && modelKey(s)===modelKey(model)))
    const target=exact[0] ?? (named.length===1 ? named[0] : undefined)
    if (!target) throw invalid('Select an unambiguous native model ID from orch_manage list.')
    return target
  }
  function add(session,agent,entries,group,fromUI=false) {
    const db=storeFor(session),prev=db.team() ?? {}
    const grant=fromUI ? null : authorize(session,db,entries)
    const {members,added}=planAdd(db,entries,grant?.group ?? group)
    if (!fromUI) added.forEach((m,i)=>{
      if(entries[i].tags!==undefined) m.tags=cleanTags(entries[i].tags)
      if(entries[i].task!==undefined) m.task=cleanTask(entries[i].task)
    })
    const grantSeq=grant?.seq ?? prev.grantSeq
    const models=catalog(),fallback=selection(db,models,session,agent)
    const assignments=requestedModels(grant?.wording,entries,models)
    const routes=entries.map(entry=>{
      if (!grant) return native(entry.model || fallback,models)
      const target=assignments.get(modelKey(entry.name)) ?? native(fallback,models)
      const excluded=modelKey(grant.wording).split(/[,、。;\n]/).some(c=>
        /(?:不要|不用|禁用|不允许|禁止|排除|(?<!分)别用|不得|notuse|avoid)/.test(c) && c.includes(modelKey(target.model)))
      if (excluded) throw invalid('An excluded model would be selected. Specify each executor and its model explicitly.')
      return target
    })
    if ((roster(db).length===1 && busy.has(session.id)) || added.some(m=>busy.has(key(session,m)))) throw invalid('Executor busy.')
    if (fromUI && entries[0].reasoningEffort!=null && !controlsFor(db,'executor',executorRoute(routes[0].id),models).efforts.includes(entries[0].reasoningEffort)) throw invalid('Unsupported reasoning effort')
    added.forEach((m,i)=>{
      const dest=dbFor(session,m), target=routes[i], route=executorRoute(target.id)
      const opts=db.options('executor',route.provider,route.model)
      dest.select(target.id,false,undefined,route)
      const effort=fromUI ? entries[i].reasoningEffort ?? opts.reasoningEffort : opts.reasoningEffort
      if (m.id!==MAIN && effort) dest.setOption('executor',route.provider,route.model,'reasoningEffort',effort)
    })
    saveAnnotations(db,{...prev,members,grantSeq})
  }
  function manageEdit(session,agent,{action,executor,new_name}) {
    if(typeof executor!=='string' || !executor.trim()) throw invalid('Specify the existing executor name.')
    if(action!=='rename' && new_name) throw invalid('Only rename takes new_name.')
    const main=storeFor(session), prior=main.team()??{}
    let member
    if(action==='restore') {
      const matches=(prior.retired??[]).filter(m=>m.id!==MAIN && prior.archived?.includes(m.id) &&
        (m.id===executor || m.name.normalize('NFKC').toLowerCase()===executor.normalize('NFKC').toLowerCase()))
      if(matches.length!==1) throw invalid('Use list with archived=true, then specify one archived name or its archive ID.')
      member=matches[0]
      const lastEdit=authorizeEdit(session,main,action,{...member,name:executor},new_name)
      if(busy.has(key(session,member)) || (rows(session).length===1 && busy.has(session.id))) throw invalid('Wait for this executor to finish.')
      const {retiredAt,...active}=member
      const members=validateRoster([...rows(session),active])
      main.saveTeam({...prior,members,lastEdit,archived:prior.archived.filter(id=>id!==member.id),retired:prior.retired.filter(m=>m.id!==member.id)})
    } else {
      member=memberOf(main,executor)
      const lastEdit=authorizeEdit(session,main,action,member,new_name)
      // Never forward arbitrary UI payload fields from the planner.
      edit(session,agent,{action,executor:member.id,name:new_name},lastEdit)
    }
    return {action,executor:member.name,...(action==='rename'?{new_name}:{archived:action==='remove'}),
      executors:rows(session).map(({name,duty,tags,task})=>({name,duty,tags,task}))}
  }
  function edit(session,agent,payload,lastEdit) {
    if (payload.action==='add') return add(session,agent,[payload],false,true)
    const main=storeFor(session), m=memberOf(main,payload.executor), db=dbFor(session,m), id=key(session,m)
    if (payload.action==='select') {
      const target=native(payload.model,catalog()), route=executorRoute(target.id)
      const effort=payload.reasoningEffort
      if (effort!=null && !controlsFor(db,'executor',route,catalog()).efforts.includes(effort)) throw invalid('Unsupported reasoning effort')
      if (effort!==undefined) db.setOption('executor',route.provider,route.model,'reasoningEffort',effort)
      return select(session,agent,target.id,false,undefined,m)
    }
    if (db.receipt?.() && !db.receipt().read) throw invalid('Collect the pending result first with orch_wait.')
    if (busy.has(id)) throw invalid('Wait for this executor to finish.')
    const prior={...main.team(),...(lastEdit && {lastEdit})}, members=rows(session)
    if (payload.action==='rename') {
      main.saveTeam({...prior,members:validateRoster(members.map(x=>x.id===m.id?{...m,name:payload.name,duty:payload.duty??m.duty}:x))})
    } else if (payload.action==='remove' && m.id!==MAIN) {
      main.saveTeam({...prior,members:members.filter(x=>x.id!==m.id),archived:[...(prior.archived??[]),m.id],
        retired:[...(prior.retired??[]),{...m,retiredAt:Date.now()}]})
      release?.(id)
    } else throw invalid('Unknown executor action or protected main executor.')
  }
  return { list,add,edit,manageEdit,dbFor,owner,key,rows }
}
