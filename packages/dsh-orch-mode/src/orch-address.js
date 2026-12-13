// DSH renders addressed histories. Orch, not the generic spawn manager, owns
// all subsequent writes (restricted parent tools and no parent notifications).
const event='subagent/descriptor'
const mode='one-shot', provider='dsh-orch-mode'
function verify(header,parent,id) {
  if (header?.id!==id || header.parentSession!==parent || header.origin!=='subagent') throw Error('Executor address mismatch')
}
function known(events) {
  const descriptor=events.find(e=>e.type===event)?.data
  if (!descriptor) return false
  if (descriptor.provider!==provider || descriptor.mode!==mode || descriptor.version!==3) throw Error('Foreign executor descriptor')
  return true
}
export async function identify(session,parent,id,label) {
  verify(session.header,parent,id)
  const start=session.inheritedEventCount ?? 0
  for (let i=start;i<session.seq;i+=128) {
    if (known(await session.readEvents(i,Math.min(i+128,session.seq)))) return
  }
  session.append(event,{version:3,provider,mode,label:label||'Executor'})
}
const pending=new Map()
async function ensure(ctx,parent,id,label,signal) {
  const live=ctx.get('sessions').get(id)
  if (live) return identify(live,parent,id,label)
  const reader=await ctx.get('sessionPersistence').open(id,'read')
  try {
    verify(reader.header,parent,id)
    for (let i=reader.inheritedEventCount??0;;i+=128) {
      signal?.throwIfAborted()
      const {events}=await reader.read(i,128)
      if (known(events)) return
      if (events.length<128) break
    }
  } finally {await reader.close()}
  // Pre-native logs only. Use the SDK's exclusive writer and no model turn.
  const handle=await ctx.get('agents').resume({resumeSessionId:id,signal,agentOptions:{},setup:async (scope,child)=>{
    scope.tools.restrict({allow:[]})
    await identify(child.session,parent,id,label)
  }})
  await handle.dispose()
}
export async function executorAddress(ctx,parentSessionId,childSessionId,label,signal) {
  const key=JSON.stringify([parentSessionId,childSessionId])
  if(!pending.has(key)) pending.set(key,ensure(ctx,parentSessionId,childSessionId,label,signal).finally(()=>pending.delete(key)))
  await pending.get(key)
  return {parentSessionId,childSessionId,mode}
}
