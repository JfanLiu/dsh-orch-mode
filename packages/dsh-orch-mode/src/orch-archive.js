import { scrub } from './orch-store.js'

// Only visible material from this agent's own native log. In particular do not
// serialize session headers, hidden reasoning, model signatures or file bytes.
const visible = blocks => (Array.isArray(blocks) ? blocks : []).map(b => b.type==='text' ? b.text :
  ['image','file'].includes(b.type) ? `[${b.type}]` : '').filter(Boolean).join('\n')
export function record(e) {
  const d=e?.data
  if (!d) return
  switch(e.type) {
    case 'user/message': {
      const kind=d.source?.kind
      if (['user','orch-planner','orch-execution','compact-checkpoint'].includes(kind)) return {kind,text:visible(d.content)}
      break
    }
    case 'assistant/message': return {kind:'answer',text:visible(d.message?.content)}
    case 'tool/call': return {kind:'call',text:`${d.name}: ${d.arguments ?? ''}`}
    case 'tool/result': return {kind:'result',text:visible(d.message?.content)}
    case 'compaction/summary': return {kind:'checkpoint',text:visible(d.summary)}
  }
}
const index = n => Number.isSafeInteger(n) && n>=0
const fail = error => ({ok:false,error})
export function taskIndex(session) {
  const refs=[]
  for(let n=session.seq-1;n>=0 && refs.length<8;n--) {
    const e=session.eventAt(n)
    if(e?.type==='user/message' && ['user','orch-planner'].includes(e.data?.source?.kind)) refs.push(n)
  }
  return refs.join(', ')
}

export function history(session,{seq,before,offset=0,chars=1024,query=''}) {
  if (!session?.eventAt || !index(session.seq)) return fail('No native session archive.')
  if (!index(offset) || !index(chars) || chars<1 || chars>2048 || typeof query!=='string' || query.length>200) return fail('Invalid history window.')
  if (seq!=null) {
    if (!index(seq) || seq>=session.seq || before!=null || query) return fail('Read one event by seq without filters.')
    const row=record(session.eventAt(seq))
    if (!row?.text) return fail('No visible text here.')
    const source=scrub(row.text)
    if (offset>source.length) return fail('Offset beyond record.')
    let end=Math.min(source.length,offset+chars)
    if (end<source.length && /[\uD800-\uDBFF]/.test(source[end-1])) end++
    return {ok:true,seq,kind:row.kind,offset,text:source.slice(offset,end).toWellFormed(),length:source.length,
      ...(end<source.length && {nextOffset:end})}
  }
  let cursor=before??session.seq
  if (!index(cursor) || cursor>session.seq || offset) return fail('Use before for older events, offset only with seq.')
  const entries=[],needle=query.toLowerCase(),floor=Math.max(0,cursor-512)
  while(cursor>floor && entries.length<8) {
    const event=session.eventAt(--cursor),row=record(event)
    if (!row?.text) continue
    const source=scrub(row.text),hit=source.toLowerCase().indexOf(needle)
    if (hit<0) continue
    const start=Math.max(0,hit-50)
    entries.push({seq:cursor,kind:row.kind,offset:start,length:source.length,text:source.slice(start,start+180).toWellFormed()})
  }
  return {ok:true,entries,...(cursor>0 && {before:cursor})}
}

// A long save can survive intact without enlarging the automatic replay.
export const NOTE_PREVIEW=3200, NOTE_MAX=8192
export function notePreview(note) {
  if(note.length<=NOTE_PREVIEW) return note
  const gap='\n[… incomplete checkpoint; mem load for full constraints and details …]\n'
  const head=Math.floor((NOTE_PREVIEW-gap.length)/2)
  return (note.slice(0,head)+gap+note.slice(-head)).toWellFormed()
}

export function notebook(db,key) {
  const read=db.prepare('SELECT note, through FROM notebooks WHERE scope=?')
  const put=db.prepare('INSERT OR REPLACE INTO notebooks(scope,note,through) VALUES(?,?,?)')
  return {
    get:()=>read.get(key),
    access(summary,session,modern=false) {
      if (summary!==undefined) {
        const cap=modern ? NOTE_MAX : NOTE_PREVIEW
        if(typeof summary!=='string') return fail('Provide a text note.')
        if(summary.length>cap) return fail(`Not saved: ${summary.length} characters (${summary.length-cap} over ${cap}). Aim for ${NOTE_PREVIEW}. Previous note unchanged.`)
        put.run(key,scrub(summary.trim()),Math.max(0,(session?.seq??1)-1))
      }
      return {ok:true,...(read.get(key)??{note:''})}
    }
  }
}

// Match the original message ID, never guess the seq of a truncated instruction.
export function originalSeq(session,msg) {
  if (!msg.id || !session?.eventAt) return
  for(let n=session.seq-1;n>=0;n--) {
    const e=session.eventAt(n)
    if(e?.type==='user/message' && e.data?.id===msg.id && record(e)?.text) return n
  }
}
