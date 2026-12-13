import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../src/index.mjs'
import { registerNormalAdapter } from '../src/normal-adapter.mjs'

test('0.3 registration is lazy and conversation-only; no CLI at mount', async () => {
  const root = mkdtempSync(join(tmpdir(), 'acp-entry-'))
  const hooks = new Map(), services = new Map(), routes = []
  services.set('homePaths', { stateDir: root })
  services.set('llm', { registerAdapter(names, a) { routes.push([names, a]); return () => routes.pop() } })
  const ctx = { get: k => services.get(k), on(k, f) { hooks.set(k, f) } }
  apply(ctx, { agyPath: join(root, 'never-run.exe') })
  assert.equal(hooks.has('llm/stream'), false)
  assert.equal(routes.length, 1)
  assert.deepEqual(routes[0][0], ['antigravity-acp'])
  await assert.rejects(Array.fromAsync(routes[0][1].stream({ purpose: 'title' })), { code: 'ACP_AUXILIARY_SKIPPED' })
  await hooks.get('dispose')()
  assert.equal(routes.length, 0)
})

test('DSH-shaped requests use official bridge events, including child session identities', async () => {
  let adapter
  const seen = []
  const bridge = { resetSession: async () => {}, async prompt(o) {
    seen.push(o.key)
    o.prepareContent(o.key)
    o.onEvent({ sessionUpdate:'agent_message_chunk', content:{ type:'text', text:'yes' } })
    return { sessionId:o.key, stopReason:'end_turn', text:'yes' }
  } }
  const dispose = registerNormalAdapter({ctx:{get:()=>({registerAdapter(ids,a){adapter=a}})},bridge,normalModeTools:false})
  try {
    for (const sessionId of ['parent','child']) {
      const chunks = await Array.fromAsync(adapter.stream({sessionId, signal:new AbortController().signal, toolHistory:{tools:[],updates:[]},messages:[{role:'user',id:'u',content:'hello'}]}))
      assert.equal(chunks.at(-1).reason.kind,'stop')
      assert.equal(chunks.find(c=>c.type==='text-delta').text,'yes')
    }
    assert.equal(new Set(seen).size,2)
  } finally { await dispose() }
})
