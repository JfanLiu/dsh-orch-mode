import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setDiagStateDir } from '../src/log.mjs'
import { extractSystemPrompt } from '../src/turn-runner.mjs'

setDiagStateDir(join(tmpdir(), `acp-sys-dedup-${process.pid}`))

const PROMPT = 'You are the planner in Orchestrator mode: you own the user\'s intent, decisions, and final answer.'
const NOTICE = '[Orchestrator read-only constraint active] The planner in this session is under a read-only hard constraint.'

test('extractSystemPrompt keeps one copy when fallbackSystem equals a message system block', () => {
  assert.equal(extractSystemPrompt([{ role: 'system', content: PROMPT }], PROMPT), PROMPT)
  // Leading/trailing whitespace and collapsed internal runs still count as the same text.
  assert.equal(extractSystemPrompt([{ role: 'system', content: `  \n${PROMPT}\n ` }], ` ${PROMPT} `), PROMPT)
  // Block-content system messages participate in the same dedup.
  const blocks = [{ type: 'text', text: PROMPT }]
  assert.equal(extractSystemPrompt([{ role: 'system', content: blocks }, { role: 'system', content: PROMPT }]), PROMPT)
  // A duplicated block in history collapses to one copy.
  assert.equal(extractSystemPrompt([
    { role: 'system', content: PROMPT },
    { role: 'user', content: 'hello' },
    { role: 'system', content: PROMPT },
  ]), PROMPT)
})

test('extractSystemPrompt merges different system blocks and keeps the longer on containment', () => {
  const oneShot = 'Different one-shot system text for this call.'
  assert.equal(extractSystemPrompt([{ role: 'system', content: PROMPT }], oneShot), `${oneShot}\n\n${PROMPT}`)
  // The POLICY_NOTICE stays alongside the main prompt.
  assert.equal(extractSystemPrompt([
    { role: 'system', content: PROMPT },
    { role: 'system', content: NOTICE },
  ]), `${PROMPT}\n\n${NOTICE}`)
  // When one block fully contains another, only the longer text survives.
  const longer = `${PROMPT}\nAdditional guidance follows in this section.`
  assert.equal(extractSystemPrompt([
    { role: 'system', content: PROMPT },
    { role: 'system', content: longer },
  ]), longer)
  assert.equal(extractSystemPrompt([
    { role: 'system', content: longer },
    { role: 'system', content: PROMPT },
  ]), longer)
  // Non-system messages and empty system content never contribute.
  assert.equal(extractSystemPrompt([{ role: 'user', content: 'hello' }, { role: 'system', content: '' }]), '')
  assert.equal(extractSystemPrompt([{ role: 'assistant', content: 'partial' }, { role: 'system', content: [] }]), '')
})

test('extractSystemPrompt dedup persists through the planner system assembly end to end', () => {
  // Simulate the shape the ACP planner receives when DSH re-sends the same prompt
  // as both the one-shot system field and a system message in the history.
  const messages = [
    { role: 'system', content: [{ type: 'text', text: PROMPT }] },
    { role: 'user', content: [{ type: 'text', text: '现在怎么样了' }] },
    { role: 'system', content: PROMPT },
    { role: 'system', content: NOTICE },
  ]
  const merged = extractSystemPrompt(messages, PROMPT)
  assert.equal(merged, `${PROMPT}\n\n${NOTICE}`)
  assert.equal(merged.split(PROMPT).length - 1, 1, 'the main prompt must appear exactly once')
  assert.ok(merged.includes(NOTICE), 'the distinct policy notice survives')
})
