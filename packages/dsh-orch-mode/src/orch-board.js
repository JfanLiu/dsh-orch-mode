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

// One roster write, even when the planner annotates several active workers.
export function setTags(db, entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length>MAX_TEAM) throw invalid('Specify executor names and tags.')
  const updates=new Map()
  for (const e of entries) {
    if (!e?.name || e.model || e.duty) throw invalid('Tag updates only take name and tags.')
    const {id}=memberOf(db,e.name)
    if (updates.has(id)) throw invalid('Specify each executor once.')
    updates.set(id,cleanTags(e.tags))
  }
  const members=roster(db).map(m=>updates.has(m.id)?{...m,tags:updates.get(m.id)}:m)
  db.saveTeam({...db.team(),members})
  return members.filter(m=>updates.has(m.id)).map(({name,tags})=>({name,tags}))
}

export async function trackRun(db,signal,run) {
  const startedAt=Date.now()
  db.saveRun?.({status:'running',startedAt})
  let status='error'
  try {
    const result=await run()
    status=result.status ?? 'error'
    return result
  } finally {
    db.saveRun?.({status:signal?.aborted?'aborted':status,startedAt,finishedAt:Date.now()})
  }
}

export function runState(db,busy) {
  const run=db.lastRun?.(), receipt=db.receiptMeta?.()
  const last=run?.status ?? receipt?.status ?? 'idle'
  const status=busy?'running':last==='running'?'interrupted':last
  return {busy,status,startedAt:busy && run?.status!=='running' ? undefined : run?.startedAt,finishedAt:busy?undefined:run?.finishedAt,
    unread:!!receipt && !receipt.read && (!busy || receipt.status!=='running'),intervened:!!db.chatChanged?.()}
}
