import { MAIN, roster, slotKey, memberOf, planAdd, validateRoster, authorize, invalid } from './orch-team.js'
import { executorRoute } from './orch-executor.js'

export function createMembers({ storeFor, open, catalog, selection, busy, select }) {
  const key = (session, member) => slotKey(session.id,member.id)
  const dbFor = (session, member) => member.id === MAIN ? storeFor(session) : open(key(session,member))
  const rows = session => roster(storeFor(session))
  const owner = (session,childId) => rows(session).find(m=>dbFor(session,m).childSessionId()===childId)
  function list(session,agent) {
    const models=catalog()
    return rows(session).map(m=>{
      const db=dbFor(session,m), picked=db.selection() || selection(db,models,session,agent)
      const {provider,model}=executorRoute(picked)
      return {...m, model,selection:picked, childId:db.childSessionId(), busy:busy.has(key(session,m)),
        options:db.options('executor',provider,model),usage:db.totals().executor,intervened:!!db.chatChanged?.()}
    })
  }
  function native(model, models) {
    const exact=models.filter(m=>!m.external && m.id===model)
    const named=models.filter(m=>!m.external && [m.name,m.model].some(s=>s?.toLowerCase()===model?.toLowerCase()))
    const target=exact[0] ?? (named.length===1 ? named[0] : undefined)
    if (!target) throw invalid('Select an unambiguous native model ID from orch_manage list.')
    return target
  }
  function add(session,agent,entries,group,fromUI=false) {
    const db=storeFor(session),prev=db.team() ?? {}
    const {members,added}=planAdd(db,entries,group)
    const grantSeq=fromUI ? prev.grantSeq : authorize(session,db,entries,group)
    const models=catalog(),fallback=selection(db,models,session,agent)
    const routes=entries.map(entry=>native(entry.model || fallback,models))
    if (added.some(m=>busy.has(key(session,m)))) throw invalid('Executor busy.')
    added.forEach((m,i)=>{
      const dest=dbFor(session,m), target=routes[i], route=executorRoute(target.id)
      const opts=db.options('executor',route.provider,route.model)
      dest.select(target.id,false,undefined,route)
      if (m.id!==MAIN && opts.reasoningEffort) dest.setOption('executor',route.provider,route.model,'reasoningEffort',opts.reasoningEffort)
    })
    db.saveTeam({...prev,members,grantSeq})
  }
  function edit(session,agent,payload) {
    if (payload.action==='add') return add(session,agent,[payload],false,true)
    const main=storeFor(session), m=memberOf(main,payload.executor), db=dbFor(session,m), id=key(session,m)
    if (payload.action==='select') {
      const target=native(payload.model,catalog()), route=executorRoute(target.id)
      const effort=payload.reasoningEffort
      if (effort!=null && !target.reasoning?.efforts?.some(e=>e.id===effort)) throw invalid('Unsupported reasoning effort')
      if (effort!==undefined) db.setOption('executor',route.provider,route.model,'reasoningEffort',effort)
      return select(session,agent,target.id,false,undefined,m)
    }
    if (busy.has(id)) throw invalid('Wait for this executor to finish.')
    const prior=main.team() ?? {}, members=rows(session)
    if (payload.action==='rename') {
      main.saveTeam({...prior,members:validateRoster(members.map(x=>x.id===m.id?{...m,name:payload.name,duty:payload.duty??m.duty}:x))})
    } else if (payload.action==='remove' && m.id!==MAIN) {
      main.saveTeam({...prior,members:members.filter(x=>x.id!==m.id),archived:[...(prior.archived??[]),m.id]})
    } else throw invalid('Unknown executor action or protected main executor.')
  }
  return { list,add,edit,dbFor,owner,key,rows }
}
