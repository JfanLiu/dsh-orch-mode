import assert from 'node:assert/strict'
import { createUserMessage, LlmAdapter } from '@deepseek-ai/dsh-llm'

export const name = 'orch-smoke'
export const inject = ['llm', 'agentPresets', 'agents', 'sessions', 'tools']
const parent = 'session-orch-smoke'
const provider = 'orch-smoke'
const model = 'local'
const secret = 'EXECUTOR_OUTPUT_ONLY_8819'
const asText = request => JSON.stringify(request.messages)
const call = (id, name, args) => ({ type: 'tool-call', name, id, arguments: JSON.stringify(args) })
const say = text => ({ type: 'text', text })
class Mock extends LlmAdapter {
  plannerCalls = 0
  executorCalls = 0
  child = null
  failures = []
  started = Promise.withResolvers()
  shellComplete = Promise.withResolvers()
  releaseOne = Promise.withResolvers()
  releaseTwo = Promise.withResolvers()
  releaseBlue = Promise.withResolvers()
  acceptedTwo = Promise.withResolvers()
  acceptedBlue = Promise.withResolvers()
  kids = new Map()
  async listModels() { return Promise.all([model, 'planner-b', 'executor-b'].map(id => this.resolveModel(provider, id))) }
  async resolveModel(_, id) { return { provider, id, name: id, context: { contextWindow: id === 'executor-b' ? 65536 : 262144 }, defaultMaxTokens: 4096 } }
  async select(role, target) {
    const result = await this.host.rpc('orch/select', { role, sessionId: parent, enabled: false, model: `llm:${provider}/${target}` })
    assert.ok(result.ok, JSON.stringify(result.error))
    return result.value
  }
  respond(req) {
    const tools = req.tools?.map(t => t.name) ?? []
    const previous = req.messages.filter(m => m.role === 'tool').at(-1)
    const last = JSON.stringify(previous?.content ?? []).slice(0, 1200)
    const envelope = JSON.stringify([req.systemPrompt,req.system,req.messages])
    const guidance = envelope.includes('The executor board is for the user')
    assert.equal(envelope.includes('Address the latest human intent first'),req.sessionId===parent,'conversation priority is Planner-only')
    if(req.sessionId===parent) {
      assert.ok(envelope.indexOf('Address the latest human intent first')<envelope.indexOf('Delegation is event-driven'))
      assert.ok(envelope.includes('report first') && envelope.includes('without a ritual acknowledgement'))
    }
    assert.equal(guidance,req.sessionId===parent,'progress guidance must reach the planner only')
    assert.ok(tools.includes('mem') && !tools.includes('context') && !tools.includes('orch_memory'))
    if (req.sessionId === parent) {
      if(this.plannerCalls===24 && req.messages.at(-1)?.source?.kind==='orch-execution') return say('Red stopped')
      // Additional wait/inspect steps leave the original scenario numbering intact.
      const prior=previous?.toolCallId
      if(prior==='work-2' && this.plannerCalls===3) {
        const incoming=req.messages.findLast(m=>m.role==='user')
        if(incoming.source?.kind!=='orch-execution') return say(JSON.stringify(incoming).includes('mid-flight')?'NOTED':'Pending')
        assert.ok(JSON.stringify(incoming).includes('HANDOFF_2'))
        this.plannerCalls++; this.acceptedTwo.resolve();return say('CHECKED_3')
      }
      if(prior==='work-0') {
        assert.ok(last.includes('running') && !last.includes('HANDOFF_'),last)
        return call('collect-'+prior,'orch_wait',{mode:'all',timeout_ms:prior==='work-0'?10:10000})
      }
      if(prior==='collect-work-0') {
        assert.ok(JSON.parse(previous.content[0].text).timedOut,last)
        return call('inspect-one','orch_manage',{action:'list'})
      }
      if(prior==='inspect-one') {
        const one=JSON.parse(previous.content[0].text).executors[0]
        assert.ok(one.busy && one.progress.toolCalls===1 && one.progress.elapsed_ms>=0,last)
        assert.equal(one.progress.lastAction.phase,'succeeded');assert.ok(!last.includes(secret))
        return call('steer-one','orch_wait',{mode:'steer',task:'work-0',instruction:'STEER_ONCE'})
      }
      if(prior==='steer-one') {
        assert.equal(JSON.parse(previous.content[0].text).status,'queued',last)
        this.releaseOne.resolve()
        console.log('ORCH_ONE_SOFT_WAIT_OK')
        return call('rejoin-one','orch_wait',{mode:'any'})
      }
      if(prior==='red-job') {
        assert.ok(last.includes('running'),last)
        return call('interrupt-red','orch_wait',{mode:'target',executor:'Red',timeout_ms:10000})
      }
      if(prior==='interrupt-red') {
        const reply=JSON.parse(previous.content[0].text)
        assert.ok(reply.interrupted && !reply.timedOut && reply.running.includes('Red'),last)
        assert.equal(req.messages.filter(m=>m.source?.kind==='user' && JSON.stringify(m.content).includes('CHANGE_PRIORITY')).length,1)
        console.log('ORCH_LIVE_FOLLOWUP_INTERRUPTS_WAIT_OK')
        return call('wait-red-briefly','orch_wait',{mode:'target',executor:'Red',timeout_ms:10})
      }
      if(prior==='wait-red-briefly') {
        assert.ok(JSON.parse(previous.content[0].text).timedOut,last)
        console.log('ORCH_DISPATCH_AFTER_TIMEOUT_OK')
      }
      const n = this.plannerCalls++
      console.log('planner', n, tools.join(' '))
      assert.ok(tools.includes('orch_work'), 'missing planner tools')
      assert.equal(tools.includes('bash') || tools.includes('pwsh'), n >= 2, 'unexpected shell exposure for planner policy')
      assert.ok(!asText(req).includes(secret), 'the planner received raw shell evidence')
      if (n===29) return call('mixed-remove','orch_manage',{action:'remove',executor:'Sky'})
      if (n===30) {
        assert.equal(JSON.parse(previous.content[0].text).archived,true,last)
        return call('mixed-create','orch_manage',{action:'create',executors:['math_brain','arch_brain'].map(name=>({name,model:'llm:orch-smoke/executor-b'}))})
      }
      if (n===31) {assert.ok(last.includes('math_brain') && last.includes('arch_brain'),last);return say('updated')}
      if (n===22) return call('rename-blue','orch_manage',{action:'rename',executor:'Blue',new_name:'Sky'})
      if (n===23) {assert.ok(last.includes('Sky') && !previous.isError,last);return say('renamed')}
      if (n===24) return call('recycle-sky','orch_manage',{action:'remove',executor:'Sky'})
      if (n===25) {assert.equal(JSON.parse(previous.content[0].text).archived,true,last);return call('list-archive','orch_manage',{action:'list',archived:true})}
      if (n===26) {assert.equal(JSON.parse(previous.content[0].text).archived[0].name,'Sky');return say('retired')}
      if (n===27) return call('restore-sky','orch_manage',{action:'restore',executor:'Sky'})
      if (n===28) {assert.equal(JSON.parse(previous.content[0].text).archived,false,last);return say('restored')}
      if (n===20) return call('foreground-red','orch_work',{executor:'Red',instruction:'RED_CHECK'})
      if (n===21) {assert.ok(last.includes('running'),last);return say('Stopping early again')}
      if (n===16) return call('detached','orch_work',{executor:'Red',background:true,instruction:'BACKGROUND_CHECK'})
      if (n===17) {assert.ok(last.includes('running') && last.includes('background'),last);return say('Pending')}
      if (n===18) return call('cancel-red','orch_wait',{action:'cancel',task:'detached'})
      if (n===19) {assert.ok(JSON.parse(previous.content[0].text).cancelRequested && last.includes('aborted'),last);console.log('ORCH_TASK_CANCEL_OK');return say('Cancelled')}
      if (n===12) return call('unjoined','orch_work',{executor:'Blue',instruction:'JOIN_CHECK'})
      if (n===13) return say('Premature response')
      if (n===14) {
        const incoming=req.messages.at(-1)
        assert.ok(JSON.stringify(incoming).includes('[Orch join]') && JSON.stringify(incoming).includes('BLUE_DONE'))
        return call('check-poll','orch_wait',{mode:'poll'})
      }
      if (n===15) {assert.ok(last.includes('ready') && !last.includes('Blue'),last);this.acceptedBlue.resolve();return say('ACCEPTED')}
      if (n===6) return call('red-job','orch_work',{executor:'Red',instruction:'RED_CHECK'})
      if (n===7) { assert.ok(last.includes('running'),last); return call('blue-job','orch_work',{executor:'Blue',title:'回归验收',tags:[{text:'待验收',color:'amber'}],instruction:'BLUE_CHECK'}) }
      if (n===8) { assert.ok(last.includes('running'),last); return call('wait-any','orch_wait',{mode:'any'}) }
      if (n===9) { assert.ok(last.includes('BLUE_DONE') && last.includes('Red'),last); return call('wait-all','orch_wait',{mode:'all'}) }
      if (n===10) { assert.ok(last.includes('aborted') && !last.includes('BLUE_DONE'),last); return call('tag-board','orch_manage',{action:'tag',executors:[{name:'Red',tags:[{text:'Review',color:'amber'}]},{name:'Blue',tags:[{text:'3/5'}]}]}) }
      if (n===11) { assert.ok(last.includes('Review') && last.includes('3/5'),last);return say('PARALLEL_OK') }
      if (n === 4) return call('create','orch_manage',{action:'create',executors:[{name:'Red'},{name:'Blue'}]})
      if (n === 5) {
        assert.ok(last.includes('Red') && last.includes('Blue'),last)
        return say('TEAM_OK')
      }
      if (n % 2 === 0 && n < 4) return call(`work-${n}`, 'orch_work', { instruction: `Perform check ${n / 2 + 1}` })
      assert.ok(n === 1 || n === 3, `unexpected planner step: ${n}`)
      assert.ok(last.includes(`HANDOFF_${(n + 1) / 2}`), `missing handoff: ${last}`)
      return say(`CHECKED_${n}`)
    }
    if(this.kids.has(req.sessionId)) return say('BLUE_DONE')
    if(previous?.toolCallId==='shell-1') {
      assert.ok(!previous.isError && last.includes(secret))
      return call('task-note','mem',{action:'save',text:'TASK_NOTE_ONE'})
    }
    if(previous?.toolCallId==='shell-direct') {
      assert.ok(!previous.isError && last.includes('DIRECT_PROOF'))
      return call('direct-note','mem',{action:'save',text:'DIRECT_NOTE_PRIVATE'})
    }
    const n = this.executorCalls++
    console.log('executor', n, req.sessionId, tools.join(' '))
    assert.ok(req.sessionId && !req.sessionId.startsWith('orchestrator:executor:'), 'legacy executor')
    this.child ??= req.sessionId
    assert.equal(req.sessionId, this.child)
    if (n === 0) {
      const shell = tools.includes('bash') ? 'bash' : 'pwsh'
      assert.ok(tools.includes(shell))
      return call('shell-1', shell, { command: `echo ${secret}`, description: 'Echo a private test marker' })
    }
    if (n === 1) {
      assert.equal(JSON.parse(previous.content[0].text).scope,'task',last)
      assert.equal(req.messages.filter(m=>m.source?.kind==='orch-planner' && JSON.stringify(m.content).includes('STEER_ONCE')).length,1)
      console.log('ORCH_NATIVE_STEER_OK')
      return say('HANDOFF_1')
    }
    if (n === 2) {
      const msg = req.messages.filter(m=>m.role==='user').at(-1)
      assert.ok(JSON.stringify(msg).includes('DIRECT_SECRET'))
      assert.ok(!JSON.stringify(msg).includes('Planner:'))
      const shell = tools.includes('bash') ? 'bash' : 'pwsh'
      assert.ok(tools.includes(shell) && !tools.includes('orch_work'))
      return call('shell-direct',shell,{command:'echo DIRECT_PROOF',description:'direct user test'})
    }
    if (n === 3) {
      assert.equal(JSON.parse(previous.content[0].text).scope,'executor',last)
      return say('DIRECT_REPLY')
    }
    assert.equal(n, 4)
    assert.ok(asText(req).includes('DIRECT_REPLY'))
    assert.ok(asText(req).includes('HANDOFF_1') && req.messages.some(m => m.role === 'tool' && JSON.stringify(m.content).includes(secret)), 'executor did not retain prior work')
    assert.ok(asText(req).includes('Perform check 2'))
    return say('HANDOFF_2')
  }
  async *stream(req) {
    try {
      const branch=req.sessionId===this.branchId && !req.purpose
      if(branch) {
        const input=asText(req)
        assert.ok(input.includes('Independent Orch branch') && input.includes('Perform check 1') && !input.includes('DIRECT_SECRET'))
        this.seenBranch=true
      }
      if (!req.purpose && !branch) {
        const planner = req.sessionId === parent
        const n = planner ? this.plannerCalls : this.executorCalls
        if (planner && n===9) {
          const stopped=await this.host.rpc('orch/chat',{sessionId:parent,childId:this.red,action:'stop'})
          assert.ok(stopped.ok,JSON.stringify(stopped.error))
        }
        const red=asText(req).includes('RED_CHECK')
        if(!planner && n===4) await this.releaseTwo.promise
        if(!planner && asText(req).includes('JOIN_CHECK')) await this.releaseBlue.promise
        if (!planner && n>=5) {
          assert.ok(!asText(req).includes('DIRECT_SECRET') && !asText(req).includes('HANDOFF_1'))
          assert.ok(!req.tools.some(t=>t.name.startsWith('orch_')))
          this.kids.set(req.sessionId,red?'Red':'Blue')
          if (red) this.red=req.sessionId
          if(this.kids.size===2)this.started.resolve()
          await this.started.promise
          if (red) { if(!req.signal.aborted)await new Promise(r=>req.signal.addEventListener('abort',r,{once:true}));return }
        }
        const prior=planner && req.messages.findLast(m=>m.role==='tool')?.toolCallId
        if(!planner && n===1) {this.shellComplete.resolve();await this.releaseOne.promise}
        if(prior==='collect-work-0') await this.shellComplete.promise
        const switching=prior==='work-0' || prior==='collect-work-0'
        const expected = !planner && n>=5 ? 'executor-b' : planner ? (switching ? req.model : n === 1 ? 'planner-b' : model) : (n === 1 ? 'executor-b' : model)
        assert.equal(req.model, expected)
        assert.equal(this.ctx.sessions.get(req.sessionId).requestHeader().config.model, expected)
        if (!planner && n === 0) {
          // In-flight: selecting either role leaves the current request and the other role intact.
          const p = await this.select('planner', 'planner-b')
          assert.equal(p.executorRoute.model, model)
          const e = await this.select('executor', 'executor-b')
          assert.equal(e.planner.model, 'planner-b')
          assert.equal(e.executorSwitch, 'step')
          assert.equal(req.model, model)
        }
      }
      const block = branch ? say('NEW_BRANCH_ONLY') : req.purpose ? say('test') : this.respond(req)
      yield { type: 'block-start', index: 0, blockType: block.type }
      yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text }
        : { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'usage', usage: { inputTokens: 800, outputTokens: 20 } }
      yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } }
    } catch (error) { this.failures.push(error); throw error }
  }
}
// Isolated real DSH step loop, synthetic long history, no network traffic.
const remote='antigravity-acp', api='orch-test-api'
class Pressure extends LlmAdapter {
  requests=[]
  async listModels(){return [await this.resolveModel(remote,'test'),await this.resolveModel(api,'test')]}
  small=[]
  async resolveModel(provider,id){return {provider,id,name:id,context:{contextWindow:provider===api?32768:131072},defaultMaxTokens:4096}}
  async *stream(req){
    this.requests.push([req.provider,req.purpose ?? 'chat'])
    let block=say('ok')
    if(req.provider===api){
      this.small.push(asText(req))
      if(this.small.length===1)block=call('page-archive','mem',{action:'search',query:'length test 0'})
      if(this.small.length===2)block=call('save-memory','mem',{action:'save',text:'recorded objective from event zero'})
    }
    yield {type:'block-start',index:0,blockType:block.type}
    yield block.type==='text'?{type:'text-delta',index:0,text:block.text}:{type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:block.arguments}
    yield {type:'block-end',index:0,block}
    yield {type:'finish',reason:{kind:block.type==='text'?'stop':'tool-calls'}}
  }
}
async function pressureTest(ctx,adapter){
  const {agent}=await ctx.agents.create({sessionId:'session-orch-pressure',meta:{cwd:process.cwd(),agentPreset:'orchestrator'},agentOptions:{provider:remote,model:'test'},setup:async c=>{await ctx.agentPresets.mount(c,'orchestrator')}})
  await agent.whenIdle()
  const turn=async text=>{agent.followup(createUserMessage({content:[say(text)],source:{kind:'user'}}));await agent.whenIdle()}
  for(let n=0;n<5;n++) await turn('length test '+n+' '+('abcdef ghijkl mnopqr '.repeat(4000)))
  assert.equal(adapter.requests.filter(([p,k])=>p===remote && k==='chat').length,5,JSON.stringify(adapter.requests))
  assert.ok(!adapter.requests.some(([,k])=>k==='compaction'))
  agent.model.select({provider:api,model:'test'})
  await turn('switch out')
  assert.ok(!adapter.requests.some(([,k])=>k==='compaction'),JSON.stringify(adapter.requests))
  assert.equal(adapter.small.length,3,JSON.stringify(adapter.requests))
  assert.ok(adapter.small.every(s=>s.length<87000 && s.includes('Orch working set') && s.includes('switch out')),JSON.stringify(adapter.small.map(s=>s.length)))
  assert.ok(!adapter.small[0].includes('length test 0') && adapter.small[1].includes('abcdef ghijkl mnopqr'))
  // Save is append-only, and does not itself invalidate the warm prefix.
  assert.ok(adapter.small[2].includes('recorded objective') && adapter.small[2].includes('saved'))
  assert.equal(adapter.host.context.scope(agent.id,'planner').execute({action:'memory'}).note,'recorded objective from event zero')
  agent.model.select({provider:remote,model:'test'})
  await turn('brief detour')
  agent.model.select({provider:api,model:'test'})
  await turn('restore after switch')
  assert.ok(adapter.small[3].includes('Prior working note') && adapter.small[3].includes('recorded objective'))
  console.log('ORCH_SMALL_WINDOW_RECOVERY_OK')
  assert.deepEqual(adapter.requests.at(-1),[api,'chat'])
  agent.model.select({provider:remote,model:'test'})
  await turn('switch back')
  assert.deepEqual(adapter.requests.at(-1),[remote,'chat'])
  assert.ok(!adapter.requests.some(([p,k])=>p===remote && k==='compaction'))
  const {registerMemTool}=await import('../../src/orch-mem.js')
  const childId='session-orch-pressure-child'
  const setup=async c=>{c.tools.restrict({allow:[]});registerMemTool(c,adapter.host,'executor')}
  const child=await ctx.agents.create({sessionId:childId,meta:{parentSession:agent.id,origin:'subagent',delegationDepth:1,cwd:process.cwd()},agentOptions:{provider:remote,model:'test'},setup})
  adapter.host.executorSessions.add(childId)
  adapter.host.taskSessions.add(childId)
  try {
    const index=adapter.requests.length
    for(let n=0;n<5;n++) {
      child.agent.followup(createUserMessage({content:[say('child '+n+' '+('abcdef ghijkl mnopqr '.repeat(4000)))],source:{kind:'user'}}))
      await child.agent.whenIdle()
    }
    assert.deepEqual(adapter.requests.slice(index),Array.from({length:5},()=>[remote,'chat']))
    child.agent.model.select({provider:api,model:'test'})
    child.agent.followup(createUserMessage({content:[say('child switch out')],source:{kind:'orch-planner'}}))
    await child.agent.whenIdle()
    assert.equal(adapter.small.length,5)
    assert.ok(adapter.small[4].includes('Orch working set') && adapter.small[4].includes('child switch out'))
    assert.ok(!adapter.small[4].includes('recorded objective'))
    assert.ok(!adapter.requests.some(([,k])=>k==='compaction'))
    console.log('ORCH_CHILD_SMALL_WINDOW_OK')
    await child.dispose()
    adapter.host.context.disposeSession(childId)
    for(const n of [1,2]) {
      const handle=await ctx.agents.resume({resumeSessionId:childId,agentOptions:{provider:api,model:'test'},setup})
      try {
        const before=JSON.parse(adapter.small.at(-1))
        const label='next delegation '+n
        handle.agent.followup(createUserMessage({content:[say(label)],source:{kind:'orch-planner'}}))
        await handle.agent.whenIdle()
        const after=JSON.parse(adapter.small.at(-1))
        assert.ok(JSON.stringify(after).includes(label))
        assert.ok(JSON.stringify(after.slice(0,before.length))===JSON.stringify(before),'executor prefix changed after resume '+n)
      } finally {await handle.dispose()}
    }
    console.log('ORCH_RESUME_PREFIX_OK')
  } finally {adapter.host.executorSessions.delete(childId);adapter.host.taskSessions.delete(childId)}
  console.log('ORCH_ACP_PRESSURE_OK')
}
async function run(ctx, adapter) {
  await ctx.get('loader')?.await()
  adapter.ctx = ctx
  adapter.host = ctx.get('dshOrchMode')
  assert.ok(adapter.host, 'Orch host did not mount')
  const { agent } = await ctx.agents.create({ sessionId: parent, meta: { cwd: process.cwd(), agentPreset: 'orchestrator' },
    agentOptions: { provider, model }, setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, 'orchestrator') } })
  await agent.whenIdle()
  for (const turn of [1, 2]) {
    if (turn === 2) {
      const p = await adapter.select('planner', model)
      assert.equal(p.executorRoute.model, 'executor-b')
      await adapter.select('executor', model)
      const direct = {sessionId:parent,childId:adapter.child,action:'send',text:'DIRECT_SECRET'}
      const rpc = args=>adapter.host.rpc('orch/chat',args)
      assert.equal((await rpc({...direct,childId:'wrong'})).ok,false)
      const readBoard=async()=> (await adapter.host.rpc('orch/board',{sessionId:parent})).value.executors[0]
      const priorRun=await readBoard()
      assert.ok(priorRun.finishedAt)
      const sent=await rpc(direct)
      assert.ok(sent.ok,JSON.stringify(sent))
      assert.equal((await rpc(direct)).error.code,'orch-busy')
      await adapter.host.whenDetachedIdle(parent)
      if(adapter.failures.length) throw adapter.failures[0]
      assert.equal(adapter.executorCalls,4)
      const page = await rpc({...direct,action:'history'})
      assert.ok(page.ok,JSON.stringify(page.error))
      assert.ok(page.value.messages.some(m=>m.role==='planner' && m.text.includes('Perform check 1')),JSON.stringify(page.value))
      assert.ok(page.value.messages.some(m=>m.role==='user' && m.text==='DIRECT_SECRET'))
      assert.ok(page.value.messages.some(m=>m.role==='assistant' && m.text==='DIRECT_REPLY'))
      assert.equal((await readBoard()).finishedAt,priorRun.finishedAt,'direct chat must not overwrite last delegation')
      console.log('ORCH_DIRECT_OK')
      const changed = await ctx.get('dshOrchMode').rpc('orch/policy', { sessionId: parent, scope: 'session', mode: 'full' })
      assert.ok(changed.ok, JSON.stringify(changed.error))
    }
    agent.followup(createUserMessage({ content: [say(`Test turn ${turn}`)], source: { kind: 'user' } }))
    await agent.whenIdle()
    if (adapter.failures.length) throw adapter.failures[0]
    if(turn===2) {
      assert.equal(adapter.plannerCalls,3);assert.equal(agent.status,'idle')
      assert.equal((await adapter.host.wait(agent,'poll')).running.length,1)
      agent.followup(createUserMessage({content:[say('mid-flight')],source:{kind:'user'}}))
      await agent.whenIdle()
      assert.ok(JSON.stringify(agent.session.deriveMessages()).includes('NOTED'))
      adapter.releaseTwo.resolve();await adapter.acceptedTwo.promise;await agent.whenIdle()
      assert.deepEqual((await adapter.host.wait(agent,'poll')).ready,[])
      console.log('ORCH_SINGLE_IDLE_INTERRUPT_WAKE_OK')
    }
    assert.equal(adapter.plannerCalls, turn * 2)
    assert.equal(adapter.executorCalls, turn === 1 ? 2 : 5)
    assert.equal(ctx.agentPresets.presetForSession(agent.session), 'orchestrator')
    assert.ok(!JSON.stringify(agent.session.deriveMessages()).includes(secret))
  }
  const mem=agent.ctx.tools.get('mem',agent)
  const recall=(args)=>mem.execute({executor:'默认',...args},{agent})
  assert.equal((await recall({action:'load'})).note,'TASK_NOTE_ONE')
  assert.equal((await recall({action:'save',text:'attempt'})).ok,false)
  const recent=await recall({action:'recent'})
  assert.ok(recent.ok && !JSON.stringify(recent).includes(secret),JSON.stringify(recent))
  const ref=recent.entries.find(e=>['bash','pwsh'].includes(e.tool) && e.ref)?.ref
  assert.ok(ref,JSON.stringify(recent));assert.ok(JSON.stringify(await recall({action:'read',ref})).includes(secret))
  assert.deepEqual((await recall({action:'search',query:'DIRECT_'})).entries,[])
  console.log('ORCH_MEM_TASK_PRIVACY_OK')
  const activity = await ctx.get('dshOrchMode').rpc('orch/activity', { sessionId: parent, callId: 'work-0', after: 0 })
  assert.ok(activity.ok, JSON.stringify(activity.error))
  const { events } = activity.value
  const shell = events.filter(e => e.kind === 'action' && ['bash', 'pwsh'].includes(e.tool))
  assert.deepEqual(shell.map(e => e.phase), ['started', 'succeeded'])
  assert.equal(shell[1].output.trim(), secret)
  assert.ok(events.some(e => e.kind === 'meter' && e.tokens === 2460 && e.contextTokens === 800 && e.contextWindow === 65536))
  assert.deepEqual(events.filter(e => e.kind === 'route').map(e => e.model), [model, 'executor-b'])
  assert.equal(events.at(-1).childId,adapter.child)
  assert.ok(!JSON.stringify(agent.session.deriveMessages()).includes('DIRECT_SECRET'))
  assert.equal(events.at(-1).model, 'executor-b')
  console.log('ORCH_NATIVE_SWITCH_OK')
  assert.equal(events.at(-1).status, 'completed')
  console.log('ACTIVITY_OK', shell[1].tool, '2460 tokens')
  agent.followup(createUserMessage({content:[say('再加两个执行者，名字 Red 和 Blue')],source:{kind:'user'}}))
  await agent.whenIdle()
  if (adapter.failures.length) throw adapter.failures[0]
  const rpc = (action,params={})=>adapter.host.rpc('orch/team',{sessionId:parent,action,...params})
  const changed=await rpc('select',{executor:'Blue',model:'llm:orch-smoke/executor-b'})
  assert.ok(changed.ok,JSON.stringify(changed.error))
  assert.deepEqual(changed.value.executors.map(e=>e.model),[model,model,'executor-b'])
  assert.equal(changed.value.executors[0].childId,adapter.child)
  assert.equal((await rpc('rename',{executor:'Blue',name:'Red'})).ok,false)
  assert.equal((await rpc('remove',{executor:'main'})).ok,false)
  console.log('ORCH_ROSTER_OK')
  const originalWait=adapter.host.wait
  const change=createUserMessage({content:[say('CHANGE_PRIORITY')],source:{kind:'user'}})
  adapter.host.wait=function(...args){
    const waiting=originalWait.apply(this,args)
    if(args[3]==='interrupt-red') setImmediate(()=>agent.followup(change))
    return waiting
  }
  agent.followup(createUserMessage({content:[say('请并行验证两个会话')],source:{kind:'user'}}))
  await agent.whenIdle()
  adapter.host.wait=originalWait
  const eventsAfter=[]
  for(let i=0;i<agent.session.seq;i++)eventsAfter.push(agent.session.eventAt(i))
  const changedAt=eventsAfter.findIndex(e=>e.type==='user/message' && e.data.id===change.id)
  const waitingAt=eventsAfter.findIndex(e=>e.type==='tool/call' && e.data.callId==='interrupt-red')
  assert.ok(waitingAt>=0 && changedAt>waitingAt && !eventsAfter.slice(waitingAt,changedAt).some(e=>e.type==='turn/end'))
  assert.equal(eventsAfter.filter(e=>e.type==='user/message' && e.data.id===change.id).length,1)
  if (adapter.failures.length) throw adapter.failures[0]
  assert.equal(adapter.kids.size,2);assert.equal(adapter.plannerCalls,12)
  const board=await adapter.host.rpc('orch/board',{sessionId:parent})
  assert.ok(board.ok && board.value.enabled)
  const [,red,blue]=board.value.executors
  assert.equal(red.status,'aborted');assert.equal(blue.status,'completed')
  assert.equal(red.tags[0].text,'Review');assert.equal(blue.tags[0].text,'3/5')
  assert.ok(!JSON.stringify(board.value).includes('BLUE_DONE'))
  assert.equal(blue.task,'回归验收')
  const timeline=await adapter.host.rpc('orch/board',{sessionId:parent,action:'timeline',executor:blue.id})
  assert.deepEqual(timeline.value.items.map(item=>item.kind),['change','finish','start'])
  assert.ok(timeline.value.items.every(item=>item.task==='回归验收'))
  assert.deepEqual(timeline.value.items.at(-1).tags,[{text:'待验收',color:'amber'}])
  console.log('ORCH_INLINE_BOARD_OK')
  assert.ok(!JSON.stringify(timeline).includes('BLUE_CHECK'))
  console.log('ORCH_TIMELINE_OK')
  console.log('ORCH_BOARD_OK')
  await ctx.get('sessions').flush(agent.session)
  const data=await ctx.get('sessionData').open(parent,{mode:'read'})
  async function branch(at,id) {
    const seed=await data.fork(id,{at,meta:{agentPreset:'orchestrator'}})
    await seed.flush();await seed.close()
    const fork=await ctx.agents.resume({resumeSessionId:id,agentOptions:{provider,model},setup:async scope=>{await ctx.agentPresets.mount(scope,'orchestrator')}})
    await fork.agent.whenIdle()
    await Promise.all([adapter.host.ensureBranch(fork.agent.session),adapter.host.ensureBranch(fork.agent.session)])
    const b=await adapter.host.rpc('orch/board',{sessionId:id})
    assert.ok(b.ok,JSON.stringify(b.error))
    return b.value.executors
  }
  const ev=await data.readEvents()
  const early=await branch(ev.find(e=>e.type==='turn/end').seq,'session-early')
  assert.equal(early.length,1);assert.ok(early[0].childId && early[0].childId!==adapter.child)
  const earlyData=await ctx.get('sessionData').open(early[0].childId,{mode:'read'})
  assert.equal(earlyData.header.parentSession,'session-early')
  assert.equal(adapter.host.context.scope(early[0].childId,'task').execute({action:'memory'}).note,'TASK_NOTE_ONE')
  const oldLog=JSON.stringify(await earlyData.readEvents())
  assert.ok(oldLog.includes('Perform check 1') && !oldLog.includes('DIRECT_SECRET'))
  const copied=await branch(ev.findLast(e=>e.type==='turn/end').seq,'session-branch')
  assert.deepEqual(copied.map(m=>m.name),board.value.executors.map(m=>m.name))
  assert.ok(copied.every(m=>!m.busy && !m.unread && m.childId && !board.value.executors.some(s=>s.childId===m.childId)))
  assert.equal(copied[2].tags[0].text,'3/5');assert.equal(copied[2].task,'回归验收');assert.equal(copied[2].model,'executor-b')
  assert.equal((await adapter.host.rpc('orch/chat',{action:'history',sessionId:'session-branch',childId:adapter.child})).ok,false)
  const branchCard=await adapter.host.rpc('orch/activity',{sessionId:'session-branch',callId:'red-job',summary:true})
  assert.equal(branchCard.value.events.at(-1).childId,copied[1].childId)
  assert.equal((await adapter.host.rpc('orch/board',{sessionId:'session-branch',action:'timeline',executor:copied[2].id})).value.items.length,3)
  adapter.branchId=early[0].childId
  const chat=action=>adapter.host.rpc('orch/chat',{sessionId:'session-early',action,childId:adapter.branchId,text:'resume branch'})
  assert.ok((await chat('history')).value.messages.some(m=>m.text.includes('Perform check 1')))
  assert.ok((await chat('open')).ok)
  assert.ok((await chat('send')).ok)
  await adapter.host.whenDetachedIdle('session-early')
  if(adapter.failures.length) throw adapter.failures[0]
  assert.ok(adapter.seenBranch)
  assert.ok((await chat('history')).value.messages.some(m=>m.text==='NEW_BRANCH_ONLY'))
  assert.ok(!JSON.stringify(await adapter.host.rpc('orch/chat',{sessionId:parent,childId:adapter.child,action:'history'})).includes('NEW_BRANCH_ONLY'))
  if(process.env.ORCH_TEST_ACP) {
    const {forkRegistry,forkHistory}=await import(process.env.ORCH_TEST_ACP)
    const registry=forkRegistry(remote)
    const remove=ctx.tools.include(registry)
    try {
      const id='session-acp-standalone'
      const seed=await data.fork(id,{at:ev.find(e=>e.type==='turn/end').seq})
      await seed.flush();await seed.close()
      const {agent:standalone}=await ctx.agents.resume({resumeSessionId:id,agentOptions:{provider:remote,model:'test'}})
      standalone.model.select({provider:remote,model:'test'})
      const tool=standalone.ctx.tools.get('acp_fork_history',standalone)
      assert.ok(tool,'ACP history absent in the DSH tool registry')
      const page=await tool.execute({},{agent:standalone})
      assert.ok(page.messages.some(m=>m.text==='Test turn 1'))
      assert.ok(!JSON.stringify(page).includes('Test turn 2'))
      const child=await forkHistory({header:earlyData.header,inheritedEventCount:earlyData.inheritedEventCount,readEvents:(a,b)=>earlyData.readEvents(a,b)})
      assert.ok(child.rows.some(r=>r.text.includes('Perform check 1')))
      standalone.model.select({provider,model});assert.ok(!standalone.ctx.tools.get('acp_fork_history',standalone))
      console.log('ACP_STANDALONE_AND_ORCH_FORK_OK')
    } finally {remove()}
  }
  console.log('ORCH_FORK_OK')
  const redCard=await adapter.host.rpc('orch/activity',{sessionId:parent,callId:'red-job',summary:true})
  assert.equal(redCard.value.events.at(-1).executorName,'Red')
  assert.equal(redCard.value.events.at(-1).childId,adapter.red)
  console.log('ORCH_PARALLEL_STOP_OK')
  agent.followup(createUserMessage({content:[say('Verify early close')],source:{kind:'user'}}))
  await agent.whenIdle()
  if (adapter.failures.length) throw adapter.failures[0]
  assert.equal(adapter.plannerCalls,14);assert.equal(agent.status,'idle')
  adapter.releaseBlue.resolve();await adapter.acceptedBlue.promise;await agent.whenIdle()
  assert.equal(adapter.plannerCalls,16)
  console.log('ORCH_JOIN_OK')
  agent.followup(createUserMessage({content:[say('请在后台运行 Red 的验证')],source:{kind:'user'}}))
  await agent.whenIdle()
  if (adapter.failures.length) throw adapter.failures[0]
  assert.equal(adapter.plannerCalls,18)
  assert.deepEqual((await adapter.host.wait(agent,'poll')).running,['Red'])
  agent.followup(createUserMessage({content:[say('取消 Red')],source:{kind:'user'}}))
  await agent.whenIdle()
  if (adapter.failures.length) throw adapter.failures[0]
  assert.equal(adapter.plannerCalls,20)
  console.log('ORCH_BACKGROUND_CANCEL_OK')
  const stopping=adapter.host.stopping
  adapter.host.stopping=payload=>{
    const blocked=stopping(payload)
    if (payload.agent===agent) queueMicrotask(()=>agent.cancel({kind:'user'},{keepInbox:true}))
    return blocked
  }
  agent.followup(createUserMessage({content:[say('Interrupt during join')],source:{kind:'user'}}))
  await agent.whenIdle()
  if (adapter.failures.length) throw adapter.failures[0]
  assert.equal(adapter.plannerCalls,22)
  const stopped=await adapter.host.wait(agent,'target',AbortSignal.timeout(3000),'check-stop','Red')
  assert.equal(stopped.results[0].status,'aborted')
  console.log('ORCH_JOIN_STOP_OK')
  adapter.host.stopping=stopping
  const editRoster=async text=>{
    agent.followup(createUserMessage({content:[say(text)],source:{kind:'user'}}))
    await agent.whenIdle()
    if(adapter.failures.length) throw adapter.failures[0]
    return (await adapter.host.rpc('orch/board',{sessionId:parent})).value.executors
  }
  assert.equal((await editRoster('把执行者 Blue 改名为 Sky')).find(m=>m.name==='Sky').childId,blue.childId)
  assert.equal((await editRoster('回收执行者 Sky')).length,2)
  const restored=(await editRoster('恢复执行者 Sky')).find(m=>m.name==='Sky')
  assert.equal(restored.id,blue.id);assert.equal(restored.childId,blue.childId)
  assert.equal(restored.model,blue.model);assert.deepEqual(restored.tags,blue.tags)
  assert.equal((await adapter.host.manage(agent,{action:'list',archived:true})).archived.length,0)
  console.log('ORCH_RECYCLE_RESTORE_OK')
  const updated=await editRoster('按刚才的方案，回收执行者 Sky。创建两个执行者 math_brain 和 arch_brain，都用 executor-b。')
  assert.ok(!updated.some(m=>m.name==='Sky'))
  assert.deepEqual(updated.slice(-2).map(m=>[m.name,m.model]),[['math_brain','executor-b'],['arch_brain','executor-b']])
  console.log('ORCH_MIXED_ROSTER_OK')
  await ctx.sessions.flush(agent.session)
  console.log('ORCH_NATIVE_TWO_TURNS_OK')
}
export function apply(ctx) {
  assert.equal(process.env.ORCH_SMOKE, '1')
  const exit = ctx.get('appExit')
  const adapter = new Mock()
  ctx.llm.registerAdapter([provider], adapter)
  ctx.on('agent/error', ({ error }) => console.error('agent/error', error))
  const pressure=new Pressure()
  Object.defineProperty(pressure,'host',{get:()=>adapter.host})
  ctx.llm.registerAdapter([remote,api],pressure)
  void run(ctx, adapter).then(()=>pressureTest(ctx,pressure)).then(() => exit(0), error => { console.error(error); exit(1) })
}
