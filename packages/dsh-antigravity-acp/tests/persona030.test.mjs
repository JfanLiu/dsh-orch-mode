import test from 'node:test'
import assert from 'node:assert/strict'
import { extractSystemPrompt } from '../src/turn-runner.mjs'

const name = 'deployment:persona-prefix'
const notice = `The following replaces the earlier instructions from ${name}.`
const system = (value, prefix) => ({
  role: 'system', content: (prefix ? [prefix, value] : [value]).map(text => ({ type: 'text', text })),
  source: { kind: 'system-prompt', sections: [{ name, state: 'active', contentIndex: prefix ? 1 : 0, noticeIndex: prefix ? [0] : undefined }] },
})
const original = system('Neon')
const other = system('Sol', notice)
const back = system('Neon', notice)
const rule = {role: 'system', content: 'NEVER WRITE'}

test('only a complete attributed persona round trip restores the stable policy', () => {
  assert.equal(extractSystemPrompt([original, other, rule, back]), extractSystemPrompt([original, rule]))
  assert.match(extractSystemPrompt([original, other]), /Sol/)
  assert.match(extractSystemPrompt([original, system('Sol', 'CUSTOM'), back]), /CUSTOM/)
  assert.equal(extractSystemPrompt([system('Astra'), back, other, back]), 'Neon')
  assert.equal(extractSystemPrompt([original, other]), 'Sol')
  assert.equal(extractSystemPrompt([original]), 'Neon')
  assert.match(extractSystemPrompt([original, other, {...back, source: undefined}]), /Sol/)
  assert.match(extractSystemPrompt([original, other, {...back, source: {...back.source, reset: true}}]), /Sol/)
  const mixed = structuredClone(other)
  mixed.content.push({type: 'text', text: 'NO TOOLS'})
  assert.match(extractSystemPrompt([original, mixed, back]), /NO TOOLS/)
})
