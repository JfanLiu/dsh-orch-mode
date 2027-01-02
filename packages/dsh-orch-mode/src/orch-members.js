import { MAIN, roster, slotKey, memberOf, planAdd, validateRoster, invalid } from './orch-team.js'
import { cleanTags, cleanTask, saveAnnotations, runState } from './orch-board.js'
import { executorRoute } from './orch-executor.js'

const modelKey = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'')

// Old max/grantSeq/lastEdit were natural-language grants, not configuration.
// Ignore them on read and drop them on the next membership change.
function teamState(db) {
  const {max,grantSeq,lastEdit,...state}=db.team() ?? {}
  return state
}

export function createMembers({ storeFor, open, catalog, selection, executorPool = () => [], busy, select, controlsFor, release }) {
  const key = (session, member) => slotKey(session.id,member.id)
  const dbFor = (session, member) => member.id === MAIN ? storeFor(session) : open(key(session,member))
  const rows = session => roster(storeFor(session))
  const owner = (session,childId) => rows(session).find(m=>dbFor(session,m).childSessionId()===childId)
  function list(session,agent,brief=false) {
    let models = brief ? null : catalog()
    const pool = executorPool(session)
    const listModels = () => (models ??= catalog())
    return rows(session).map(m=>{
      const db=dbFor(session,m), saved=db.selection()
      const picked=saved && (!pool.length || pool.some(entry=>entry.id===saved)) ? saved : selection(db,listModels(),session,agent)
      const {provider,model}=executorRoute(picked)
      const info={...m,tags:m.tags ?? [],model,selection:picked,childId:db.childSessionId(),...runState(db,busy.has(key(session,m)))}
      return brief ? info : {...info,options:db.options('executor',provider,model),usage:db.totals().executor}
    })
  }
  function native(model, models) {
    if (typeof model!=='string' || !model.trim()) throw invalid('Select a native model ID from orch_manage list.')
    const exact=models.filter(m=>!m.external && m.id===model)
    const named=models.filter(m=>!m.external && [m.name,m.model].some(s=>s && modelKey(s)===modelKey(model)))
    const target=exact[0] ?? (named.length===1 ? named[0] : undefined)
    if (!target) throw invalid('Select an unambiguous native model ID from orch_manage list.')
    return target
  }
  function add(session,agent,entries,group=true,fromUI=false) {
    const db=storeFor(session),prev=teamState(db)
    const {members,added}=planAdd(db,entries,group)
    if (!fromUI) added.forEach((m,i)=>{
      if(entries[i].tags!==undefined) m.tags=cleanTags(entries[i].tags)
      if(entries[i].task!==undefined) m.task=cleanTask(entries[i].task)
    })
    const models=catalog(),fallback=selection(db,models,session,agent)
    const pool=executorPool(session),poolIds=new Set(pool.map(entry=>entry.id)),restricted=pool.length>0
    // Resolve every structured choice before mutating any slot.
    const routes=entries.map(entry=>{
      const target=native(entry.model ?? fallback,models)
      if (restricted && !poolIds.has(target.id)) throw invalid(`Executor model "${target.id}" is not in the executor pool.`)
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
    saveAnnotations(db,{...prev,members})
  }
  function manageEdit(session,agent,{action,executor,new_name}) {
    if(typeof executor!=='string' || !executor.trim()) throw invalid('Specify the existing executor name.')
    if(action!=='rename' && new_name) throw invalid('Only rename takes new_name.')
    if (!['rename','remove','restore'].includes(action)) throw invalid('Unknown executor action.')
    const main=storeFor(session), prior=teamState(main)
    let member
    if(action==='restore') {
      const matches=(prior.retired??[]).filter(m=>m.id!==MAIN && prior.archived?.includes(m.id) &&
        (m.id===executor || m.name.normalize('NFKC').toLowerCase()===executor.normalize('NFKC').toLowerCase()))
      if(matches.length!==1) throw invalid('Use list with archived=true, then specify one archived name or its archive ID.')
      member=matches[0]
      if(busy.has(key(session,member)) || (rows(session).length===1 && busy.has(session.id))) throw invalid('Wait for this executor to finish.')
      const {retiredAt,...active}=member
      const members=validateRoster([...rows(session),active])
      main.saveTeam({...prior,members,archived:prior.archived.filter(id=>id!==member.id),retired:prior.retired.filter(m=>m.id!==member.id)})
    } else {
      member=memberOf(main,executor)
      // Never forward arbitrary UI payload fields from the planner.
      edit(session,agent,{action,executor:member.id,name:new_name})
    }
    return {action,executor:member.name,...(action==='rename'?{new_name}:{archived:action==='remove'}),
      executors:rows(session).map(({name,duty,tags,task})=>({name,duty,tags,task}))}
  }
  function edit(session,agent,payload) {
    if (payload.action==='add') return add(session,agent,[payload],false,true)
    const main=storeFor(session), m=memberOf(main,payload.executor), db=dbFor(session,m), id=key(session,m)
    if (payload.action==='select') {
      const target=native(payload.model,catalog()), route=executorRoute(target.id)
      const pool=executorPool(session)
      if (pool.length && !pool.some(entry=>entry.id===target.id)) throw invalid(`Executor model "${target.id}" is not in the executor pool.`)
      const effort=payload.reasoningEffort
      if (effort!=null && !controlsFor(db,'executor',route,catalog()).efforts.includes(effort)) throw invalid('Unsupported reasoning effort')
      const res = select(session,agent,target.id,false,undefined,m)
      if (effort!==undefined) db.setOption('executor',route.provider,route.model,'reasoningEffort',effort)
      return res
    }
    if (db.receipt?.() && !db.receipt().read) throw invalid('Collect the pending result first with orch_wait.')
    if (busy.has(id)) throw invalid('Wait for this executor to finish.')
    const prior=teamState(main), members=rows(session)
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
