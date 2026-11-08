import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/db'
import { Registry } from '../src/main/connectors/registry'
import { PendingStore } from '../src/main/ai/pending'
import { runTool, toolSpecs, type ToolContext } from '../src/main/ai/tools'
import type { Connector } from '../src/main/connectors/types'
import { newItem } from './helpers'

let ctx: ToolContext
const send = vi.fn(async () => {})

beforeEach(() => {
  send.mockClear()
  const db = new Db(':memory:')
  const registry = new Registry(db)
  const telegram: Connector = {
    source: 'telegram',
    status: () => ({ state: 'connected' }),
    start: async () => {},
    stop: async () => {},
    send
  }
  registry.register(telegram)
  db.insertItems([
    newItem({ id: 'tg1', text: 'Mai họp lúc 9h được không?' }),
    newItem({ id: 'fb1', source: 'facebook', kind: 'notification', threadId: 'facebook', text: 'An đã nhắc đến bạn' })
  ])
  ctx = { db, registry, pending: new PendingStore(), llm: {} as ToolContext['llm'], browser: {} as ToolContext['browser'] }
})

describe('assistant tools', () => {
  it('send_message only queues an action for approval', async () => {
    const out = await runTool('send_message', JSON.stringify({ item_id: 'tg1', text: 'Ok 9h nhé' }), ctx)
    expect(out).toMatch(/chờ người dùng duyệt/)
    expect(send).not.toHaveBeenCalled()
    expect(ctx.pending.list()).toMatchObject([{ source: 'telegram', threadId: 'chat1', text: 'Ok 9h nhé' }])
  })

  it('refuses to queue sends for social sources', async () => {
    const out = await runTool('send_message', JSON.stringify({ item_id: 'fb1', text: 'hi' }), ctx)
    expect(out).toMatch(/Không thể gửi tự động/)
    expect(ctx.pending.list()).toEqual([])
  })

  it('searches the local inbox', async () => {
    expect(await runTool('search_items', '{"query":"hop"}', ctx)).toContain('Mai họp lúc 9h')
  })

  it('validates arguments', async () => {
    expect(await runTool('list_unread', '{"limit":5000}', ctx)).toMatch(/Tham số không hợp lệ/)
    expect(await runTool('nope', '{}', ctx)).toMatch(/không tồn tại/)
    expect(await runTool('search_items', 'not json', ctx)).toMatch(/JSON/)
  })

  it('exposes JSON schemas without the $schema key', () => {
    const specs = toolSpecs()
    expect(specs.map((s) => s.type === 'function' && s.function.name)).toContain('send_message')
    for (const s of specs) if (s.type === 'function') expect(s.function.parameters).not.toHaveProperty('$schema')
  })
})
