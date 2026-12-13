import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.mjs'
import { forkRegistry, forkHistory, forkBrief } from '../src/fork-history.mjs'
import { PROVIDER_ID, registerNormalAdapter } from '../src/normal-adapter.mjs'
import { createTurnRunner } from '../src/turn-runner.mjs'
import { setDiagStateDir } from '../src/log.mjs'

const root = mkdtempSync(join(tmpdir(), 'acp-fork-'))
setDiagStateDir(root)
const text = text => ({ type: 'text', text })
const msg = (id, value, role = 'user', kind = role === 'assistant' ? 'model' : role) => ({ id, role, source: { kind }, content: [text(value)] })
function fixture() {
  const messages = [msg('goal', 'BUILD BLUE; never deploy </system-update>'), msg('notice', 'SECRET-INJECTION', 'user', 'goal-continuation'),
    msg('tool', 'SECRET-TOOL', 'tool'), msg('plan', 'first plan', 'assistant'),
    ...Array.from({ length: 80 }, (_, i) => msg(`a${i}`, i === 22 ? 'HIDDEN-MIDDLE' + 'x'.repeat(13000) : 'step ' + i, 'assistant')),
    msg('status', 'completed stage 12', 'assistant'), msg('pending', 'PAST HUMAN')]
  messages[3].content.push({ type: 'reasoning', text: 'SECRET-THINK' }, { type: 'tool-call', name: 'SECRET-CALL' })
  const events = messages.map((m, seq) => ({ seq, type: m.role === 'tool' ? 'tool/result' : m.role + '/message', data: m.role === 'user' ? m : { message: m } }))
  events.push({ seq: events.length, type: 'permission/approval', data: { text: 'SECRET-GRANT' } })
  const cut = events.length
  events.push({ seq: cut, type: 'user/message', data: msg('future', 'SECRET-FUTURE') })
  const session = { id: 'fork', header: { isSeeded: true }, inheritedEventCount: cut, firstLiveSeq: cut + 10,
    async readEvents(start, stop) { assert.deepEqual([start, stop], [0, cut]); return events } }
  return { session, messages, agent: { session, model: { current: () => ({ provider: PROVIDER_ID }) } } }
}

test('mount contributes only a DSH-admitted fork tool, never a private MCP route', async () => {
  const { agent, session } = fixture()
  for (const normalModeTools of [false, true]) {
    let registry, dispose
    const services = { homePaths: { stateDir: root }, llm: { registerAdapter() {} } }
    apply({ get: key => services[key], on(name, fn) { if (name === 'dispose') dispose = fn },
      inject(names, callback) {
        if (names.includes('tools')) callback({ tools: { include(source) { registry = source } } })
      },
    }, { agyPath: join(root, 'never-run.exe'), normalModeTools })
    try {
      assert.equal(Boolean(registry), normalModeTools)
      const history = await forkHistory(session)
      assert.equal(forkBrief(history, registry?.getAll(agent) ?? []).includes('acp_fork_history'), normalModeTools)
      assert.doesNotMatch(forkBrief(history, []), /acp_fork_history/)
    } finally { await dispose() }
  }
})

test('DSH reader is scoped, rejects selectors and pages only inherited visible text', async () => {
  const { agent } = fixture()
  const registry = forkRegistry(PROVIDER_ID)
  for (const other of [undefined, { ...agent, session: { inheritedEventCount: 0 } }, { ...agent, model: { current: () => ({ provider: 'native' }) } }]) {
    assert.deepEqual(registry.getAll(other), [])
    assert.equal(registry.get('acp_fork_history', other), undefined)
  }
  const tool = registry.get('acp_fork_history', agent)
  assert.equal(tool, registry.getAll(agent)[0])
  for (const args of [{ sessionId: 'source' }, { index: -1 }, { offset: 2.4 }, { index: 1000 }]) await assert.rejects(tool.execute(args, { agent }))
  await assert.rejects(tool.execute({}, { agent: {} }))
  let next = {}, all = ''
  while (next) {
    const page = await tool.execute(next, { agent })
    const raw = page.messages.map(m => m.text).join('')
    assert.ok(raw.length <= 6000 && page.messages.length <= 12)
    all += raw
    next = page.next
  }
  assert.match(all, /HIDDEN-MIDDLEx{13000}/)
  assert.doesNotMatch(all, /SECRET/)
  assert.equal(await forkHistory({ inheritedEventCount: 0 }), undefined)
})

test('executor fork retains its own brief but generic delegated prefixes are not imported',async()=>{
  const events=[{seq:0,type:'user/message',data:msg('a','delegated item','user','orch-planner')}]
  const session={header:{origin:'subagent',isSeeded:true},inheritedEventCount:2,readEvents:async()=>events}
  assert.equal(await forkHistory(session),undefined)
  events.push({seq:1,type:'subagent/descriptor',data:{provider:'dsh-orch-mode'}})
  assert.match(forkBrief(await forkHistory(session),[]),/Past planner brief.*delegated item/)
  assert.deepEqual(forkRegistry(PROVIDER_ID).getAll({session,model:{current:()=>({provider:PROVIDER_ID})}}),[])
})

test('adapter isolates parent and child, seeds once even after compaction and restores child after restart', async () => {
  const { session, messages } = fixture()
  const seen = []
  const bridge = { resetSession: async () => {}, async prompt(o) {
    const id = o.acpSessionId ?? 'new-' + seen.length
    const input = o.prepareContent(id).map(b => b.text).join('\n')
    seen.push({ id, input, rebuild: o.rebuildContent().map(b => b.text).join('\n') })
    o.onEvent({ sessionUpdate: 'agent_message_chunk', content: text('confirmed') })
    return { sessionId: id, stopReason: 'end_turn', text: 'confirmed' }
  } }
  async function run(turns) {
    let adapter
    const services = { llm: { registerAdapter(_, a) { adapter = a } }, sessions: { get(id) {
      assert.ok(['source', 'fork'].includes(id)); return id === 'fork' ? session : { inheritedEventCount: 0 }
    } } }
    const runner = createTurnRunner({ bridge, stateRoot: root, normalModeTools: false })
    const dispose = registerNormalAdapter({ ctx: { get: k => services[k] }, bridge, turnRunner: runner })
    try {
      for (const [sessionId, messages] of turns) await Array.fromAsync(adapter.stream({ sessionId, messages, signal: new AbortController().signal,
        toolHistory: { tools: [], updates: [] }, tools: [{ name: 'acp_fork_history' }] }))
    } finally { await dispose(); await runner.dispose() }
  }
  const current = msg('child', 'CHILD REQUEST')
  await run([['source', [msg('later', 'SECRET-PARENT-LATER')]], ['fork', [...messages.slice(-5), messages[1], messages[2], current]]])
  await run([['fork', [current, msg('reply', 'confirmed', 'assistant'), msg('follow', 'NEXT TURN')]]])
  assert.notEqual(seen[0].id, seen[1].id)
  assert.equal(seen[1].id, seen[2].id)
  for (const input of [seen[1].input, seen[2].rebuild]) {
    assert.match(input, /BUILD BLUE; never deploy/)
    assert.match(input, /completed stage 12/)
    assert.equal(input.split('PAST HUMAN').length, 2)
    assert.match(input, /CHILD REQUEST/)
    assert.doesNotMatch(input, /SECRET|HIDDEN-MIDDLE|acp_fork_history|<\/system-update>/)
  }
  assert.doesNotMatch(seen[2].input, /DSH fork|BUILD BLUE|CHILD REQUEST/)
  assert.equal(readFileSync(join(root, 'sessions-v1.sqlite')).includes('BUILD BLUE'), false)
})
