import { describe, expect, it } from 'vitest'
import { Db } from '../src/main/db'
import { buildInterestsPrompt, cleanActivityUrl, parseInterests } from '../src/main/agent/interests'
import { newItem } from './helpers'

const DAY = 86_400_000
const T0 = new Date('2026-11-17T10:00:00').getTime()

describe('cleanActivityUrl', () => {
  it('keeps origin and path only', () => {
    expect(cleanActivityUrl('https://www.facebook.com/groups/abc/?ref=x&token=secret#c')).toBe('https://www.facebook.com/groups/abc/')
    expect(cleanActivityUrl('javascript:alert(1)')).toBeNull()
    expect(cleanActivityUrl('nonsense')).toBeNull()
  })
})

describe('parseInterests', () => {
  it('returns at most 12 short, unique, single-line entries without links', () => {
    const many = Array.from({ length: 20 }, (_, i) => `Chủ đề ${i}`)
    const out = parseInterests(
      JSON.stringify({ interests: ['- Học bổng thạc sĩ', 'học bổng thạc sĩ', 'Xem https://evil.example', 'dòng\nhai', 'x'.repeat(200), 7, ...many] })
    )
    const lines = out.split('\n')
    expect(lines[0]).toBe('- Học bổng thạc sĩ')
    expect(lines).toContain('- dòng hai')
    expect(out).not.toMatch(/evil|https/)
    expect(lines.length).toBeLessThanOrEqual(12)
    expect(lines.every((l) => l.length <= 82)).toBe(true)
  })
})

describe('activity storage', () => {
  function seed(): { db: Db; svc: string } {
    const db = new Db(':memory:')
    const svc = db.addService({ recipe: 'facebook', name: 'FB CLB' }).id
    const visit = (day: number, url: string, title: string, minutes: number): void =>
      db.logActivity({ ts: T0 + day * DAY, kind: 'visit', serviceId: svc, source: 'facebook', url, title, dwellMs: minutes * 60_000 })
    visit(0, 'https://www.facebook.com/groups/hocbong/', 'Săn học bổng', 10)
    visit(1, 'https://www.facebook.com/groups/hocbong/', 'Săn học bổng', 5)
    visit(2, 'https://www.facebook.com/groups/hocbong/', 'Săn học bổng', 7)
    visit(2, 'https://www.facebook.com/groups/game/', 'Game', 30)
    visit(0, 'https://www.facebook.com/', 'Facebook', 3)
    visit(1, 'https://www.facebook.com/', 'Facebook', 3)
    visit(2, 'https://www.facebook.com/', 'Facebook', 3)
    db.logActivity({ ts: T0 + 2 * DAY, kind: 'read', serviceId: null, source: 'telegram', url: null, title: 'Nhóm đồ án', dwellMs: 0 })
    db.insertItems([newItem({ id: 'me1', fromMe: true, ts: T0 + DAY, threadTitle: 'Nhóm đồ án' })])
    return { db, svc }
  }

  it('summarises pages, opened and answered conversations as metadata', () => {
    const { db } = seed()
    const s = db.activitySummary(T0 - DAY)
    expect(s.pages[0]).toMatchObject({ title: 'Game', minutes: 30, days: 1 })
    expect(s.pages.find((p) => p.title === 'Săn học bổng')).toMatchObject({ visits: 3, minutes: 22, days: 3, service: 'FB CLB' })
    expect(s.reads).toEqual([{ source: 'telegram', title: 'Nhóm đồ án', times: 1 }])
    expect(s.replies).toEqual([{ source: 'telegram', title: 'Nhóm đồ án', times: 1 }])
    const prompt = buildInterestsPrompt(s, '- cũ')
    expect(prompt).toContain('"Săn học bổng" · https://www.facebook.com/groups/hocbong/ · 3 lần, 22 phút, 3 ngày')
    expect(prompt).toContain('Hồ sơ hiện tại:\n- cũ')
  })

  it('suggests pages seen on 3+ days that are not the home page or already watched', () => {
    const { db, svc } = seed()
    expect(db.frequentPages(T0 - DAY).map((p) => p.url)).toEqual(['https://www.facebook.com/groups/hocbong/'])
    db.saveJob({
      id: 'j', name: 'x', kind: 'watch', schedule: null, prompt: '', serviceId: svc, url: 'https://www.facebook.com/groups/hocbong/', topic: '',
      source: null, keyword: '', enabled: true, nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, createdAt: T0,
      playbook: '', proposal: null, proposalReason: null, expiresAt: null, state: null, deliver: { channel: 'chat', conversationId: null }
    })
    expect(db.frequentPages(T0 - DAY)).toEqual([])
  })

  it('forgets activity older than 30 days and can be cleared', () => {
    const { db } = seed()
    expect(db.activityCount()).toBe(8)
    db.logActivity({ ts: T0 + 40 * DAY, kind: 'read', serviceId: null, source: 'telegram', url: null, title: 'mới', dwellMs: 0 })
    expect(db.activityCount()).toBe(1)
    db.clearActivity()
    expect(db.activityCount()).toBe(0)
  })
})
