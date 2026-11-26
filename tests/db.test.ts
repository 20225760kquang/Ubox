import { beforeEach, describe, expect, it } from 'vitest'
import { Db, toFtsQuery } from '../src/main/desktop/db'

let db: Db
beforeEach(() => {
  db = new Db(':memory:')
})

describe('Db', () => {
  it('turns user input into a safe FTS query', () => {
    expect(toFtsQuery('a "b"')).toBe('"a"* """b"""*')
    expect(toFtsQuery('   ')).toBeNull()
  })

  it('keeps several accounts of a platform and orders them', () => {
    const a = db.addService({ recipe: 'gmail', name: 'Gmail công ty' })
    const b = db.addService({ recipe: 'gmail', name: 'Gmail cá nhân' })
    expect(db.listServices().map((s) => s.name)).toEqual(['Gmail công ty', 'Gmail cá nhân'])
    db.reorderServices([b.id, a.id])
    db.updateService(a.id, { enabled: false, url: '' })
    expect(db.listServices()).toMatchObject([{ id: b.id }, { id: a.id, enabled: false, url: null }])
    db.removeService(a.id)
    expect(db.getService(a.id)).toBeUndefined()
  })

  it('stores a workspace icon, empty by default', () => {
    const w = db.addWorkspace('Học tập')
    expect(db.listWorkspaces()[0].icon).toBe('')
    db.setWorkspaceIcon(w.id, 'data:image/png;base64,AA==')
    expect(db.listWorkspaces()[0]).toMatchObject({ name: 'Học tập', icon: 'data:image/png;base64,AA==' })
  })

  it('moves services to every workspace when theirs is deleted', () => {
    const w = db.addWorkspace('Công việc')
    const s = db.addService({ recipe: 'slack', name: 'Slack', workspaceId: w.id })
    expect(db.getService(s.id)?.workspaceId).toBe(w.id)
    db.removeWorkspace(w.id)
    expect(db.getService(s.id)?.workspaceId).toBeNull()
  })

  it('stores chat history per conversation and deletes it with the conversation', () => {
    const c = db.createConversation('Hỏi lịch họp')
    db.addChatMessage(c.id, 'user', 'Mai có họp không?', 1)
    db.addChatMessage(c.id, 'assistant', 'Có, lúc 9h.', 2)
    expect(db.getChat(c.id).map((m) => m.content)).toEqual(['Mai có họp không?', 'Có, lúc 9h.'])
    expect(db.getChat(c.id, 1).map((m) => m.role)).toEqual(['assistant'])
    expect(db.listConversations()[0]).toMatchObject({ id: c.id, updatedAt: 2 })
    db.deleteConversation(c.id)
    expect(db.getChat(c.id)).toEqual([])
  })

  it('lets a title the user typed win over a generated one, and lists newest first', () => {
    const a = db.createConversation('hi')
    expect(db.renameConversation(a.id, 'Lời chào', false)).toBe(true)
    expect(db.renameConversation(a.id, 'Chào hỏi', true)).toBe(true)
    expect(db.renameConversation(a.id, 'Tên tự sinh muộn', false)).toBe(false)
    expect(db.listConversations().find((c) => c.id === a.id)?.title).toBe('Chào hỏi')
    for (let i = 0; i < 20; i++) db.addChatMessage(db.createConversation(`Phiên ${i}`).id, 'user', 'x', Date.now() + 1000 + i)
    const list = db.listConversations(16)
    expect(list).toHaveLength(16)
    expect(list[0].title).toBe('Phiên 19')
    expect(db.listConversations(1000).length).toBeGreaterThanOrEqual(21)
    expect(db.listConversations(Number.NaN).length).toBeGreaterThanOrEqual(21)
  })

  it('stores pasted images with the message', () => {
    const c = db.createConversation('Ảnh')
    db.addChatMessage(c.id, 'user', '', 1, { images: ['data:image/png;base64,AA=='] })
    db.addChatMessage(c.id, 'assistant', 'Logo', 2)
    expect(db.getChat(c.id)).toEqual([
      { role: 'user', content: '', ts: 1, images: ['data:image/png;base64,AA=='] },
      { role: 'assistant', content: 'Logo', ts: 2 }
    ])
  })

  it('merges service option patches and keeps defaults', () => {
    const db = new Db(':memory:')
    const svc = db.addService({ recipe: 'gmail', name: 'Gmail' })
    expect(db.getService(svc.id)?.options.notifications).toBe(true)
    db.updateService(svc.id, { options: { sound: false } })
    expect(db.getService(svc.id)?.options).toMatchObject({ notifications: true, sound: false })
  })
})

describe('Db migration', () => {
  it('drops the old inbox tables, event jobs and inbox reads on open', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const Database = (await import('better-sqlite3')).default
    const dir = mkdtempSync(join(tmpdir(), 'ubox-db-'))
    const file = join(dir, 'unify.db')
    new Db(file).close()
    const raw = new Database(file)
    raw.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, text TEXT);
      INSERT INTO items VALUES ('a', 'old');
      INSERT INTO jobs (id, name, kind, created_at) VALUES ('e', 'old event', 'event', 0), ('p', 'kept', 'prompt', 0);
      INSERT INTO activity (ts, kind, title, dwell_ms) VALUES (0, 'read', 'inbox thread', 0), (0, 'visit', 'page', 0);`)
    raw.close()
    const db = new Db(file)
    expect(db.listJobs().map((j) => j.id)).toEqual(['p'])
    db.close()
    const check = new Database(file)
    expect(check.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'items%'").all()).toEqual([])
    expect(check.prepare('SELECT COUNT(*) AS n FROM activity').get()).toEqual({ n: 0 }) // nothing reads browsing metadata any more
    check.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('Db cron migration', () => {
  it('turns page watches and post follows into cron jobs whose task says what they did, keeping taught criteria', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const Database = (await import('better-sqlite3')).default
    const dir = mkdtempSync(join(tmpdir(), 'ubox-db-'))
    const file = join(dir, 'unify.db')
    const first = new Db(file)
    const svc = first.addService({ recipe: 'facebook', name: 'FB CLB' })
    first.close()
    const raw = new Database(file)
    raw.prepare(
      `INSERT INTO jobs (id, name, kind, schedule, service_id, url, topic, playbook, created_at) VALUES
       ('w', 'Group', 'watch', '{"kind":"interval","minutes":120,"display":"every 2h"}', ?, 'https://www.facebook.com/groups/x', 'học bổng', '- Bỏ tin tuyển dụng', 0),
       ('p', 'Bài', 'post', '{"kind":"interval","minutes":15,"display":"every 15m"}', ?, 'https://www.facebook.com/p/1', '', '', 0)`
    ).run(svc.id, svc.id)
    raw.close()
    const db = new Db(file)
    const [p, w] = db.listJobs().sort((a, b) => a.id.localeCompare(b.id))
    expect(w.prompt).toContain('https://www.facebook.com/groups/x trên dịch vụ "FB CLB"')
    expect(w.prompt).toContain('chủ đề "học bổng"')
    expect(w.prompt).toContain('- Bỏ tin tuyển dụng')
    expect(p.prompt).toMatch(/^Mở bài viết https:\/\/www\.facebook\.com\/p\/1/)
    db.removeService(svc.id) // a cron job no longer belongs to one service
    expect(db.listJobs()).toHaveLength(2)
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('custom apps', () => {
  it('keeps apps added by URL under Others, and removing one keeps its services', () => {
    const db = new Db(':memory:')
    const a = db.addCustomApp({ name: 'Notion', url: 'https://www.notion.so/', icon: '' })
    db.addCustomApp({ name: 'Jira', url: 'https://x.atlassian.net/', icon: 'data:image/png;base64,AA==' })
    expect(db.listCustomApps().map((x) => x.name)).toEqual(['Notion', 'Jira'])
    const svc = db.addService({ recipe: 'custom', name: 'Notion', url: a.url })
    db.removeCustomApp(a.id)
    expect(db.listCustomApps().map((x) => x.name)).toEqual(['Jira'])
    expect(db.getService(svc.id)).toBeDefined()
  })

  it('turns web apps added before Others existed into one entry per address, with their icon', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const Database = (await import('better-sqlite3')).default
    const dir = mkdtempSync(join(tmpdir(), 'ubox-db-'))
    const file = join(dir, 'unify.db')
    const old = new Db(file)
    const n1 = old.addService({ recipe: 'custom', name: 'Notion', url: 'https://www.notion.so/' })
    old.updateService(n1.id, { options: { icon: 'data:image/png;base64,AA==' } })
    old.addService({ recipe: 'custom', name: 'Notion 2', url: 'https://www.notion.so/' })
    old.addService({ recipe: 'facebook', name: 'Facebook' })
    old.close()
    const raw = new Database(file)
    raw.exec('DROP TABLE custom_apps')
    raw.close()
    const db = new Db(file)
    expect(db.listCustomApps()).toMatchObject([{ name: 'Notion', url: 'https://www.notion.so/', icon: 'data:image/png;base64,AA==' }])
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
