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
function emptyDefault(db) {
  const slots=roster(db)
  return slots.length===1 && slots[0].id===MAIN && slots[0].name==='默认' && !slots[0].duty && !db.childSessionId()
}
export function planAdd(db, entries, group) {
  const members = roster(db).slice()
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_TEAM) throw invalid('Specify 1–12 executors.')
  const reuse = group && emptyDefault(db)
  const prior = reuse ? members.shift() : null
  const added = entries.map(({name,duty}, i)=>({ id:reuse && !i ? MAIN : randomUUID(), name, duty:duty ?? '' }))
  if (prior?.tags) added[0].tags=prior.tags
  if (prior?.task) added[0].task=prior.task
  return { members:validateRoster([...members,...added]), added }
}

const counts = ['零','一','二','三','四','五','六','七','八','九','十','十一','十二']
const number = value => value === '两' ? 2 : Number(value) || counts.indexOf(value)
const wording = event => event.data.content.filter(b=>b.type==='text').map(b=>b.text).join(' ').normalize('NFKC').trim()
const blocked = /[?？`“”「」"《》]|翻译|分析|为什么|假如|示例|如果|是否|讨论|解释|举例|撤销|取消创建|别建|不要(?:再)?(?:创建|新建|添加|加|开)|禁止(?:创建|新增)|\b(?:not create|don't create|never create|translate|example|if)\b/i
const imperative = /^(?:请|麻烦|帮我|现在|给我|再|额外|please\s+)*(创建|新建|新开|开设|开|增加|新增|添加|加|安排|建立|设立|create|add|start)\s*(?:总共|共)?\s*([一二三四五六七八九十两]{1,2}|[0-9]{1,2})?\s*(?:个|名|位)?\s*(?:(sol|astra)\s*)?(?:执行者|执行模型|执行器|executors?\b)/i
export function updateGrant(db,event) {
  if (event?.type!=='user/message' || event.data.source?.kind!=='user') return
  const text=wording(event)
  if (/^(?:请)?(?:撤销|收回|取消|停止).{0,10}(?:授权|自动创建|自主创建)/.test(text)) {
    if (db.team()?.max) db.saveTeam({...db.team(),max:null})
    return
  }
  const m=text.match(/^(?:请|我)?(?:本会话|本次会话|当前会话)(?:中)?[ ,]*(?:授权|允许)(?:你|Planner)?(?:按需|自行|自主){1,2}(?:创建|扩展|添加)(?:执行者)?[ ,]*(?:总数|总共)?(?:最多|上限为?)\s*([一二三四五六七八九十两]{1,2}|\d{1,2})\s*(?:个|名|位)?(?:执行者)?[。.!！]?$/i)
  if (m && number(m[1])>0 && number(m[1])<=MAX_TEAM) db.saveTeam({...db.team(),max:number(m[1])})
}
// Only a direct instruction in this live turn can authorize a roster edit.
// A creation grant, inherited request, executor answer or tool output cannot.
export function authorizeEdit(session, db, action, member, name) {
  const deny=()=>{throw invalid('Ask the user to specify the exact names, e.g. 把执行者 Red 改名为 Blue, 回收执行者 Red or 恢复执行者 Red. Use separate sentences for multiple edits.')}
  let event
  for(let i=session.seq-1;i>=(session.inheritedEventCount??0);i--) {
    const e=session.eventAt(i)
    if(e?.type==='turn/end') break
    if(e?.type==='user/message' && e.data.source?.kind==='user') {event=e;break}
  }
  if(!event || !['rename','remove','restore'].includes(action)) return deny()
  const request=wording(event)
  if(/[?？`]|不要|别删|保留|取消|撤销|假如|如果|示例|举例|解释|除非|暂不|先不|\b(?:not|never|unless|if|example|instead|cancel)\b/i.test(request)) return deny()
  const literal=s=>s.normalize('NFKC').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const quoted=s=>`(?:${literal(s)}|“${literal(s)}”|「${literal(s)}」|"${literal(s)}"|'${literal(s)}')`
  const old=quoted(member.name), prefix='(?:执行者|执行器|执行模型|executor\\b)?\\s*'
  const target=prefix+old
  let pattern
  if(action==='rename') {
    if(typeof name!=='string' || !name.trim() || name.length>40) throw invalid('Supply new_name for rename.')
    const next=quoted(name)
    pattern=`(?:(?:把|将)?\\s*${target}\\s*(?:(?:重命名|改名|更名|改名字|修改名称|名字改|名称改)(?:为|成|叫)?|改为|改成|改叫)\\s*${next}|(?:重命名|改名|更名)\\s*${target}\\s*(?:为|成|叫)\\s*${next}|rename\\s+${target}\\s+to\\s+${next})`
  } else {
    const verbs=action==='restore'?'恢复|还原|找回|召回|重新启用|restore\\s+':'删除|删掉|移除|去掉|归档|回收|remove\\s+|delete\\s+|recycle\\s+'
    pattern=`(?:(?:${verbs})\\s*${target}|(?:把|将)\\s*${target}\\s*(?:${verbs}))`
  }
  const matches=new RegExp(`^(?:(?:请|麻烦|帮我|给我|现在|再|然后|并|please\\s+)\\s*)*${pattern}[。!！]?$`,'iu')
  const clauses=request.split(/[;。\n,]/).map(s=>s.trim()).filter(Boolean)
  if(!clauses.some(s=>matches.test(s)) || clauses.some(s=>!matches.test(s) &&
      !/^(?:请|麻烦|帮我|给我|现在|再|然后|并|please\s+)*(?:删除|删掉|移除|去掉|归档|回收|恢复|还原|找回|召回|重新启用|重命名|更名|改名|(?:把|将).+(?:改名|重命名|回收|移除|删除)|(?:rename|remove|delete|recycle|restore)\s+)/i.test(s))) return deny()
  const previous=db.team()?.lastEdit
  const used=previous?.seq===event.seq ? previous.used : []
  const key=JSON.stringify([action,member.id])
  if(used.includes(key)) return deny()
  return {seq:event.seq,used:[...used,key]}
}

export function authorize(session, db, entries) {
  if (!Array.isArray(entries) || !entries.length) throw invalid('Specify executors.')
  let event
  for (let i=session.seq-1; i>=(session.inheritedEventCount??0); i--) {
    const e=session.eventAt(i)
    if (e?.type==='user/message' && e.data.source?.kind==='user') { event=e; break }
  }
  const saved=db.team() ?? {}
  const deny=()=>{throw invalid('Ask for an explicit request such as 创建两个执行者 Red 和 Blue, or use the executor menu.')}
  if (!event) return deny()
  const text=wording(event), match=text.match(imperative)
  // The request verb is anchored. Words such as 分析 and 翻译 after it can be
  // member names or duties, not a reason to discard an explicit instruction.
  if (!match ? blocked.test(text) : /[?？]|(?:如果|假如|假设|若是|例如|举例|示例|仅当|除非|前提是|条件是|暂不执行|先别|先不|等到)|\b(?:if|unless|example|provided that)\b|撤销|取消创建|别建|不要(?:再)?(?:创建|新建|添加|加|开)|禁止(?:创建|新增)|改为不建|\b(?:don't|never) create\b/i.test(text)) return deny()
  if (!match) {
    if (!saved.max || roster(db).length+entries.length>saved.max || entries.some(e=>e.model)) return deny()
    return {seq:event.seq,group:false,wording:''}
  }
  if (saved.grantSeq===event.seq) return deny()
  const group=!/增加|新增|添加|加|再|额外|\badd\b/i.test(match[0])
  const names=entries.every(e=>typeof e?.name==='string' && text.slice(match[0].length).toLowerCase().includes(norm(e.name)))
  if (match[2] ? number(match[2])!==entries.length : !names) return deny()
  const enumerated = text.slice(match[0].length).match(/^\s*:\s*([^。;\n]+)/)?.[1]
  if (enumerated?.includes('、') && enumerated.split('、').every(n=>/^[\p{L}\p{N}_.-]{1,40}$/u.test(n.trim()))) {
    const requested=enumerated.split('、').map(norm)
    if (requested.length!==entries.length || entries.some(e=>!requested.includes(norm(e.name)))) return deny()
  }
  if (!names && /名字|名叫|命名|分别叫|指定|分别是|named|called/i.test(text)) return deny()
  if (group && /总共|总数|共计|in total/i.test(text) && !emptyDefault(db)) return deny()
  return {seq:event.seq,group,wording:text}
}
