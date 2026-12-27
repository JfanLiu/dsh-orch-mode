import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { roster, slotKey, validateRoster } from './orch-team.js'
import { cleanTags, cleanTask } from './orch-board.js'
import { NOTE_MAX } from './orch-archive.js'

// Older logs cannot authenticate private child bindings. Reconstruct only the
// visible team and per-member labels from successful Orch management receipts.
function legacyRoster(events) {
  let members
  const calls=new Set()
  for(const e of events) {
    if(e.type==='tool/call' && e.data.name==='orch_manage') calls.add(e.data.callId)
    if(e.type!=='tool/result') continue
    const m=e.data.message
    if(m?.isError || !calls.delete(m.toolCallId)) continue
    try {
      const receipt=JSON.parse(m.content.find(b=>b.type==='text').text)
      const labels=entry=>({tags:cleanTags(entry.tags??[]),task:cleanTask(entry.task??'')})
      if(Array.isArray(receipt.executors)) {
        members=validateRoster(receipt.executors.map((entry,i)=>({id:i?randomUUID():'main',name:entry.name,duty:entry.duty??'',...labels(entry)})))
      } else if(members && Array.isArray(receipt.updated)) {
        for(const patch of receipt.updated) {
          const entry=members.find(m=>m.name===patch.name)
          if(entry) Object.assign(entry,labels(patch))
        }
      }
    } catch { /* Unknown or truncated receipt: do not guess its bindings. */ }
  }
  return members
}

// Web gives a normal fork no parentSession. Resolve an inherited *prefix*,
// never a title, cwd alone, assistant text or a model-provided session ID.
const anchors=new Set(['turn/end','tool/result','assistant/message','user/message','step/end'])
const digest=()=>createHash('sha256')
function extend(hash,e) {
  const d=e.data
  hash.update(JSON.stringify([e.seq,e.time,e.type,d?.id,d?.message?.id,d?.callId,d?.message?.toolCallId]))
}
function key(session) {return digest().update(JSON.stringify(session.header.cwd??null))}
function noteAt(events,role) {
  const calls=new Map()
  let note,kind
  for(const e of events) {
    if(e.type==='turn/start') kind=undefined
    if(e.type==='user/message' && ['user','orch-planner'].includes(e.data.source?.kind)) kind=e.data.source.kind
    if(e.type==='tool/call' && ['mem','context'].includes(e.data.name)) {
      try {
        const a=JSON.parse(e.data.arguments)
        if(e.data.name==='context' && role!=='task' && a.action==='memory' && typeof a.summary==='string') calls.set(e.data.callId,{legacy:true})
        if(e.data.name==='mem' && a.action==='save' && !a.executor && typeof a.text==='string' && a.text.length<=NOTE_MAX &&
            (role==='planner' || kind===(role==='task'?'orch-planner':'user'))) calls.set(e.data.callId,{text:a.text})
      } catch {}
    }
    if(e.type!=='tool/result') continue
    const m=e.data.message,call=calls.get(m.toolCallId)
    calls.delete(m.toolCallId)
    if(!call || m.isError) continue
    try {
      const output=JSON.parse(m.content.find(b=>b.type==='text').text)
      if(!output.ok) continue
      if(call.legacy && typeof output.note==='string') note={summary:output.note,seq:e.seq}
      else if(!call.legacy && output.scope===role) note={summary:call.text,seq:e.seq}
    } catch {}
  }
  return note
}
function restoreNote(context,id,role,events) {
  const note=noteAt(events,role)
  if(note) context.scope(id,role).execute({action:'memory',summary:note.summary},{seq:note.seq+1},true)
}

async function copyChild(ctx,parent,source,point,cut,context) {
  if(!point.child) return null
  const data=await ctx.get('sessionData').open(point.child,{mode:'read'})
  if(data.header.parentSession!==source || data.header.origin!=='subagent') throw Error('Invalid source executor owner')
  const events=await data.readEvents(0,data.persistedEventCount??data.seq)
  let at=-1
  for(const e of events) {
    if(e.time>cut || (point.end!=null && e.seq>=point.end)) break
    // A fork never resumes the source's pending tool calls or prompts.
    if(e.type==='turn/end') at=e.seq
  }
  if(at<0) return null
  const id=randomUUID()
  const fork=await data.fork(id,{at,meta:{origin:'subagent',parentSession:parent,delegationDepth:1}})
  try {await fork.flush()} finally {await fork.close()}
  for(const role of ['executor','task']) restoreNote(context,id,role,events.slice(0,at+1))
  return id
}

export function branchJournal({ctx,root,open,attached}) {
  let db,write,read
  const hashes=new WeakMap(),ready=new WeakSet(),pending=new Map(),ends=new Map()
  function init() {
    if(db) return
    mkdirSync(root,{recursive:true,mode:0o700})
    db=new DatabaseSync(join(root,'fork-points.sqlite'))
    db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS cuts(k TEXT PRIMARY KEY, state TEXT NOT NULL)')
    write=db.prepare('INSERT OR IGNORE INTO cuts VALUES(?,?)')
    read=db.prepare('SELECT state FROM cuts WHERE k=?')
  }
  const main=s=>!s.header?.parentSession && attached(s)
  function observe(session,event) {
    if(session.header?.origin==='subagent') {
      if(event.type==='turn/end') ends.set(session.id,event.seq+1)
      return
    }
    if(!main(session) || !anchors.has(event.type) || !session.eventAt || !Number.isSafeInteger(event.seq)) return
    if(session.inheritedEventCount && !ready.has(session)) return
    let index=hashes.get(session)
    if(!index) hashes.set(session,index={hash:key(session),next:0})
    if(index.next>event.seq) return
    while(index.next<=event.seq) extend(index.hash,session.eventAt(index.next++))
    const owner=open(session.id)
    if(!owner.branchPoint) return
    const members=roster(owner).map(({id,name,duty,tags,task,taskNo})=>({id,name,duty,tags,task,taskNo}))
    const slots=members.map(m=>{
      const p=open(slotKey(session.id,m.id)).branchPoint()
      return {...p,end:ends.get(p.child)}
    })
    init()
    write.run(index.hash.copy().digest('hex'),JSON.stringify({source:session.id,cut:event.time,members,slots}))
  }
  async function restore(session,context) {
    const dest=open(session.id)
    if(dest.branchReady?.() || dest.childSessionId() || dest.team()?.members) return
    const events=await session.readEvents(0,session.inheritedEventCount)
    const hash=key(session), candidates=[]
    init()
    for(const e of events) {
      extend(hash,e)
      if(anchors.has(e.type)) candidates.push(hash.copy().digest('hex'))
    }
    let point
    for(const k of candidates.reverse()) {
      const found=read.get(k)
      if(found) {point=JSON.parse(found.state);break}
    }
    if(point && point.source!==session.id) {
      const {source,members,slots,cut}=point
      const staged=[]
      for(const [i,m] of members.entries()) {
        let child
        try { child=await copyChild(ctx,session.id,source,slots[i],cut,context) }
        catch(error) {
          if(error?.name!=='SessionPersistenceNotFoundError') throw error
          // Deleted executor: never attach its parent ID as a fallback.
          m.historyUnavailable=true
        }
        staged.push({child,slot:m.id,p:slots[i]})
      }
      for(const {child,slot,p} of staged.reverse()) {
        const old=open(slotKey(source,slot)), target=open(slotKey(session.id,slot))
        const calls=target.branchImport(old,p,child,cut)
        if(slot!=='main') for(const call of calls) dest.indexActivity(call,slot)
      }
      // Do not copy max, grants, archived bindings, receipts or outstanding jobs.
      dest.saveTeam({members})
    } else {
      const members=legacyRoster(events)
      if(members) dest.saveTeam({members,legacyBranch:true})
    }
    restoreNote(context,session.id,'planner',events)
    dest.branchMark()
  }
  return { observe,
    async ensure(session,context) {
      if(!session?.inheritedEventCount || !main(session) || ready.has(session)) return
      if(!pending.has(session.id)) pending.set(session.id,restore(session,context).finally(()=>pending.delete(session.id)))
      await pending.get(session.id)
      ready.add(session)
    },
    close(){db?.close();ends.clear()}
  }
}
