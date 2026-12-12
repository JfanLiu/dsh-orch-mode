import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { createAcpBridge } from '../src/acp/bridge.mjs'
import { setDiagStateDir } from '../src/log.mjs'

// All streams are local. A regular file cannot contain a state directory;
// avoid writing timeout diagnostics into the user's profile.
setDiagStateDir(import.meta.filename)
const config = currentValue => [{ id: 'model', category: 'model', type: 'select', currentValue,
  options: [{ value: 'a', name: 'Model A' }, { value: 'b', name: 'Model B' }] }]
const input = { key: 'chat', contentBlocks: [{ type: 'text', text: 'hello' }] }
const loaded = { ...input, acpSessionId: 'old', resumeIfSupported: true }

function fixture(t, options = {}) {
  const sent = [], children = [], handlers = {}
  const original = childProcess.spawn
  const keepAlive = setInterval(() => {}, 5000)
  const count = method => sent.filter(m => m.method === method).length
  childProcess.spawn = () => {
    const child = new EventEmitter()
    children.push(child)
    for (const name of ['stdin', 'stdout', 'stderr']) child[name] = new PassThrough()
    child.kill = () => child.emit('close', 0)
    child.stdin.on('finish', () => { if (!child.stuck) child.emit('close', 0) })
    const send = obj => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n')
    createInterface({ input: child.stdin }).on('line', line => {
      const m = JSON.parse(line)
      sent.push(m)
      const { method, id, params } = m
      const result = value => send({ id, result: value })
      const error = (code, message) => send({ id, error: { code, message } })
      const update = update => send({ method: 'session/update', params: { sessionId: params.sessionId, update } })
      if (handlers[method]) return handlers[method]({ child, params, result, error, update })
      switch (method) {
        case 'initialize': return result({ protocolVersion: 1, agentCapabilities: { loadSession: true } })
        case 'session/new': return result({ sessionId: `new-${count(method)}`, configOptions: config('a') })
        case 'session/load': return result({ configOptions: config('a') })
        case 'session/close': return result({})
        case 'session/prompt': return result({ stopReason: 'end_turn' })
        case 'session/set_config_option': return result({ configOptions: config(params.value) })
        default: throw Error(`Unexpected method ${method}`)
      }
    })
    return child
  }
  syncBuiltinESMExports()
  const bridge = createAcpBridge({ agyPath: process.execPath, handshakeTimeoutMs: 1500, ...options })
  t.after(async () => {
    try { await bridge.dispose() } finally {
      childProcess.spawn = original
      syncBuiltinESMExports()
      clearInterval(keepAlive)
    }
  })
  return { bridge, sent, children, handlers, count }
}

for (const method of ['initialize', 'session/new']) {
  test(`one cancelled waiter cannot poison shared ${method}`, { timeout: 3000 }, async t => {
    const { bridge, handlers, count } = fixture(t)
    const pending = Promise.withResolvers()
    handlers[method] = request => pending.resolve(request)
    const ac = new AbortController()
    const call = (key, signal) => method === 'initialize'
      ? bridge.ensureSession({ key, signal }) : bridge.probeCatalog(signal)
    const first = call('a', ac.signal)
    const second = call('b')
    const { result } = await pending.promise
    ac.abort(new Error('only A'))
    await assert.rejects(first, /only A/)
    result(method === 'initialize' ? { protocolVersion: 1 } : { sessionId: 'probe', configOptions: config('a') })
    const other = await second
    assert.equal(count('initialize'), 1)
    assert.equal(count('session/new'), 1)
    if (method === 'initialize') assert.equal(other.sessionId, 'new-1')
    else {
      assert.equal(other.models.length, 2)
      assert.equal(count('session/close'), 1)
      assert.equal(await bridge.probeCatalog(), other)
    }
  })
}

test('pre-aborted callers never start a worker; disposal drains an in-flight handshake', async t => {
  const { bridge, handlers, children } = fixture(t)
  const signal = AbortSignal.abort(new Error('already done'))
  await assert.rejects(bridge.ensureSession({ key: 'a', signal }), /already done/)
  await assert.rejects(bridge.probeCatalog(signal), /already done/)
  assert.equal(children.length, 0)
  const started = Promise.withResolvers()
  handlers.initialize = started.resolve
  const work = assert.rejects(bridge.probeCatalog(), { code: 'ACP_CLOSED' })
  await started.promise
  await Promise.all([bridge.dispose(), bridge.dispose(), work])
  assert.ok(children[0].stdin.writableEnded)
  assert.equal(bridge.getCachedCatalog(), null)
})

test('a late tool release cannot cancel the next prompt on the same id', async t => {
  const { bridge, handlers, count } = fixture(t, { firstEventTimeoutMs: 1000, promptTimeoutMs: 20, cancelTimeoutMs: 30 })
  let release, stopped = 0
  await bridge.prompt({ ...input, onStopping: () => stopped++, onToolWaitReady: begin => { release = begin() } })
  const next = Promise.withResolvers()
  handlers['session/prompt'] = next.resolve
  handlers['session/cancel'] = () => {}
  const p = bridge.prompt(input)
  const { result } = await next.promise
  release(); release()
  await delay(65)
  result({ stopReason: 'end_turn' })
  assert.equal((await p).stopReason, 'end_turn')
  assert.equal(stopped, 0)
  assert.equal(count('session/cancel'), 0)
})

test('usage heartbeats remain observable but are not model progress', { timeout: 2500 }, async t => {
  const { bridge, handlers, count } = fixture(t, { firstEventTimeoutMs: 50, promptTimeoutMs: 500 })
  let tick, ack, samples = 0
  handlers['session/prompt'] = ({ result, update }) => {
    ack = result
    const pulse = () => update({ sessionUpdate: 'usage_update', used: 50, size: 8192 })
    pulse()
    tick = setInterval(pulse, 8)
  }
  handlers['session/cancel'] = () => ack({ stopReason: 'cancelled' })
  try {
    await assert.rejects(bridge.prompt({ ...input, onEvent: () => samples++ }),
      { code: 'ACP_FIRST_EVENT_TIMEOUT', retainedSessionId: 'new-1' })
    assert.ok(samples > 0)
    assert.equal(count('session/cancel'), 1)
  } finally { clearInterval(tick) }
})

for (const kind of ['invalid-json', 'eof', 'stderr-error']) {
  test(`a failed resident process is reaped: ${kind}`, async t => {
    const { bridge, handlers, children } = fixture(t)
    handlers['session/prompt'] = ({ child }) => {
      if (kind === 'invalid-json') child.stdout.write('invalid\n')
      else if (kind === 'eof') child.stdout.end()
      else child.stderr.emit('error', Error('pipe failure'))
    }
    await assert.rejects(bridge.prompt(input), { code: { 'invalid-json': 'ACP_PROTOCOL', eof: 'ACP_CLOSED', 'stderr-error': 'ACP_PIPE' }[kind] })
    assert.ok(children[0].stdin.writableEnded)
    delete handlers['session/prompt']
    assert.equal((await bridge.prompt(loaded)).sessionId, 'old')
    assert.equal(children.length, 2)
  })
}

test('dispose waits for failed workers removed from the active map', async t => {
  const { bridge, handlers } = fixture(t)
  let killed
  handlers['session/prompt'] = ({ child }) => {
    child.stuck = true
    child.kill = signal => { killed = signal; child.emit('close', 0) }
    child.stdout.write('not-json\n')
  }
  await assert.rejects(bridge.prompt(input), { code: 'ACP_PROTOCOL' })
  await bridge.dispose()
  assert.equal(killed, 'SIGTERM')
})

test('model selection is validated, changes are checked, and default follows the CLI', async t => {
  const { bridge, handlers, count } = fixture(t)
  await assert.rejects(bridge.prompt({ ...input, model: 'absent' }), { code: 'ACP_MODEL_UNAVAILABLE' })
  assert.equal(count('session/prompt'), 0)
  await bridge.prompt({ ...input, model: 'default' })
  assert.equal(count('session/set_config_option'), 0)
  const r = await bridge.prompt({ ...input, model: 'Model B' })
  assert.equal(r.configOptions.model.current, 'b')
  handlers['session/set_config_option'] = ({ result }) => result({ configOptions: config('b') })
  await assert.rejects(bridge.prompt({ ...input, model: 'a' }), { code: 'ACP_MODEL_UNAVAILABLE' })
  assert.equal(count('session/prompt'), 2)
  handlers['session/new'] = ({ result }) => result({ sessionId: 'no-config' })
  await assert.rejects(bridge.prompt({ key: 'no-config', model: 'a' }), { code: 'ACP_MODEL_UNAVAILABLE' })
  await bridge.prompt({ key: 'no-config', model: 'default' })
})

test('repeated invalid model choices never churn bindings or invoke inference', async t => {
  const { bridge, handlers, count } = fixture(t)
  for (let i = 0; i < 30; i++) {
    await assert.rejects(bridge.prompt({ ...input, model: 'absent' }), { code: 'ACP_MODEL_UNAVAILABLE' })
  }
  handlers['session/set_config_option'] = ({ error }) => error(-32601, 'Not implemented')
  await assert.rejects(bridge.prompt({ ...input, model: 'b' }), { code: 'ACP_MODEL_UNAVAILABLE' })
  assert.equal(count('session/new'), 1)
  assert.equal(count('session/prompt'), 0)
  assert.equal((await bridge.prompt({ ...input, model: 'default' })).sessionId, 'new-1')
})

test('a timed-out load cannot silently fall back or corrupt a later successful retry', async t => {
  const { bridge, handlers, count } = fixture(t, { handshakeTimeoutMs: 40 })
  let late
  handlers['session/load'] = ({ result }) => { late = result }
  await assert.rejects(bridge.ensureSession(loaded), { code: 'ACP_TIMEOUT' })
  delete handlers['session/load']
  const restored = await bridge.ensureSession(loaded)
  late({ sessionId: 'different' })
  assert.equal(restored.sessionId, 'old')
  assert.equal((await bridge.prompt(loaded)).sessionId, 'old')
  assert.equal(count('session/load'), 2)
  assert.equal(count('session/new'), 0)
})

for (const [code, message, expected] of [
  [-32603, 'temporary service unavailable', 'ACP_REJECTED'],
  [-32603, 'MCP endpoint not found', 'ACP_REJECTED'],
  [-32000, 'Please sign in', 'ACP_AUTH_REQUIRED'],
  [-32002, 'Resource not found', 'ACP_SESSION_NOT_FOUND'],
  [-32603, 'Session not found', 'ACP_SESSION_NOT_FOUND'],
]) {
  test(`session/load: ${message} never triggers session/new`, async t => {
    const { bridge, handlers, count } = fixture(t)
    handlers['session/load'] = ({ error }) => error(code, message)
    await assert.rejects(bridge.prompt(loaded), { code: expected })
    assert.equal(count('session/load'), 1)
    assert.equal(count('session/new'), 0)
    assert.equal(count('session/prompt'), 0)
  })
}

test('absence of load support is not permission to start a new chat', async t => {
  const { bridge, handlers, count } = fixture(t)
  handlers.initialize = ({ result }) => result({ protocolVersion: 1, agentCapabilities: {} })
  await assert.rejects(bridge.ensureSession(loaded), { code: 'ACP_SESSION_UNSUPPORTED' })
  assert.equal(count('session/new'), 0)
  assert.equal(count('session/load'), 0)
})

test('loaded session must match, and cannot overwrite another key', async t => {
  const { bridge, handlers, count } = fixture(t)
  handlers['session/load'] = ({ result }) => result({ sessionId: 'unexpected' })
  await assert.rejects(bridge.prompt(loaded), { code: 'ACP_SESSION_MISMATCH' })
  assert.equal(count('session/close'), 1)
  delete handlers['session/load']
  assert.equal((await bridge.prompt(loaded)).sessionId, 'old')
  await assert.rejects(bridge.prompt({ ...loaded, key: 'other' }), { code: 'ACP_SESSION_MISMATCH' })
  await assert.rejects(bridge.prompt({ ...loaded, acpSessionId: 'other' }), { code: 'ACP_SESSION_MISMATCH' })
  assert.equal(count('session/new'), 0)
  assert.equal(count('session/prompt'), 1)
})

test('new endpoint requires a positive synchronous MCP check when supplied', async t => {
  const { bridge, count, sent } = fixture(t)
  const request = port => ({ ...loaded, mcpServers: [{ name: 'dsh_normal', url: `http://127.0.0.1:${port}/mcp` }] })
  await bridge.prompt({ ...request(10), verifyRebind: () => true })
  await assert.rejects(bridge.prompt({ ...request(11), verifyRebind: () => false }), { code: 'ACP_MCP_REBIND_UNCONFIRMED' })
  assert.equal(count('session/close'), 2)
  assert.equal(count('session/prompt'), 1)
  const r = await bridge.prompt({ ...request(11), verifyRebind: () => true })
  assert.equal(r.sessionId, 'old')
  assert.equal(count('session/new'), 0)
  assert.equal(count('session/load'), 3)
  assert.equal(sent.filter(m => m.method === 'session/load').at(-1).params.mcpServers[0].url, request(11).mcpServers[0].url)
})

// Exercise the real cursor and real bridge together. Only the child stdio is fake.
import { createTurnRunner } from '../src/turn-runner.mjs'
function conversation(t, f) {
  const runner = createTurnRunner({bridge:f.bridge, normalModeTools:false})
  t.after(()=>runner.dispose())
  const messages = [], sessionId = 'offline'
  const next = (text, model = 'a', signal) => {
    if (text) messages.push({ role:'user', id:`u${messages.length}`, content:[{ type:'text', text }] })
    return Array.fromAsync(runner.stream({sessionId, model, signal, messages:[...messages]}))
  }
  const reply = ({update, result}) => {
    update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ACK'}})
    result({stopReason:'end_turn'})
  }
  f.handlers['session/prompt'] = reply
  return { next, reply, detach:()=>runner.disposeSession(sessionId) }
}

test('30 invalid model attempts, then correction: one server session and one inference', async t=>{
  const f=fixture(t), {next}=conversation(t,f)
  for(let i=0;i<30;i++) await assert.rejects(next(i?null:'test','unknown'),{code:'ACP_MODEL_UNAVAILABLE'})
  await next(null,'b')
  assert.equal(f.count('session/new'),1)
  assert.equal(f.count('session/prompt'),1)
  assert.equal(f.count('session/set_config_option'),1)
})

test('after mid-prompt EOF, temporary load rejection never forks and next retry recovers original id',async t=>{
  const f=fixture(t),{next,reply}=conversation(t,f)
  await next('start')
  f.handlers['session/prompt']=({child})=>child.stdout.end()
  await assert.rejects(next('uncertain'),{code:'ACP_CLOSED'})
  f.handlers['session/load']=({error})=>error(-32603,'temporarily busy')
  await assert.rejects(next('verify, do not repeat'),{code:'ACP_REJECTED'})
  f.handlers['session/prompt']=reply
  delete f.handlers['session/load']
  await next(null)
  assert.equal(f.count('session/new'),1)
  assert.equal(f.count('session/load'),2)
  const calls=f.sent.filter(m=>m.method==='session/prompt')
  assert.deepEqual(calls.map(m=>m.params.sessionId),['new-1','new-1','new-1'])
  assert.match(JSON.stringify(calls.at(-1)),/verify, do not repeat/)
  assert.doesNotMatch(JSON.stringify(calls.at(-1)),/uncertain/)
})

test('explicit cancellation releases this turn, next request continues the same session',async t=>{
  const f=fixture(t),{next,reply}=conversation(t,f)
  await next('start')
  const ac=new AbortController(), ready=Promise.withResolvers()
  f.handlers['session/prompt']=ready.resolve
  f.handlers['session/cancel']=()=>ready.promise.then(({result})=>result({stopReason:'cancelled'}))
  const second=next('stop this','a',ac.signal)
  await ready.promise;ac.abort(new Error('STOP'))
  await assert.rejects(second,/STOP/)
  f.handlers['session/prompt']=reply
  await next('resume')
  assert.equal(f.count('session/cancel'),1)
  assert.equal(f.count('session/new'),1)
  assert.equal(f.sent.filter(m=>m.method==='session/prompt').at(-1).params.sessionId,'new-1')
})
