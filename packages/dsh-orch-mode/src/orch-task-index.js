// Per-slot index: no child transcript, activity labels, tool arguments or notes.
// The older evidence table lacks tool identity. Recover only positively linked
// public actions from the same run; in particular never guess whether a legacy
// output came from context, which could have paged a private conversation.
const actions = new Map([
  ['bash','shell'], ['pwsh','shell'], ['read','read file'], ['read_image','read image'],
  ['glob','find files'], ['grep','search files'], ['write','write file'], ['edit','edit file'], ['skill','load skill'],
])
const tools = [...actions.keys()].map(name => `'${name}'`).join(',')
const terminal = new Set(['completed','failed','error','aborted','proposed','limited','yielded','unavailable'])
export function openTaskIndex(db) {
  if (!db.prepare('PRAGMA table_info(evidence)').all().some(c => c.name === 'task_tool')) {
    db.exec('SAVEPOINT task_index')
    try {
      db.exec(`ALTER TABLE evidence ADD COLUMN task_tool TEXT;
        ALTER TABLE evidence ADD COLUMN task_status TEXT;
        ALTER TABLE evidence ADD COLUMN task_start INTEGER;
        UPDATE evidence AS e SET task_tool=json_extract(a.event,'$.tool'), task_status=json_extract(a.event,'$.phase')
          FROM orch_activity AS a WHERE e.kind='evidence' AND a.evidence=e.id AND a.run=e.run
          AND json_extract(a.event,'$.kind')='action' AND json_extract(a.event,'$.tool') IN (${tools})
          AND json_extract(a.event,'$.phase') IN ('succeeded','failed');
        RELEASE task_index`)
    } catch (err) { db.exec('ROLLBACK TO task_index; RELEASE task_index'); throw err }
  }
  // A fork, close or restart cannot acquire the source's in-flight actions.
  db.exec(`CREATE TEMP TABLE task_live(id INTEGER PRIMARY KEY);
    CREATE INDEX IF NOT EXISTS task_completion ON evidence(task_start) WHERE task_start IS NOT NULL`)
  const start = db.prepare('INSERT INTO task_live VALUES(?)')
  const stop = db.prepare('DELETE FROM task_live WHERE id=?')
  const append = db.prepare('INSERT INTO evidence(at,run,kind,text,task_tool,task_status,task_start) VALUES(?,?,?,?,?,?,?)')
  const visible = `(kind IN ('brief','finish') OR (kind='evidence' AND task_tool IN (${tools}) AND task_status IN ('succeeded','failed')))`
  const meta = 'id,at,kind,task_tool AS tool,task_status AS status'
  const recent = db.prepare(`SELECT ${meta} FROM evidence WHERE ${visible} OR (kind='task-start' AND id IN task_live) ORDER BY id DESC LIMIT ? OFFSET ?`)
  const search = db.prepare(`SELECT ${meta},text FROM evidence WHERE ${visible} AND instr(lower(text),lower(?))>0 ORDER BY id DESC LIMIT ? OFFSET ?`)
  const read = db.prepare(`SELECT ${meta},text FROM evidence WHERE id BETWEEN ? AND ? AND ${visible} ORDER BY id ASC LIMIT ?`)
  const completed = db.prepare(`SELECT id FROM evidence WHERE task_start=? AND ${visible}`)
  return {
    record(e, text) {
      const startId = typeof e.startRef === 'string' && /^x:\d{1,12}$/.test(e.startRef) ? Number(e.startRef.slice(2)) : null
      if (e.type === 'task-stop') { if (startId) stop.run(startId); return }
      const tool = actions.has(e.tool) ? e.tool : null
      const starting = e.type === 'task-start'
      if (starting && !tool) return
      const privateEvent = e.direct || e.private || ['direct','private','reasoning','memory','context','mem'].includes(e.source)
      if (privateEvent || ['mem','context'].includes(e.tool)) return
      // Generic event formatting can include arguments or errors. A public
      // task record must use its explicit, scrubbed visible text only.
      if (['brief','finish','evidence'].includes(e.type) && typeof e.text !== 'string') return
      const status = starting ? 'running' : e.type === 'brief' ? 'assigned'
        : e.type === 'finish' ? (terminal.has(e.status) ? e.status : 'finished')
        : e.type === 'evidence' && ['succeeded','failed'].includes(e.phase) ? e.phase : null
      const linked = startId && e.type === 'evidence' && tool && status && stop.run(startId).changes
      const id = append.run(Date.now(),e.runId ?? null,e.type.slice(0,64),starting ? '' : text,tool,status,linked ? startId : null).lastInsertRowid
      if (starting) start.run(id)
      return `x:${id}`
    },
    rows({action,query,first,last,offset,limit}) {
      if (action === 'recent') return recent.all(limit,offset)
      if (action === 'search') return search.all(query,limit,offset)
      if (first === last) first = last = completed.get(first)?.id ?? first
      return read.all(first,last,limit)
    },
  }
}

export function taskMeta({id,at,kind,tool,status}) {
  if (kind === 'brief') return {ref:`x:${id}`,at,kind,action:'brief',status:'assigned'}
  if (kind === 'finish') return {ref:`x:${id}`,at,kind,action:'handoff',status:terminal.has(status) ? status : 'finished'}
  return {ref:`x:${id}`,at,kind,tool,status,action:actions.get(tool)}
}
