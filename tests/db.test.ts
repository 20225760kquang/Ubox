import { beforeEach, describe, expect, it } from 'vitest'
import { Db, MAX_ROWS, toFtsQuery } from '../src/main/db'
import { newItem } from './helpers'

let db: Db
beforeEach(() => {
  db = new Db(':memory:')
})

describe('Db', () => {
  it('inserts once and reports only new items', () => {
    const a = newItem()
    expect(db.insertItems([a])).toHaveLength(1)
    expect(db.insertItems([a, newItem()])).toHaveLength(1)
    expect(db.listItems()).toHaveLength(2)
  })

  it('searches without diacritics and by prefix', () => {
    db.insertItems([newItem({ text: 'Chiều nay họp lúc 3h nhé' }), newItem({ text: 'ăn trưa không' })])
    expect(db.search('hop').map((i) => i.text)).toEqual(['Chiều nay họp lúc 3h nhé'])
    expect(db.search('chie')).toHaveLength(1)
    expect(db.search('   ')).toEqual([])
  })

  it('treats FTS syntax in user input as plain text', () => {
    db.insertItems([newItem({ text: 'a "quoted" OR word' })])
    expect(() => db.search('"quoted" OR NEAR(')).not.toThrow()
    expect(toFtsQuery('a "b"')).toBe('"a"* """b"""*')
  })

  it('filters and caps list size', () => {
    db.insertItems(Array.from({ length: MAX_ROWS + 20 }, () => newItem()))
    db.insertItems([newItem({ source: 'facebook', kind: 'notification', threadId: 'facebook' })])
    expect(db.listItems({ limit: 10_000 })).toHaveLength(MAX_ROWS)
    expect(db.listItems({ source: 'facebook' })).toHaveLength(1)
  })

  it('returns a thread oldest first and marks it read', () => {
    db.insertItems([newItem({ text: 'một' }), newItem({ text: 'hai' }), newItem({ threadId: 'other' })])
    expect(db.getThread('telegram', 'chat1').map((i) => i.text)).toEqual(['một', 'hai'])
    db.markThreadRead('telegram', 'chat1')
    expect(db.listItems({ unreadOnly: true }).map((i) => i.threadId)).toEqual(['other'])
  })

  it('finds due reminders only for urgent or needs-reply unread items, once', () => {
    const [a, b, c] = db.insertItems([newItem(), newItem(), newItem()])
    db.setClassification(a.id, 'needs_reply', 'hỏi lịch', true)
    db.setClassification(b.id, 'fyi', '', false)
    db.setClassification(c.id, 'urgent', 'gấp', false)
    const due = db.dueReminders(Date.now())
    expect(due.map((i) => i.id).sort()).toEqual([a.id, c.id].sort())
    db.markReminded(due.map((i) => i.id))
    expect(db.dueReminders(Date.now())).toEqual([])
  })

  it('skips outgoing messages when classifying', () => {
    db.insertItems([newItem({ fromMe: true }), newItem()])
    expect(db.unclassified()).toHaveLength(1)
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
