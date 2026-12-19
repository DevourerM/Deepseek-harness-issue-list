import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { createStore } from '../store.js'

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-issues-'))
  t.after(async () => {
    assert.equal(dirname(dir), tmpdir())
    assert.match(basename(dir), /^dsh-issues-\w{6}$/)
    await rm(dir, { recursive: true })
  })
  return dir
}

const body = '# 验收\n- [ ] 修复\n![示例](data:image/png;base64,AAAA)'
const create = { action: 'create', title: '  修复登录  ', body }
const get = { action: 'get', id: 1 }
const list = { action: 'list' }
const update = { action: 'update', id: 1, version: 1 }

test('跨会话持久化；不同工作区独立编号，不按路径解析标识', async t => {
  const dir = await setup(t)
  const run = createStore(dir)
  const ssh = `../ssh:' OR 1=1 --`
  const issue = await run(ssh, create, 'user')
  assert.equal(issue.id, 1)
  assert.equal(issue.author, 'user')
  assert.equal(issue.priority, 'P2')
  assert.equal(issue.title, '修复登录')
  assert.equal(issue.body, body)
  assert.deepEqual(await createStore(dir)(ssh, get, 'agent'), issue)
  assert.deepEqual(await run('local', list, 'agent'), { issues: [] })
  await assert.rejects(run('local', update, 'user'), /不存在/)
  assert.equal((await run('local', { ...create, title: '不同' }, 'agent')).id, 1)
  const summary = await run(ssh, list, 'agent')
  assert.equal(summary.issues.length, 1)
  assert.equal(summary.issues[0].title, issue.title)
  assert.ok(!('body' in summary.issues[0]))
})

test('用户建单 → Agent 标记完成 → 用户编辑和重开，保留正文、来源与时间', async t => {
  const run = createStore(await setup(t))
  const a = await run('x', create, 'user')
  const b = await run('x', { ...update, status: 'closed' }, 'agent')
  assert.equal(b.author, 'user')
  assert.equal(b.updatedBy, 'agent')
  assert.equal(b.body, a.body)
  assert.ok(Date.parse(b.closedAt) >= Date.parse(a.createdAt))
  assert.equal(b.updatedAt, b.closedAt)
  const c = await run('x', { ...update, version: 2, priority: 'P0' }, 'user')
  assert.equal(c.closedAt, b.closedAt)
  assert.equal(c.priority, 'P0')
  const d = await run('x', { ...update, version: 3, status: 'open' }, 'user')
  assert.equal(d.closedAt, null)
  assert.equal(d.createdAt, a.createdAt)
  assert.deepEqual(await run('x', { ...update, version: 4, status: 'open' }, 'user'), d)
})

test('双写竞争只允许一个版本成功，并行新建编号无重复', async t => {
  const dir = await setup(t)
  const runs = [createStore(dir), createStore(dir)]
  const all = await Promise.all(Array.from({length: 30}, (_,i) => runs[i%2]('x', create, 'user')))
  assert.equal(new Set(all.map(x => x.id)).size, 30)
  const both = await Promise.allSettled(runs.map((run,i) => run('x', { ...update, title: String(i) }, 'agent')))
  assert.equal(both.filter(x => x.status === 'fulfilled').length, 1)
  assert.match(both.find(x => x.status === 'rejected').reason.message, /冲突/)
  assert.equal((await runs[0]('x', get, 'user')).version, 2)
})

test('非法输入失败后不影响后续写入', async t => {
  const run = createStore(await setup(t))
  await assert.rejects(run('', create, 'user'))
  for (const patch of [{ title: ' ' }, { title: 'x\ny' }, { priority: 'P4' }, { status: null },
    { body: '中'.repeat(1_400_000) }, { action: 'delete' }]) {
    await assert.rejects(run('x', { ...create, ...patch }, 'agent'))
  }
  assert.equal((await run('x', create, 'user')).id, 1)
  await assert.rejects(run('x', { ...update, version: undefined }, 'user'), /冲突/)
})
