import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'project-issues-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const projects = [
    { id: 'local', sessionIds: ['local-session'] },
    { id: 'ssh-mount', sessionIds: ['ssh-session', 'other-session'] },
  ]
  let route, tool
  apply({
    profileContext: { dir },
    workspaceRegistry: { get: id => projects.find(p => p.id === id), list: () => projects },
    connection: { fetch: { register(def) { route = def; return () => {} } } },
    tools: { register(def) { tool = def; return () => {} } },
    effect: setup => t.after(setup()),
  })
  assert.equal(route.path, '/api/project-issues/run')
  assert.deepEqual(route.methods, ['POST'])
  assert.equal(tool.name, 'project_issue')
  assert.equal(tool.host, 'independent')
  assert.equal(tool.parameters.properties.workspaceId, undefined)
  async function user(input, status = 200) {
    const response = await route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    }))
    assert.equal(response.status, status)
    const result = await response.json()
    assert.equal(result.ok, status === 200)
    return result.ok ? result.value : result.error.message
  }
  async function agent(args, id = 'ssh-session') {
    const value = await tool.execute(args, { agent: { id } })
    return JSON.parse(tool.output.render(args, value)[0].text)
  }
  return { user, agent }
}

test('new-session UI and grouped agents share the authoritative workspace only', async t => {
  const { user, agent } = await fixture(t)
  const issue = await user({ workspaceId: 'ssh-mount', action: 'create', title: 'SSH', author: 'agent' })
  assert.equal(issue.author, 'user')
  assert.deepEqual(await agent({ action: 'get', id: issue.id }, 'other-session'), issue)
  assert.deepEqual(await agent({ action: 'list' }, 'local-session'), { issues: [] })
  const second = await agent({ action: 'create', title: 'Local' }, 'local-session')
  assert.equal(second.author, 'agent')
  assert.deepEqual(await user({ sessionId: 'local-session', action: 'get', id: second.id }), second)
  for (const fields of [{}, { workspaceId: 'bogus' }, { sessionId: 'stale', workspaceId: 'local' },
    { sessionId: 'ssh-session', workspaceId: 'local' }]) {
    assert.match(await user({ ...fields, action: 'list' }, 400), /工作区/)
  }
  await assert.rejects(agent({ action: 'list' }, 'ungrouped'), /工作区/)
  for (const fields of [{ workspaceId: 'local' }, { sessionId: 'local-session' }]) {
    await assert.rejects(agent({ action: 'list', ...fields }), /参数/)
  }
})

test('editing and closing keep inline images out of tool values but intact on disk', async t => {
  const { user, agent } = await fixture(t)
  const sessionId = 'ssh-session'
  const body = '![A](data:image/png;base64,QUJD)\n![B](DATA:image/webp;base64,RGVm)'
  const { id, version } = await user({ sessionId, action: 'create', title: 'Screens', body })
  const view = await agent({ action: 'get', id })
  assert.equal(view.body, '![A]({{issue-image:1}})\n![B]({{issue-image:2}})')
  const update = { action: 'update', id, version }
  await assert.rejects(agent({ ...update, body: 'oops' }), /占位符/)
  await assert.rejects(agent({ ...update, body: view.body + view.body }), /占位符/)
  const edited = await agent({ ...update, body: view.body + '\nOK' })
  await assert.rejects(agent({ ...update, body: view.body }), /冲突/)
  const done = await agent({ ...update, version: edited.version, status: 'closed' })
  assert.equal(done.body, view.body + '\nOK')
  assert.equal(done.status, 'closed')
  const stored = await user({ sessionId, action: 'get', id })
  assert.equal(stored.body, body + '\nOK')
  assert.equal(stored.updatedBy, 'agent')
})

test('agent can page through long Markdown without including image data', async t => {
  const { user, agent } = await fixture(t)
  const prefix = '文'.repeat(13000)
  const { id } = await user({ workspaceId: 'ssh-mount', action: 'create', title: 'Long',
    body: prefix + '![image](data:image/jpeg;base64,' + 'a'.repeat(200000) + ')' })
  const first = await agent({ action: 'get', id })
  const last = await agent({ action: 'get', id, offset: first.nextOffset })
  assert.equal(first.body + last.body, prefix + '![image]({{issue-image:1}})')
  assert.equal(last.nextOffset, undefined)
})
