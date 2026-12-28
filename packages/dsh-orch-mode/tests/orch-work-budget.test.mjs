import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/orchestrator.js'

function fixture() {
  const tools = new Map(), calls = []
  const host = {
    run: async input => {
      calls.push(input)
      return { role: 'executor', status: 'running', text: 'Dispatched.' }
    },
  }
  const ctx = {
    dshOrchMode: host,
    systemPrompt: { section() {} },
    tools: {
      guard() {},
      restrict() {},
      register(tool) {
        tools.set(tool.name, tool)
        return () => {}
      },
    },
    get() {},
  }
  apply(ctx, { skillMode: 'off' })
  return { tools, calls }
}

test('orch_work exposes optional delegation budget controls and forwards them to the host', async () => {
  const { tools, calls } = fixture()
  const tool = tools.get('orch_work')
  const params = tool.parameters.properties
  assert.ok(params.max_iterations, 'max_iterations parameter should be exposed')
  assert.ok(params.max_tool_calls, 'max_tool_calls parameter should be exposed')
  assert.equal(params.max_iterations.type, 'integer')
  assert.equal(params.max_tool_calls.type, 'integer')
  assert.match(params.max_iterations.description, /100/)
  assert.match(params.max_tool_calls.description, /120/)

  await tool.execute({ instruction: 'Do the work', max_iterations: 110, max_tool_calls: 150 }, { agent: {} })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].args.mode, 'autonomous')
  assert.equal(calls[0].args.max_iterations, 110)
  assert.equal(calls[0].args.max_tool_calls, 150)

  await tool.execute({ instruction: 'Do the work' }, { agent: {} })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].args.max_iterations, undefined)
  assert.equal(calls[1].args.max_tool_calls, undefined)
})
