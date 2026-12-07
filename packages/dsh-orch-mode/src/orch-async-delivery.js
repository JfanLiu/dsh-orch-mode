import { createUserMessage } from '@deepseek-ai/dsh-llm'

/**
 * Enqueue a host-generated completion in the same live planning session.
 * Returns the accepted message ID, not the outcome of the resulting turn.
 * Pass the original Session to reject a replacement that reused its ID.
 */
export function deliverOrchCompletion(ctx, sessionId, { callId, text, session }) {
  if (typeof sessionId !== 'string' || !sessionId || typeof callId !== 'string' || !callId) {
    throw new TypeError('Orchestrator completion requires a session ID and a call ID')
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new TypeError('Orchestrator completion requires nonempty text')
  }

  const agents = ctx.get?.('agents') ?? ctx.agents
  const agent = agents?.get(sessionId)
  if (typeof agent?.followup !== 'function' || (session !== undefined && agent.session !== session)) {
    throw Object.assign(new Error('The original Orchestrator planning session is no longer live'), { code: 'unavailable' })
  }

  const message = createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'orch-execution', form: 'notice', summary: 'Orchestrator execution finished', callId },
  })
  // The next-turn inbox serializes this with ordinary prompts without steering the active turn.
  agent.followup(message)
  return message.id
}
