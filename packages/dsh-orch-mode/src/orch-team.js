import { randomUUID } from 'node:crypto'

export const MAIN = 'main'
export const MAX_TEAM = 12
export const invalid = message => Object.assign(new Error(message), { code:'invalid-input' })
export const roster = db => db.team?.()?.members ?? [{ id: MAIN, name:'默认', duty:'' }]
export const slotKey = (parent, id) => id === MAIN ? parent : `orch-slot:${JSON.stringify([parent, id])}`
const norm = name => name.trim().normalize('NFKC').toLowerCase()
export function memberOf(db, target) {
  const list = roster(db)
  if (!target && list.length === 1) return list[0]
  const entry = typeof target === 'string' && list.find(m => m.id === target || norm(m.name) === norm(target))
  if (!entry) throw invalid('Specify an executor from orch_manage list: ' + list.map(m=>m.name).join(', '))
  return entry
}

export function validateRoster(members) {
  if (!Array.isArray(members) || !members.length || members.length > MAX_TEAM || members[0]?.id !== MAIN) throw invalid('Invalid executor count (1–12).')
  const names = new Set(), ids = new Set(members.map(m=>m.id))
  if (ids.size !== members.length) throw invalid('Duplicate executor identity.')
  for (const { name, duty, id } of members) {
    if (typeof name !== 'string' || name !== name.trim() || !/^[\p{L}\p{N}_. -]{1,40}$/u.test(name) ||
        ids.has(norm(name)) && !(id === MAIN && norm(name) === MAIN) || names.has(norm(name))) throw invalid('Use unique executor names (letters, numbers, spaces, _ . -).')
    if (typeof duty !== 'string' || duty.length > 300 || /[\x00-\x1f]/.test(duty)) throw invalid('Use a one-line duty up to 300 characters.')
    names.add(norm(name))
  }
  return members
}

// Creating a group into a pristine 1:1 session uses its existing empty slot.
// An established executor never silently changes identity or loses its history.
export function planAdd(db, entries, group) {
  const members = roster(db).slice()
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_TEAM) throw invalid('Specify 1–12 executors.')
  const reuse = group && !db.team() && !db.childSessionId()
  if (reuse) members.shift()
  const added = entries.map(({name,duty}, i)=>({ id:reuse && !i ? MAIN : randomUUID(), name, duty:duty ?? '' }))
  return { members:validateRoster([...members,...added]), added }
}

const counts = ['零','一','二','三','四','五','六','七','八','九','十','十一','十二']
const number = value => value === '两' ? 2 : Number(value) || counts.indexOf(value)
export function authorize(session, db, entries, group) {
  if (!Array.isArray(entries) || !entries.length) throw invalid('Specify executors.')
  let event
  for (let i=session.seq-1; i>=0; i--) {
    const e=session.eventAt(i)
    if (e?.type==='user/message' && e.data.source?.kind==='user') { event=e; break }
  }
  const saved=db.team() ?? {}
  const deny=()=>{throw invalid('No clear current user authorization. Ask the user to explicitly create N executors or use the executor menu.')}
  if (!event || saved.grantSeq === event.seq) return deny()
  const text=event.data.content.filter(b=>b.type==='text').map(b=>b.text).join(' ').normalize('NFKC').trim()
  // Fail closed on negative/quoted/hypothetical instructions. Never infer a grant from assistant or tool text.
  if (/[?？`]|不要|禁止|不许|别开|不创建|无需|不用|暂不|假如|例如|如果|是否|讨论|解释|示例|\b(?:not|don't|never|example|if|avoid)\b/i.test(text)) return deny()
  const matches=[...text.matchAll(/(?:创建|新建|开设|开|增加|添加|加|安排|建立|设立|create|add|start)\s*(?:总共|共|一个由)?\s*([一二三四五六七八九十两]{1,2}|[0-9]{1,2})\s*(?:个|名|位)?\s*(?:[a-zA-Z0-9_.-]+\s*){0,2}?(?:执行者|执行模型|执行器|exec(?:utor)?s?\b|sol\b|astra\b)/gi)]
  const named=entries.every(e=>typeof e?.name==='string' && e.name.length>=2 && text.toLowerCase().includes(norm(e.name)))
  const bound=text.match(/(?:最多|上限|up to)\s*([一二三四五六七八九十两]{1,2}|[0-9]{1,2})\s*(?:个|名|位)?\s*(?:执行者|执行器|executors?)/i)
  if (bound && /自行创建|自己安排|自主创建|自主扩展|as needed/i.test(text)) {
    const max=number(bound[1])
    if (roster(db).length+entries.length-(group && !saved.members && !db.childSessionId()?1:0)>max) return deny()
  } else if (matches.length ? matches.length!==1 || number(matches[0][1])!==entries.length
    : !(named && /(?:创建|新建|增加|添加|开设|安排|create|add).{0,16}(?:执行者|执行器|executors?)/i.test(text))) return deny()
  if (group && /新增|再加|额外|增加|添加|\badd\b/i.test(text)) return deny()
  return event.seq
}
