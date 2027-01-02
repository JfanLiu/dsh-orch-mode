// Each slot has a single durable mailbox. No model calls, timers or tools run
// while an idle team has no work. A restart never replays uncertain operations.
export function mailbox(team, pending) {
  function begin(db, key, member, task, work, release, background=false, notify) {
    const base = {executor:member.name,task,...(background && {background:true})}
    const previous=db.receipt()
    if (previous && !previous.read) throw new Error('Collect the previous result with orch_wait first.')
    db.saveReceipt({...base,status:'running'})
    const finish=async()=>{
      let result
      try {
        const {status,text,evidence,brief,iterations,toolCalls,model,checkpoint,changedFiles,changedFilesTotal,answerRef,budget}=await work()
        result={...base,status,text:String(text??'').slice(0,24000),evidence,brief,iterations,toolCalls,model,checkpoint,changedFiles,changedFilesTotal,answerRef,budget}
      } catch (err) {
        result={...base,status:err?.name==='AbortError'?'aborted':'error',text:String(err?.message??err).slice(0,800)}
      }
      try { db.saveReceipt(result) } finally {
        pending.delete(key); release()
        if (!background) notify?.()
      }
    }
    const job=Promise.resolve().then(finish)
    pending.set(key,job)
    void job.catch(()=>{})
    return {...base,status:'running',text:background ? 'Explicit background work. Report it as pending; poll or collect later. No automatic wakeup.' : 'Dispatched. The handoff will arrive automatically, even after this turn. Continue independent work or yield. Do not poll or resubmit.'}
  }
  function status(db,key) {
    const r=db.receipt?.()
    if (r?.status!=='running' || pending.has(key)) return r
    const interrupted={...r,status:'interrupted',text:'Host restarted before delivery. Check the executor history and workspace before repeating any operation.'}
    db.saveReceipt(interrupted)
    return interrupted
  }
  const deliveries=new WeakMap()
  function acknowledge(session,message) {
    const waiting=deliveries.get(session), call=message?.toolCallId
    const batch=waiting?.get(call)
    if (!batch) return
    waiting.delete(call)
    if (message.isError) return
    for(const {member,receipt} of batch) {
      const db=team.dbFor(session,member)
      if (db.receipt()?.task===receipt.task) db.saveReceipt({...receipt,read:true})
    }
  }
  function reserve(session,callId,finished) {
    if (!finished.length || !callId) return
    const waiting=deliveries.get(session) ?? new Map()
    if(waiting.size>=32) waiting.delete(waiting.keys().next().value)
    waiting.set(callId,finished)
    deliveries.set(session,waiting)
  }
  // Synchronous snapshot: never yield between selecting a batch and enqueuing it.
  function ready(session,callId) {
    const finished=[], running=[]
    for(const member of team.rows(session)) {
      const db=team.dbFor(session,member)
      const meta=db.receiptMeta?.()
      if(db.receiptMeta && (!meta || meta.read)) continue
      const receipt=status(db,team.key(session,member))
      if(!receipt || receipt.read || receipt.background) continue
      if(receipt.status==='running') running.push(member.name)
      else finished.push({member,receipt})
    }
    reserve(session,callId,finished)
    return {running,results:finished.map(row=>row.receipt)}
  }
  async function wait(session,mode,signal,callId,{target,timeoutMs,interruption}={}) {
    // One deadline across partial completions. A timeout never aborts the job.
    const deadline=timeoutMs===undefined ? Infinity : performance.now()+timeoutMs
    for (;;) {
      signal?.throwIfAborted()
      const finished=[], running=[], jobs=[]
      for (const member of team.rows(session)) {
        if (target && member.id!==target.id) continue
        const db=team.dbFor(session,member), key=team.key(session,member)
        if (db.receiptMeta && db.receiptMeta()?.read) continue
        const receipt=status(db,key)
        if (!receipt || receipt.read) continue
        if (receipt.status==='running') {
          jobs.push(pending.get(key)); running.push(member.name)
        } else finished.push({member,receipt})
      }
      if (mode==='poll') return {running,ready:finished.map(({receipt:{executor,task,status}})=>({executor,task,status}))}
      const ready=!jobs.length || (mode!=='all' && finished.length>0)
      const remaining=deadline-performance.now()
      const interrupted=interruption?.requested===true
      if (ready || interrupted || remaining<=0) {
        reserve(session,callId,finished)
        return {running,results:finished.map(({receipt})=>receipt),...(timeoutMs!==undefined && {timedOut:!ready && !interrupted}),
          ...(interrupted && {interrupted:true,reason:'user-message'})}
      }
      let abort,timer
      const wake=new Promise((resolve,reject)=>{
        abort=()=>reject(signal.reason)
        signal?.addEventListener('abort',abort,{once:true})
        if (Number.isFinite(remaining)) timer=setTimeout(resolve,Math.ceil(remaining))
      })
      if (interruption) jobs.push(interruption.promise)
      try { await Promise.race([...jobs,wake]) }
      finally { clearTimeout(timer); signal?.removeEventListener('abort',abort) }
    }
  }
  return {begin,wait,status,acknowledge,ready}
}
