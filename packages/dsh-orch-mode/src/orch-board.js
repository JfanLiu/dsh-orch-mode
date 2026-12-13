import {invalid, memberOf, roster, MAX_TEAM} from './orch-team.js'

export const tagColors=['blue','green','amber','red','purple','gray']
export function cleanTags(tags) {
  if (!Array.isArray(tags) || tags.length>4) throw invalid('Use 0–4 tags per executor; [] clears all.')
  const seen=new Set()
  return tags.map(tag=>{
    const text=typeof tag?.text==='string' ? tag.text.trim() : ''
    const color=tag?.color ?? 'blue'
    if (!text || [...text].length>24 || /[<>\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text) || seen.has(text)) throw invalid('Use distinct, plain one-line tags, each 1–24 characters.')
    if (!tagColors.includes(color)) throw invalid('Unsupported tag color.')
    seen.add(text)
    return {text,color}
  })
}

export function cleanTask(value) {
  if (typeof value!=='string' || [...value.trim()].length>48 || /[<>\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value)) throw invalid('Use a plain, public task title of up to 48 characters.')
  return value.trim()
}
const snapshot=m=>({task:m?.task??'',tags:m?.tags??[]})
const eventFor=(m,kind,at)=>({id:m.id,name:m.name,kind,at,...snapshot(m)})

// Write the visible state and its history in the same parent transaction.
export function saveAnnotations(db,team) {
  const events=[], at=Date.now(), previous=roster(db)
  for (const m of team.members) {
    const before=snapshot(previous.find(item=>item.id===m.id))
    if (JSON.stringify(before)!==JSON.stringify(snapshot(m))) events.push({...eventFor(m,'change',at),before})
  }
  db.saveTeam(team,events)
}

export function setTags(db, entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length>MAX_TEAM) throw invalid('Specify executor names and tags or task.')
  const updates=new Map()
  for (const e of entries) {
    if (!e?.name || e.model || e.duty || (e.task===undefined && e.tags===undefined)) throw invalid('Tag updates only take name, task and tags.')
    const {id}=memberOf(db,e.name)
    if (updates.has(id)) throw invalid('Specify each executor once.')
    updates.set(id,{...(e.task!==undefined && {task:cleanTask(e.task)}),...(e.tags!==undefined && {tags:cleanTags(e.tags)})})
  }
  const members=roster(db).map(m=>updates.has(m.id)?{...m,...updates.get(m.id)}:m)
  saveAnnotations(db,{...db.team(),members})
  return members.filter(m=>updates.has(m.id)).map(m=>({name:m.name,...snapshot(m)}))
}

function recordRun(context,run) {
  const {main,member,task}=context
  if (!main?.timelineVersion) return
  // Re-read at both boundaries: other workers may have changed tags meanwhile.
  const members=roster(main), current=members.find(m=>m.id===member.id)
  if (!current) return
  const start=run.status==='running', taskNo=(current.taskNo??0)+1
  const next=start ? {...current,task:task || '#'+taskNo,taskNo} : current
  const event=eventFor(next,start?'start':'finish',run.finishedAt??run.startedAt)
  main.saveTeam({...main.team(),members:members.map(m=>m.id===next.id?next:m)},[{...event,status:run.status,startedAt:run.startedAt}])
}

export async function trackRun(db,signal,run,context={}) {
  const startedAt=Date.now()
  const save=value=>{recordRun(context,value);db.saveRun?.(value)}
  save({status:'running',startedAt})
  let status='error'
  try {
    const result=await run()
    status=result.status ?? 'error'
    return result
  } finally {
    save({status:signal?.aborted?'aborted':status,startedAt,finishedAt:Date.now()})
  }
}

export function runState(db,busy) {
  const run=db.lastRun?.(), receipt=db.receiptMeta?.()
  const last=run?.status ?? receipt?.status ?? 'idle'
  const status=busy?'running':last==='running'?'interrupted':last
  return {busy,status,startedAt:busy && run?.status!=='running' ? undefined : run?.startedAt,finishedAt:busy?undefined:run?.finishedAt,
    unread:!!receipt && !receipt.read && (!busy || receipt.status!=='running'),intervened:!!db.chatChanged?.()}
}
