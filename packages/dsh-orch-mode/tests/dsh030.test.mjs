import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluatePluginCompatibility } from '@deepseek-ai/dsh-app-boot'
import manifest from '../package.json' with { type: 'json' }
import { existsSync } from 'node:fs'
import OrchRouteCompaction from '../src/orch-route-compaction.js'

test('ACP pressure, model switch, overflow and manual compact never start a background request',async()=>{
  const header={config:{provider:'antigravity-acp',model:'gemini-4-neon'}}
  const agent={session:{requestHeader:()=>header}}
  const engine=Object.create(OrchRouteCompaction.prototype),control=new AbortController()
  assert.equal(typeof Object.getPrototypeOf(OrchRouteCompaction.prototype).compactPressure,'function')
  for (const trigger of ['pressure','context-overflow']) assert.equal(await engine.compactIfNeeded(agent,trigger,control.signal),null)
  assert.equal(await engine.compactPressure({session:{requestHeader:()=>undefined}},header,control.signal,true),null)
  assert.equal(await engine.compactNow(agent,control.signal),null)
  control.abort();await assert.rejects(engine.compactIfNeeded(agent,'pressure',control.signal),{name:'AbortError'})
})

test('actual host accepts manifest, entry points load, distribution files exist', async () => {
  assert.equal(evaluatePluginCompatibility(manifest), undefined)
  assert.ok(evaluatePluginCompatibility(manifest, {}, '0.2.2-rc.5'))
  for (const [key, path] of Object.entries(manifest.exports)) {
    if (path.includes('*')) continue
    assert.ok(existsSync(new URL('../' + path, import.meta.url)), path)
    if (path.endsWith('.js') && key !== './client') {
      const plugin = await import('../' + path)
      assert.ok(plugin.apply || plugin.default, key)
    }
  }
})
