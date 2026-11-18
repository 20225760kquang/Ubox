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

  it('manage_jobs creates, finds by name, pauses and removes jobs; refuses in background runs', async () => {
    const { Scheduler } = await import('../src/main/agent/scheduler')
    const noop = async (): Promise<never> => Promise.reject(new Error('unused'))
    const jobs = new Scheduler({ db: ctx.db, runAgent: noop, summarize: noop, read: noop, readPost: noop, notify: () => {}, changed: () => {} })
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'list' }), ctx)).toMatch(/Không khả dụng/)
    ctx.jobs = jobs
    const created = await runTool(
      'manage_jobs',
      JSON.stringify({ action: 'create', kind: 'prompt', name: 'Tóm tắt sáng', schedule: 'every day at 8am', prompt: 'Tóm tắt tin chưa đọc' }),
      ctx
    )
    expect(created).toMatch(/Đã tạo/)
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'pause', job: 'tóm tắt sáng' }), ctx)).toMatch(/tạm dừng/)
    expect(ctx.db.listJobs()[0]).toMatchObject({ enabled: false, schedule: { kind: 'cron', expr: '0 8 * * *' } })
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'create', kind: 'prompt', schedule: 'khi nào rảnh', prompt: 'x' }), ctx)).toMatch(/Lỗi: Lịch/)
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'remove', job: 'Tóm tắt sáng' }), ctx)).toMatch(/Đã xoá/)
    expect(ctx.db.listJobs()).toEqual([])
  })
  it('a job made in a chat reports back there (Hermes origin), and the choice can change or fall back to the app', async () => {
    const { Scheduler } = await import('../src/main/agent/scheduler')
    const noop = async (): Promise<never> => Promise.reject(new Error('unused'))
    const jobs = new Scheduler({ db: ctx.db, runAgent: noop, summarize: noop, read: noop, readPost: noop, notify: () => {}, changed: () => {} })
    const create = (origin?: { channel: 'chat' | 'telegram'; conversationId: string | null }) =>
      runTool('manage_jobs', JSON.stringify({ action: 'create', kind: 'prompt', schedule: 'every 3h', prompt: 'x' }), { ...ctx, jobs, origin })
    await create({ channel: 'chat', conversationId: 'conv-9' })
    await create({ channel: 'telegram', conversationId: null })
    const out = await create()
    expect(ctx.db.listJobs().map((j) => j.deliver)).toEqual([
      { channel: 'chat', conversationId: 'conv-9' },
      { channel: 'telegram', conversationId: null },
      { channel: 'chat', conversationId: null }
    ])
    expect(out).toContain('báo vào phiên chat trong app')
    const [first] = ctx.db.listJobs()
    expect(jobs.update(first.id, { deliver: { channel: 'telegram', conversationId: 'conv-9' } }).deliver).toEqual({ channel: 'telegram', conversationId: 'conv-9' })
    // anything unexpected from the renderer falls back to the app
    expect(jobs.update(first.id, { deliver: { channel: 'sms', conversationId: 42 } as never }).deliver).toEqual({ channel: 'chat', conversationId: null })
  })
})
