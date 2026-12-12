import { createHash } from 'node:crypto'
import { mkdirSync, closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex')

// DSH is the transcript. The checkpoint locates an acknowledged boundary only;
// no MCP addresses, credentials, arguments, prompt text or responses live here.
export function sessionStore(root, namespace = []) {
  let db
  const memory = new Map()
  function connect() {
    if (!db) {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      const path = join(root, 'sessions-v1.sqlite')
      closeSync(openSync(path, 'a', 0o600))
      db = new DatabaseSync(path)
      db.exec(`PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS checkpoints(
        scope TEXT PRIMARY KEY, value TEXT NOT NULL, touched INTEGER NOT NULL)`)
    }
    return db
  }
  const scope = key => digest([namespace, key])
  return {
    get(key) {
      if (!root) return memory.get(key)
      const row = connect().prepare('SELECT value FROM checkpoints WHERE scope=?').get(scope(key))
      if (!row) return
      return JSON.parse(row.value)
    },
    put(key, value) {
      if (!root) { memory.set(key, value); return }
      connect().prepare('INSERT OR REPLACE INTO checkpoints VALUES (?,?,?)').run(scope(key), JSON.stringify(value), Date.now())
    },
    forget(key) {
      if (!root) memory.delete(key)
      else connect().prepare('DELETE FROM checkpoints WHERE scope=?').run(scope(key))
    },
    close() { db?.close(); db = undefined; memory.clear() },
  }
}
