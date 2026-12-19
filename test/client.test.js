import test from 'node:test'
import assert from 'node:assert/strict'

test('the shipped client registers Start and /issue; selection appends a safe reference only to the original draft', async t => {
  let module, tab, command, pending, slot, header, current = { ctx: {} }
  const drafts = [], cleanup = []
  globalThis.window = {
    __ModuleLoader__: { load(value) { module = value } },
    __DSH_TRANSPORT__: { async fetch(path, options) {
      assert.equal(path, '/api/project-issues/run')
      assert.deepEqual(JSON.parse(options.body), { sessionId: 's', action: 'list' })
      return Response.json({ ok: true, value: { issues: [
        { id: 1, title: 'closed', status: 'closed', priority: 'P0' },
        { id: 2, title: 'untrusted', status: 'open', priority: 'P1' },
      ] } })
    } },
  }
  t.after(() => { for (const fn of cleanup.reverse()) fn?.(); delete globalThis.window })
  await import('../client.js')
  assert.equal(module.id, 'dsh-project-issues')
  const plugin = module.factory(name => { assert.equal(name, 'react'); return {} })
  const locales = {}
  const ctx = {
    effect(fn) { cleanup.push(fn()) },
    locale: { register(ns, lang, dict) { if (lang === 'zh') locales[ns] = dict }, bind: ns => k => locales[ns][k] },
    sessions: { binding: () => current },
    timer: { timeout(fn) { pending = fn } },
    conversation: { input: { requestDraftInitialization(binding, data) { drafts.push(data); return 'applied' } } },
    sidebarRightTabs: { register(value) { tab = value } },
    commandUi: { register(value) { command = value; return () => {} }, dismiss() {} },
    sidebarRight: {},
    slots: { inject(name, fn) { fn() }, register(def) { if(def.name==='conversation.session.header.actions') header=def; else slot = def } },
  }
  for (const service of plugin.inject) assert.ok(ctx[service], service)
  plugin.apply(ctx)
  assert.equal(tab.guide[0].title(), 'Issues')
  assert.equal(slot.key, tab.id)
  assert.equal(header.label(), 'Issues')
  assert.equal(command.name, 'issue')
  const session = { sessionId: 's' }
  const choices = await command.ui.options(session, new AbortController().signal)
  assert.deepEqual(choices.map(x => x.id), ['2', '1'])
  command.ui.onSelect(choices[0], session)
  pending()
  assert.equal(drafts[0].whenDraftExists, 'append')
  assert.match(drafts[0].prompt, /project_issue.*#2/)
  assert.doesNotMatch(drafts[0].prompt, /untrusted/)
  command.ui.onSelect(choices[1], session)
  current = null
  pending()
  assert.equal(drafts.length, 1)
})
