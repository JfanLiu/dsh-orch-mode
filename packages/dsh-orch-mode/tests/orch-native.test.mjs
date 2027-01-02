import test from 'node:test'
import assert from 'node:assert/strict'
import { shellFor, readToolsFor, runNativeExecutor } from '../src/orch-native.js'

function fixture() {
  const control = new AbortController(), definition = { name: 'bash' }
  const calls = []
  const registry = {
    get: name => name === 'bash' ? definition : undefined,
    async execute(input) {
      calls.push(input)
      return { results: [{ callId: input.calls[0].id, result: {
        content: [{type:'text',text:'nonzero exit'}], value: {kind:'foreground',exitCode:7},
      } }] }
    },
  }
  const agent = { id:'P', session:{header:{}}, ctx:{tools:registry,get:() => null} }
  const request = {agent, toolContext:{toolStep:{declares:d => d === definition}}, signal:control.signal, access:'workspace'}
  return {request, registry, calls, control}
}

test('shell requires a live declared tool; no direct spawn, stale fallback or readonly delegation', async () => {
  const {request, registry, calls} = fixture()
  assert.equal(shellFor({...request, access:'read-only'}), null)
  assert.equal(shellFor({...request, toolContext:{}}), null)
  const shell = shellFor(request)
  registry.get = () => ({name:'bash'})
  await assert.rejects(shell.execute({command:'echo test'}, {signal:request.signal}), /admission changed/)
  assert.equal(calls.length, 0)
})

test('nonzero shell exits are errors; same agent and tool step apply to execution', async () => {
  const {request, calls} = fixture()
  await assert.rejects(shellFor(request).execute({command:'exit 7'}, {signal:request.signal}), /nonzero exit/)
  assert.equal(calls[0].agent, request.agent)
  assert.equal(calls[0].toolStep, request.toolContext.toolStep)
  assert.deepEqual(JSON.parse(calls[0].calls[0].arguments), {command:'exit 7', description:'Executor shell'})
})

test('direct chat crosses both delegation limits; planner tasks still stop at each cap', async () => {
  for (const [direct, limits, expected] of [[true, {}, null], [false, {}, 'max_iterations'], [false, {maxToolCalls:2}, 'max_tool_calls']]) {
    const {request} = fixture()
    const host = {executorSessions:new Set(), context:{scope:()=>({})}}
    const session = {id:'C',header:{parentSession:'P'}}
    let onEvent, guard, cancelled = 0, seq = 0
    const emit = (type,data)=>onEvent(session,{type,data,seq:++seq})
    const scope = {tools:{register(){},restrict(){},guard(fn){guard=fn}},systemPrompt:{section(){}},on(_,fn){onEvent=fn}}
    const child = {session,model:{select(){}},followup(){},cancel(){cancelled++},async whenIdle(){
      for (let i=1;i<=130;i++) {
        emit('assistant/message',{message:{content:[]}})
        emit('tool/call',{name:'mem',callId:String(i)})
        if (guard({agent:child,name:'mem'})) break
        emit('tool/result',{message:{toolCallId:String(i)}})
      }
      await Promise.resolve()
      if (!cancelled) emit('assistant/message',{message:{content:[{type:'text',text:'done'}]}})
      emit('turn/end',{reason:{kind:cancelled?'aborted':'completed'}})
    }}
    const agents = {async resume(opts){await opts.setup(scope,child);return {agent:child,dispose(){}}}}
    const result = await runNativeExecutor({...request,ctx:{agents,dshOrchMode:host},direct,limits,
      context:()=>({}),instruction:'test',store:{getChild:()=>session.id,record(){}}})
    assert.equal(result.status,expected?'limited':'completed')
    assert.equal(result.limitReason,expected??undefined)
    assert.equal(cancelled,expected?1:0)
    assert.equal(result.toolCalls,direct?130:limits.maxToolCalls?3:100)
  }
})

test('default planner delegation budget is 100 iterations and 120 tool calls', async () => {
  for (const [callsPerTurn, reason, iterations, toolCalls] of [
    [1, 'max_iterations', 100, 100],
    [2, 'max_tool_calls', 61, 121],
  ]) {
    const {request} = fixture()
    const host = {executorSessions:new Set(), context:{scope:()=>({})}}
    const session = {id:'C',header:{parentSession:'P'}}
    let onEvent, guard, cancelled = 0, seq = 0, call = 0
    const emit = (type,data)=>onEvent(session,{type,data,seq:++seq})
    const scope = {tools:{register(){},restrict(){},guard(fn){guard=fn}},systemPrompt:{section(){}},on(_,fn){onEvent=fn}}
    const child = {session,model:{select(){}},followup(){},cancel(){cancelled++},async whenIdle(){
      outer: for (let i=1;i<=130;i++) {
        emit('assistant/message',{message:{content:[]}})
        for (let j=0;j<callsPerTurn;j++) {
          emit('tool/call',{name:'mem',callId:String(++call)})
          if (guard({agent:child,name:'mem'})) break outer
          emit('tool/result',{message:{toolCallId:String(call)}})
        }
      }
      await Promise.resolve()
      if (!cancelled) emit('assistant/message',{message:{content:[{type:'text',text:'done'}]}})
      emit('turn/end',{reason:{kind:cancelled?'aborted':'completed'}})
    }}
    const agents = {async resume(opts){await opts.setup(scope,child);return {agent:child,dispose(){}}}}
    const result = await runNativeExecutor({...request,ctx:{agents,dshOrchMode:host},limits:{},
      context:()=>({}),instruction:'test',store:{getChild:()=>session.id,record(){}}})
    assert.equal(result.status,'limited')
    assert.equal(result.limitReason,reason)
    assert.equal(result.iterations,iterations)
    assert.equal(result.toolCalls,toolCalls)
    assert.equal(cancelled,1)
  }
})

test('a mismatched persisted child is rejected before submitting a brief', async () => {
  const {request} = fixture()
  const host = {executorSessions:new Set()}
  const agents = {resume:opts => opts.setup({}, {session:{header:{parentSession:'someone-else'}}})}
  await assert.rejects(runNativeExecutor({...request,ctx:{dshOrchMode:host,agents},store:{getChild:()=>'C'}}), /parent mismatch/)
  assert.equal(host.executorSessions.size,0)
})

test('cancellation stops the native child and releases the handle and role marker', async () => {
  const {request, control} = fixture()
  const host = {executorSessions:new Set()}
  const states = []
  const agent = {model:{select() {}}, followup() { control.abort() }, whenIdle:async()=>{}, cancel(cause) {states.push(cause.kind)}}
  const agents = {create:async({sessionId,meta})=>{
    agent.session={header:{...meta,id:sessionId},seq:0,append(type,data){assert.equal(type,'subagent/descriptor');assert.equal(data.provider,'dsh-orch-mode')}}
    return {agent,dispose:async()=>states.push('disposed')}
  }}
  await assert.rejects(runNativeExecutor({...request, ctx:{dshOrchMode:host,agents},store:{getChild:()=>null,setChild:()=>{}},context:()=>({text:''})}), {name:'AbortError'})
  assert.deepEqual(states,['user','disposed'])
  assert.equal(host.executorSessions.size,0)
})

test('readToolsFor proxies parent read/glob/grep/read_image as concurrency-safe and preserves image blocks', async () => {
  const control = new AbortController()
  const defs = new Map([
    ['read', { name: 'read', description: 'Read file', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }],
    ['glob', { name: 'glob', description: 'Glob files', parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] } }],
    ['grep', { name: 'grep', description: 'Grep files', parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] } }],
    ['read_image', { name: 'read_image', description: 'Read image', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }],
  ])
  const calls = []
  const registry = {
    get: name => defs.get(name),
    async execute(input) {
      calls.push(input)
      const call = input.calls[0]
      if (call.name === 'read_image') {
        return {
          results: [{
            callId: call.id,
            result: {
              content: [
                { type: 'text', text: '<path>/tmp/chart.png</path>\n<type>image</type>\n<content>image/png</content>' },
                { type: 'image', attachment: { attachmentId: 'att-1', mediaType: 'image/png' } },
              ],
            },
          }],
        }
      }
      return { results: [{ callId: call.id, result: { content: [{ type: 'text', text: `ok:${call.name}` }] } }] }
    },
  }
  const agent = { id: 'P', session: { header: {} }, ctx: { tools: registry, get: () => null } }
  const request = { agent, toolContext: { toolStep: { declares: d => defs.has(d?.name) } }, signal: control.signal, access: 'read-only' }

  const tools = readToolsFor(request)
  assert.deepEqual(tools.map(t => t.name), ['read', 'glob', 'grep', 'read_image'])
  for (const t of tools) assert.equal(t.isConcurrencySafe(), true)

  // Parallel batch execution + image block preservation
  const imgTool = tools.find(t => t.name === 'read_image')
  const readTool = tools.find(t => t.name === 'read')
  const [imgVal, readVal] = await Promise.all([
    imgTool.execute({ file_path: '/tmp/chart.png' }, { signal: control.signal }),
    readTool.execute({ file_path: '/tmp/a.txt' }, { signal: control.signal }),
  ])
  const renderedImg = imgTool.output.render({ file_path: '/tmp/chart.png' }, imgVal)
  assert.equal(renderedImg.length, 2)
  assert.equal(renderedImg[1].type, 'image')
  assert.equal(renderedImg[1].attachment.attachmentId, 'att-1')
  assert.equal(readTool.output.render({}, readVal)[0].text, 'ok:read')
  assert.equal(calls.every(c => c.maxParallelToolCalls === 8), true)

  // Admission change revokes execution cleanly
  defs.set('read_image', { name: 'read_image' })
  await assert.rejects(imgTool.execute({ file_path: '/tmp/chart.png' }, { signal: control.signal }), /admission changed/)
})

test('readToolsFor rescues read_image for vision executor when text-only planner refuses, enforcing workspace bounds and image validation', async () => {
  const control = new AbortController()
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
  const def = { name: 'read_image', description: 'Read image', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }
  const savedCalls = []
  const registry = {
    get: name => name === 'read_image' ? def : undefined,
    async execute(input) {
      return {
        results: [{
          callId: input.calls[0].id,
          result: {
            isError: true,
            error: { code: 'MODEL_DOES_NOT_SUPPORT_IMAGES' },
            content: [{ type: 'text', text: 'cannot read image: model planner-text does not declare image input' }],
          },
        }],
      }
    },
  }
  const services = new Map([
    ['llm', { async resolveModelInfo(_p, model) { return { inputModalities: model === 'vision-exec' ? ['text', 'image'] : ['text'] } } }],
    ['sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: '/ws' }) }],
    ['workingDirectory', { get: () => '/ws' }],
    ['fs', {
      async resolve(p, { cwd } = {}) { return p.startsWith('/') ? p : (cwd ?? '/ws') + '/' + p },
      contains: (root, target) => target === root || target.startsWith(root + '/'),
      async readBytes(target) { return target.endsWith('bad.png') ? Buffer.from('not-an-image-at-all') : pngBytes },
    }],
    ['attachments', {
      imageLimits: { maxImageBytes: 1024 * 1024, maxMessageImageBytes: 1024 * 1024, mediaTypes: ['image/png', 'image/jpeg'] },
      async saveImage(input) {
        savedCalls.push(input)
        return { attachmentId: 'att-rescued', mediaType: input.mediaType, width: 64, height: 64 }
      },
    }],
  ])
  const ctx = { tools: registry, get: k => services.get(k) ?? null }
  const agent = { id: 'P', session: { header: { cwd: '/ws' } }, ctx }
  const child = { session: { requestHeader: () => ({ config: { provider: 'antigravity-acp', model: 'vision-exec' } }) } }
  const request = { agent, ctx, provider: 'antigravity-acp', model: 'vision-exec', toolContext: { toolStep: { declares: d => d === def } }, signal: control.signal, access: 'read-only' }

  const imgTool = readToolsFor(request, child).find(t => t.name === 'read_image')
  const val = await imgTool.execute({ file_path: 'charts/a.png' }, { signal: control.signal })
  const rendered = imgTool.output.render({ file_path: 'charts/a.png' }, val)
  assert.equal(rendered.length, 2)
  assert.equal(rendered[1].type, 'image')
  assert.equal(rendered[1].attachment.attachmentId, 'att-rescued')
  assert.equal(savedCalls.length, 1)
  assert.equal(savedCalls[0].mediaType, 'image/png')

  // Outside workspace must be rejected under non-danger-full-access policy
  await assert.rejects(
    imgTool.execute({ file_path: '/etc/secret.png' }, { signal: control.signal }),
    /outside the session workspace/i,
  )
  // Unsupported extension & bad magic bytes must be rejected
  await assert.rejects(
    imgTool.execute({ file_path: 'notes.txt' }, { signal: control.signal }),
    /not declare a supported image format/i,
  )
  await assert.rejects(
    imgTool.execute({ file_path: 'bad.png' }, { signal: control.signal }),
    /not a supported image format/i,
  )
})

test('readToolsFor rejects read_image when vision planner delegates to a text-only executor', async () => {
  const control = new AbortController()
  const def = { name: 'read_image', description: 'Read image', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }
  let parentCalls = 0
  const registry = {
    get: name => name === 'read_image' ? def : undefined,
    async execute() { parentCalls++; return { results: [] } },
  }
  const services = new Map([
    ['llm', { async resolveModelInfo() { return { inputModalities: ['text'] } } }],
  ])
  const ctx = { tools: registry, get: k => services.get(k) ?? null }
  const agent = { id: 'P', session: { header: {} }, ctx }
  const child = { session: { requestHeader: () => ({ config: { provider: 'deepseek', model: 'deepseek-text' } }) } }
  const request = { agent, ctx, provider: 'deepseek', model: 'deepseek-text', toolContext: { toolStep: { declares: d => d === def } }, signal: control.signal, access: 'read-only' }

  const imgTool = readToolsFor(request, child).find(t => t.name === 'read_image')
  await assert.rejects(
    imgTool.execute({ file_path: 'charts/a.png' }, { signal: control.signal }),
    /model .*deepseek-text.* does not declare image input/i,
  )
  assert.equal(parentCalls, 0)
})
