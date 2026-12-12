import { MAIN, roster, slotKey, memberOf, planAdd, validateRoster, authorize, invalid } from './orch-team.js'
import { cleanTags, runState } from './orch-board.js'
import { executorRoute } from './orch-executor.js'

const modelKey = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'')

export function createMembers({ storeFor, open, catalog, selection, busy, select, controlsFor }) {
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
    if (!fromUI) added.forEach((m,i)=>{if(entries[i].tags!==undefined) m.tags=cleanTags(entries[i].tags)})
    const grantSeq=grant?.seq ?? prev.grantSeq
    const models=catalog(),fallback=selection(db,models,session,agent)
    const routes=entries.map(entry=>{
      if (!grant || !entry.model || entry.model===fallback) return native(entry.model || fallback,models)
      const requested=modelKey(grant.wording)
      const allowed=models.filter(m=>!m.external && [m.model,m.name].some(label=>label && requested.includes(modelKey(label))))
      // Never let an unsolicited model recommendation veto an authorized roster.
      if (!allowed.length) return native(fallback,models)
      return native(entry.model,allowed)
    })
    if ((roster(db).length===1 && busy.has(session.id)) || added.some(m=>busy.has(key(session,m)))) throw invalid('Executor busy.')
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
      if (effort!=null && !controlsFor(db,'executor',route,catalog()).efforts.includes(effort)) throw invalid('Unsupported reasoning effort')
      if (effort!==undefined) db.setOption('executor',route.provider,route.model,'reasoningEffort',effort)
      return select(session,agent,target.id,false,undefined,m)
    }
    if (db.receipt?.() && !db.receipt().read) throw invalid('Collect the pending result first with orch_wait.')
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
