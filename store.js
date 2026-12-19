import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// No project paths or SSH credentials enter this layer. All statements bind the
// workspace explicitly, including the allocation of human-friendly issue IDs.
const schema = `CREATE TABLE IF NOT EXISTS issues (
  workspace TEXT NOT NULL, id INTEGER NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, priority TEXT NOT NULL, status TEXT NOT NULL,
  author TEXT NOT NULL, updatedBy TEXT NOT NULL, version INTEGER NOT NULL,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, closedAt TEXT,
  PRIMARY KEY (workspace, id)
) STRICT`
const summary = 'id,title,priority,status,author,updatedBy,version,createdAt,updatedAt,closedAt'

function fields(input, previous) {
  const { title = previous?.title, body = previous?.body ?? '',
    priority = previous?.priority ?? 'P2', status = previous?.status ?? 'open' } = input
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 200 || /[\r\n\0]/.test(title)) {
    throw Error('标题须为 1–200 字的单行文本')
  }
  if (typeof body !== 'string' || body.includes('\0') || Buffer.byteLength(body) > 4 * 1024 * 1024) {
    throw Error('正文须为不超过 4 MiB 的 Markdown 文本（含图片）')
  }
  if (!['P0','P1','P2','P3'].includes(priority)) throw Error('优先级须为 P0–P3')
  if (!['open','closed'].includes(status)) throw Error('状态须为 open 或 closed')
  return { title: title.trim(), body, priority, status }
}

function execute(db, workspace, input, actor) {
  const { action, id, version } = input
  if (action === 'list') {
    const issues = db.prepare(`SELECT ${summary} FROM issues WHERE workspace=? ORDER BY id DESC`).all(workspace)
    return { issues: issues.map(row => ({ ...row })) }
  }
  if (!['create','get','update'].includes(action)) throw Error('未知 Issue 操作')
  const now = new Date().toISOString()
  if (action === 'create') {
    const { title, body, priority, status } = fields(input)
    return { ...db.prepare(`INSERT INTO issues
      (workspace,id,title,body,priority,status,author,updatedBy,version,createdAt,updatedAt,closedAt)
      SELECT ?,COALESCE(MAX(id),0)+1,?,?,?,?,?,?,1,?,?,? FROM issues WHERE workspace=?
      RETURNING ${summary},body`).get(workspace, title, body, priority, status, actor, actor,
        now, now, status === 'closed' ? now : null, workspace) }
  }
  if (!Number.isSafeInteger(id) || id < 1) throw Error('Issue 编号须为正整数')
  const issue = db.prepare(`SELECT ${summary},body FROM issues WHERE workspace=? AND id=?`).get(workspace,id)
  if (!issue) throw Error(`当前工作区不存在 Issue #${id}`)
  if (action === 'get') return { ...issue }
  if (version !== issue.version) throw Error(`Issue #${id} 版本冲突，请重新读取后合并修改`)
  const next = fields(input, issue)
  if (Object.keys(next).every(key => next[key] === issue[key])) return { ...issue }
  const closedAt = next.status === 'closed' ? issue.closedAt ?? now : null
  return { ...db.prepare(`UPDATE issues SET title=?,body=?,priority=?,status=?,updatedBy=?,
    version=version+1,updatedAt=?,closedAt=? WHERE workspace=? AND id=? RETURNING ${summary},body`)
    .get(next.title,next.body,next.priority,next.status,actor,now,closedAt,workspace,id) }
}

export function createStore(directory) {
  return async (workspace, input, actor) => {
    if (typeof workspace !== 'string' || !workspace.trim() || workspace.includes('\0')) throw Error('请先选择工作区')
    if (!['agent','user'].includes(actor)) throw Error('未知操作来源')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(join(directory,'issues.sqlite'), { timeout: 500 })
    try {
      db.exec(schema)
      // Hold the writer lock from version check to commit, even across hosts.
      const write = input.action === 'update' || input.action === 'create'
      if (write) db.exec('BEGIN IMMEDIATE')
      const result = execute(db, workspace, input, actor)
      if (write) db.exec('COMMIT')
      return result
    } finally {
      db.close() // rolls back any uncommitted transaction
    }
  }
}
