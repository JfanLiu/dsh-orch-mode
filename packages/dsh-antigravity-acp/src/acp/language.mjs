const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF]/
const CJK_RE = /[\u4E00-\u9FFF]/
const LATIN_RE = /[A-Za-z]/

export function normalizeLanguage(locale) {
  if (typeof locale !== 'string' || !locale.trim()) return 'en'
  const tag = locale.trim().toLowerCase().split(/[-_]/, 1)[0]
  return ['zh', 'ja', 'ko', 'en'].includes(tag) ? tag : 'en'
}

function extractUserText(entry) {
  if (typeof entry === 'string') return entry
  if (!entry || typeof entry !== 'object') return ''
  if (entry.role && entry.role !== 'user') return ''
  if (entry.source?.kind && entry.source.kind !== 'user') return ''
  const content = entry.content ?? entry.data?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n')
  }
  return typeof entry.text === 'string' ? entry.text : ''
}

/** Detect conversation reply language from latest user message, falling back to DSH locale. */
export function detectConversationLanguage(messages, fallbackLocale = 'en') {
  const list = Array.isArray(messages) ? messages : messages ? [messages] : []
  for (let i = list.length - 1; i >= 0; i--) {
    const text = extractUserText(list[i]).trim()
    if (!text) continue
    if (KANA_RE.test(text)) return 'ja'
    if (HANGUL_RE.test(text)) return 'ko'
    if (CJK_RE.test(text)) return 'zh'
    if (LATIN_RE.test(text)) return 'en'
  }
  return normalizeLanguage(fallbackLocale)
}

const ROLE_DIRECTIVES = Object.freeze({
  normal: {
    zh: '请始终使用简体中文回复，除非用户明确要求使用其他语言。',
    ja: 'ユーザーが別の言語を明示しない限り、日本語で回答してください。',
    ko: '사용자가 다른 언어를 명시하지 않는 한 한국어로 답변하세요.',
    en: 'Reply in English matching the user conversation language unless asked otherwise.',
  },
  planner: {
    zh: '请保持面向用户的回复和委托摘要使用中文（除非用户要求其他语言）：直接先给结论与下一步决策，避免冗长过程细节；委托执行端时用目标导向的整块简报（多步任务优先 autonomous），让执行端自行下钻与验证。',
    ja: 'ユーザーへの返信と委任サマリーは日本語で簡潔に記述し、結論と次の判断を先に示してください。実行側へは手順を細かく指示せず、成果物単位の簡潔な指示（複数工程は autonomous）で委任してください。',
    ko: '사용자에 대한 응답과 위임 요약은 한국어로 간결하게 작성하고 결론과 다음 결정을 먼저 제시하세요. 실행기에는 세부 명령 대신 목표 중심의 통합 브리핑(다단계 작업은 autonomous)으로 위임하세요.',
    en: 'Keep user-facing replies and delegation summaries concisely in English matching the user conversation language: lead with conclusions and next decisions without verbose play-by-play, and delegate coherent outcome-focused briefs (preferring autonomous for multi-step work) instead of micromanaging steps.',
  },
  executor: {
    zh: '工具参数中的 toolSummary、阶段性发现以及最终汇报（handoff）必须与主会话的用户语言（中文）保持一致；引用代码/符号/路径保持原样。',
    ja: 'toolSummary・調査結果・最終報告はユーザーの会話言語（日本語）に合わせてください。',
    ko: 'toolSummary, 조사 결과 및 최종 보고는 사용자 대화 언어(한국어)와 일치시켜야 합니다.',
    en: 'Keep toolSummary, findings, and final handoff in English matching the main user conversation language; preserve code identifiers and file paths verbatim.',
  },
})

/** Return explicit language directive for `normal`, `planner`, or `executor` role. */
export function buildLanguageDirective(lang, role = 'normal') {
  const code = normalizeLanguage(lang)
  const group = ROLE_DIRECTIVES[role] ?? ROLE_DIRECTIVES.normal
  return group[code] ?? group.en
}

const STATUS_MESSAGES = Object.freeze({
  zh: {
    authRequired: '请先在本地 Antigravity CLI 中完成账号登录。',
    binaryMissing: '未找到可用的 Antigravity CLI 可执行文件。',
    busy: '当前会话仍在执行上一轮任务，请等待完成后再切换模型。',
    unavailable: 'Antigravity ACP 服务当前不可用。',
    emptyReply: 'Antigravity 没有返回正文。已尝试续答并重建上下文，仍未收到回答。请稍后重试或切换模型。',
    emptySummary: 'Antigravity 已收到工具结果，但补写总结后仍没有返回正文。请先检查工具记录，避免重复操作。',
    imageUnsupported: '[图片已省略：当前 ACP 模型不支持图像输入]',
    imageUnreadable: '[图片已省略：无法读取图片 ({reason})]',
  },
  en: {
    authRequired: 'Please complete sign-in in the local Antigravity CLI first.',
    binaryMissing: 'No Antigravity CLI executable was found.',
    busy: 'The current turn is still running; wait for it to finish before switching.',
    unavailable: 'Antigravity ACP is currently unavailable.',
    emptyReply: 'Antigravity returned no visible answer after a continuation and a fresh session. Try again later or change models.',
    emptySummary: 'Antigravity received tool results but returned no visible summary after a summary-only retry. Check the tool records before repeating any operation.',
    imageUnsupported: '[Image omitted: active ACP route does not support image input]',
    imageUnreadable: '[Image omitted: unable to read image ({reason})]',
  },
})

export function localizedStatus(key, lang = 'en', vars = {}) {
  const bucket = STATUS_MESSAGES[normalizeLanguage(lang) === 'zh' ? 'zh' : 'en']
  const template = bucket[key] ?? STATUS_MESSAGES.en[key] ?? key
  return String(template).replace(/\{(\w+)\}/g, (match, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : match))
}
