import { describe, expect, it } from 'vitest'
import { telegramToItem, makeTransport } from '../src/main/connectors/telegram'
import { notificationToItem } from '../src/main/connectors/social'
import { resolveProxy } from '../src/main/net'

describe('telegramToItem', () => {
  const base = {
    accountId: '42',
    chatId: '-100123',
    messageId: 7,
    chatTitle: 'Lớp KTPM',
    senderName: 'Minh',
    out: false,
    text: 'Nộp báo cáo trước thứ 6',
    date: 1_700_000_000,
    hasMedia: false,
    unread: true
  }

  it('normalizes an incoming message', () => {
    expect(telegramToItem(base)).toMatchObject({
      id: 'telegram:42:-100123:7',
      threadId: '-100123',
      sender: 'Minh',
      ts: 1_700_000_000_000,
      unread: true,
      fromMe: false
    })
  })

  it('marks outgoing messages read and from me', () => {
    expect(telegramToItem({ ...base, out: true })).toMatchObject({ fromMe: true, unread: false, sender: 'Tôi' })
  })

  it('labels media-only messages', () => {
    expect(telegramToItem({ ...base, text: '', hasMedia: true }).text).toBe('[Tệp đính kèm]')
  })
})

describe('makeTransport', () => {
  it('builds HTTP and SOCKS transports and rejects others', () => {
    expect(makeTransport('')).toBeUndefined()
    expect(makeTransport('http://118.70.7.230:80')?.constructor.name).toBe('HttpProxyTransport')
    expect(makeTransport('socks5://127.0.0.1:1080')?.constructor.name).toBe('SocksTransport')
    expect(() => makeTransport('ftp://x:1')).toThrow()
  })
})

describe('notificationToItem', () => {
  it('dedupes the same notification within a minute', () => {
    const t = 1_700_000_040_000
    const a = notificationToItem('facebook', { title: 'Facebook', body: 'An đã bình luận', ts: t })
    const b = notificationToItem('facebook', { title: 'Facebook', body: 'An đã bình luận', ts: t + 5000 })
    const c = notificationToItem('facebook', { title: 'Facebook', body: 'Bình đã thích', ts: t })
    expect(a.id).toBe(b.id)
    expect(a.id).not.toBe(c.id)
    expect(a).toMatchObject({ kind: 'notification', threadId: 'facebook', threadTitle: 'Facebook' })
  })
})

describe('resolveProxy', () => {
  const env = { HTTPS_PROXY: 'http://proxy.env:80' } as NodeJS.ProcessEnv
  it('prefers the setting, honours direct, and skips localhost', () => {
    expect(resolveProxy('https://api.x/v1', 'http://118.70.7.230:80', env)).toBe('http://118.70.7.230:80')
    expect(resolveProxy('https://api.x/v1', '', env)).toBe('http://proxy.env:80')
    expect(resolveProxy('https://api.x/v1', 'direct', env)).toBeNull()
    expect(resolveProxy('http://localhost:11434/v1', 'http://p:1', env)).toBeNull()
  })
})
