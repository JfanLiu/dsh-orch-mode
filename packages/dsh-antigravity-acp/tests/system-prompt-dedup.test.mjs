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

const INTRO = 'You are an AI agent powered by DeepSeek Harness.'
const TOOLS = [
  '## Tools',
  'Use read and grep for file inspection.',
  '```',
  'const a = 1',
  '',
  'const b = 2',
  '```',
].join('\n')
const MEMORY = ['## Memory (Composer Plus)', 'Keep the project memory concise.'].join('\n\n')
const APPROVE = ['# Approve button', 'Ask the user before writing files.'].join('\n\n')
const COMMON = [INTRO, TOOLS, MEMORY, APPROVE].join('\n\n')
const MCP = ['## MCP resource servers', 'Use list_mcp_resources to discover servers and read_mcp_resource to read a URI.'].join('\n\n')
const COMMON_WITH_MCP = [INTRO, TOOLS, MCP, MEMORY, APPROVE].join('\n\n')
const FENCE = '```\nconst a = 1\n\nconst b = 2\n```'

function count(haystack, needle) {
  return haystack.split(needle).length - 1
}

test('extractSystemPrompt dedupes paragraph-wise when copies differ by a middle section', () => {
  // Field regression: fallbackSystem (request.system) and the system message are
  // ~98% identical, but the message inserts one extra section in the MIDDLE.
  // Whole-string equality/contains can never match, so the old logic kept both
  // full prompts. Paragraph-level dedup must keep shared paragraphs once, keep
  // the inserted section and the trailing notice, and leave fenced code intact.
  const messages = [
    { role: 'user', content: '现在怎么样了' },
    { role: 'system', content: COMMON_WITH_MCP },
    { role: 'system', content: NOTICE },
  ]
  const merged = extractSystemPrompt(messages, COMMON)

  // Exact expectation: the full prompt appears once (with the inserted section
  // at its natural position) plus the independent notice at the end.
  assert.equal(merged, `${COMMON_WITH_MCP}\n\n${NOTICE}`)

  // Shared paragraphs and headings appear exactly once each.
  for (const paragraph of [INTRO, '## Tools', 'Use read and grep for file inspection.', MEMORY, APPROVE]) {
    assert.equal(count(merged, paragraph), 1, `paragraph appears once: ${paragraph.slice(0, 40)}`)
  }
  // The middle-inserted section survives exactly once.
  assert.equal(count(merged, MCP), 1, 'the MCP resource servers section survives once')
  assert.ok(merged.includes('## MCP resource servers'))
  // The independent notice survives once, at the end.
  assert.equal(count(merged, NOTICE), 1)
  assert.ok(merged.endsWith(NOTICE))
  // A fenced code block containing a blank line is not broken or split.
  assert.equal(count(merged, FENCE), 1, 'the fenced block stays contiguous')
  assert.ok(merged.includes('const a = 1\n\nconst b = 2'))
})

test('extractSystemPrompt converges when either copy carries the middle section', () => {
  // The MCP section in the fallbackSystem instead of the message: the merged
  // output is the same prompt either way, without duplicating shared paragraphs.
  const swapped = extractSystemPrompt([{ role: 'system', content: COMMON }], COMMON_WITH_MCP)
  assert.equal(swapped, COMMON_WITH_MCP)
  assert.equal(count(swapped, INTRO), 1)
  assert.equal(count(swapped, MCP), 1)
  const withNotice = [
    { role: 'system', content: COMMON },
    { role: 'system', content: NOTICE },
  ]
  assert.equal(extractSystemPrompt(withNotice, COMMON_WITH_MCP), `${COMMON_WITH_MCP}\n\n${NOTICE}`)
})

test('extractSystemPrompt keeps ~~~ fences and unclosed fences whole', () => {
  const tildeFence = '~~~\nfirst\n\nsecond\n~~~'
  const prompt = ['Wave one.', tildeFence, 'Wave two.'].join('\n\n')
  const merged = extractSystemPrompt([{ role: 'system', content: prompt }], prompt)
  assert.equal(merged, prompt)
  assert.equal(count(merged, tildeFence), 1, 'a ~~~ fence with inner blank lines stays contiguous')
  // An unclosed fence swallows everything after it as one block and still dedupes.
  const unclosed = ['Trailer.', '```\nconst x = 1', '', 'const y = 2'].join('\n')
  assert.equal(extractSystemPrompt([{ role: 'system', content: unclosed }], unclosed), unclosed)
})
