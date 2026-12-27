import {invalid, memberOf, roster, MAX_TEAM} from './orch-team.js'

export const tagColors=['blue','green','amber','red','purple','gray']
export function cleanTags(tags) {
  if (!Array.isArray(tags)) throw invalid('Supply an array of labels; [] clears all.')
  // The board renders text nodes, not markup. Keep comparisons such as x<1.
  // Bound the entire annotation, including per-chip overhead, not each label.
  const labels=new Map()
  let remaining=512
  for (const tag of tags) {
    if (typeof tag?.text!=='string') throw invalid('Supply text for each label.')
    const raw=tag.text.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,'')
      .replace(/[\s\p{Cc}]+/gu,' ').trim().toWellFormed()
    if (!raw) continue
    const tone=typeof tag.color==='string' ? tag.color.trim().toLowerCase() : ''
    const color=tagColors.includes(tone) ? tone : 'blue'
    if (labels.has(raw)) { if(tagColors.includes(tone)) labels.get(raw).color=color; continue }
    remaining-=16
    if (remaining<2) { labels.set('…',{text:'…',color:'gray'}); break }
    const chars=[...raw.slice(0,remaining*2+2)]
    if (chars.length>remaining) {
      const text=chars.slice(0,remaining-1).join('')+'…'
      labels.set(text,{text,color}); break
    }
    labels.set(raw,{text:raw,color})
    remaining-=chars.length
  }
  return [...labels.values()]
}

export function cleanTask(value) {
  if (typeof value!=='string' || [...value.trim()].length>48 || /[<>\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value)) throw invalid('Use a plain, public task title of up to 48 characters.')
  return value.trim()
}
// Dispatch metadata is public; never derive it from private instructions.
// Empty optional arrays are common schema placeholders, not a request to clear.
export function dispatchBoard({task,title,tags}) {
  const value=task==null || (typeof task==='string' && !task.trim()) ? title ?? '' : task
  const chars=typeof value==='string' ? [...value.trim()] : []
  const label=cleanTask(chars.length>48 ? chars.slice(0,47).join('')+'…' : value)
  const labels=tags==null ? [] : cleanTags(tags)
  return {task:label,...(labels.length && {tags:labels})}
}

// One hint per quiet stretch across the whole team, not one per worker.
// No persistent counter, extra model turn, or changes to the cached prompt.
const quiet=new WeakMap()
export function boardHint(main,tags,previousStatus) {
  if(tags?.length) {quiet.delete(main);return ''}
  const count=quiet.get(main)??0
  if(count>=3) return ''
  const blocked=['error','limited','interrupted'].includes(previousStatus)
  quiet.set(main,blocked ? 3 : count+1)
  if(!blocked && count<2) return ''
  return ' Board: if a milestone or blocker is verified, update public tags via orch_manage action=tag or include tags on the next orch_work. Skip unchanged status.'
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
    const tags=e.tags===undefined ? undefined : cleanTags(e.tags)
    // Only an explicit [] clears existing labels; whitespace alone is a no-op.
    updates.set(id,{...(e.task!==undefined && {task:cleanTask(e.task)}),...(tags && (tags.length || !e.tags.length) && {tags})})
  }
  const members=roster(db).map(m=>updates.has(m.id)?{...m,...updates.get(m.id)}:m)
  saveAnnotations(db,{...db.team(),members})
  if([...updates.values()].some(update=>update.tags)) quiet.delete(db)
  return members.filter(m=>updates.has(m.id)).map(m=>({name:m.name,...snapshot(m)}))
}

function recordRun(context,run) {
  const {main,member,task}=context
  if (!main?.timelineVersion) return
  // Re-read at both boundaries: other workers may have changed tags meanwhile.
  const members=roster(main), current=members.find(m=>m.id===member.id)
  if (!current) return
  const start=run.status==='running', taskNo=(current.taskNo??0)+1
  const next=start ? {...current,task:task || '#'+taskNo,taskNo,...(context.tags?.length && {tags:context.tags})} : current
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
