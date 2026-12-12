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
