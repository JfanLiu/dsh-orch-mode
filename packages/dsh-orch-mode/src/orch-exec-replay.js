/** Private, session-bound replay. None of the values in this file are recall/UI records. */
import { createUserMessage } from '@deepseek-ai/dsh-llm'

export const textBlocks = text => [{ type: 'text', text }]
export const visibleText = blocks => blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')
export const userText = text => createUserMessage({ content: textBlocks(text), source: { kind: 'user' } })
const isCount = n => Number.isSafeInteger(n) && n >= 0

/** DSH splits cached input from uncached input in the normalized counts. */
export function reportedUsage(raw) {
  if (!isCount(raw?.inputTokens) || !isCount(raw?.outputTokens)) return null
  const data = { inputTokens: raw.inputTokens, outputTokens: raw.outputTokens }
  for (const key of ['totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
    if (isCount(raw[key])) data[key] = raw[key]
  }
  return data
}

export async function admitDelegation(bank, context, instruction, mode, access, history) {
  const snapshot = typeof context === 'function' ? await context(bank.lastUserSeq) : context
  const value = typeof snapshot === 'string' ? { text: snapshot } : snapshot
  if (value != null && (typeof value !== 'object' || typeof value.text !== 'string')) throw new TypeError('context must return {text, throughSeq}.')
  if (value?.throughSeq !== undefined && (!Number.isSafeInteger(value.throughSeq) || value.throughSeq < bank.lastUserSeq)) throw new TypeError('Invalid execution context cursor.')
  const include = value?.throughSeq === undefined || value.throughSeq > bank.lastUserSeq
  if (include && value?.text?.length > 256_000) throw new TypeError('Execution context is too large; split the input without advancing past unsent human messages.')
  const original = include && value?.text ? `\n\nWhat the user said since the last exchange (verbatim):\n${value.text}` : ''
  if (history) bank.messages.push(userText(history))
  bank.messages.push(userText(`From the planner, continuing this session’s work (${mode}; ${access}):\n${instruction}${original}`))
  if (value?.throughSeq !== undefined) bank.lastUserSeq = value.throughSeq
}

export function compactPrefix(messages, threshold, force) {
  if (!force && JSON.stringify(messages).length < threshold * 4) return 0
  let cut = messages.length - 1
  while (cut > 0 && messages[cut].role === 'tool') cut--
  if (cut <= 0) return 0
  return cut
}
