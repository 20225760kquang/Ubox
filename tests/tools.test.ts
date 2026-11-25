import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/main/agent/memory/store'
import { SkillLibrary } from '../src/main/agent/skills'
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { runTool, toolSpecs, type ToolContext } from '../src/main/agent/tools/index'

let ctx: ToolContext

beforeEach(() => {
  ctx = {
    db: new Db(':memory:'),
    llm: {} as ToolContext['llm'],
    browser: {} as ToolContext['browser'],
    memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
    skills: new SkillLibrary(null)
  }
})

describe('assistant tools', () => {
  it('validates arguments', async () => {
    expect(await runTool('search_memory', '{"limit":5000}', ctx)).toMatch(/Tham số không hợp lệ/)
    expect(await runTool('nope', '{}', ctx)).toMatch(/không tồn tại/)
    expect(await runTool('search_memory', 'not json', ctx)).toMatch(/JSON/)
  })

  it('exposes JSON schemas without the $schema key', () => {
    const specs = toolSpecs()
    expect(specs.map((s) => s.type === 'function' && s.function.name)).toContain('manage_jobs')
    for (const s of specs) if (s.type === 'function') expect(s.function.parameters).not.toHaveProperty('$schema')
  })

  it('manage_jobs creates, finds by name, pauses and removes jobs; refuses in background runs', async () => {
    const { Scheduler } = await import('../src/main/agent/cron/scheduler')
    const noop = async (): Promise<never> => Promise.reject(new Error('unused'))
    const jobs = new Scheduler({ db: ctx.db, runAgent: noop, notify: () => {}, changed: () => {} })
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'list' }), ctx)).toMatch(/Không khả dụng/)
    ctx.jobs = jobs
    const created = await runTool(
      'manage_jobs',
      JSON.stringify({ action: 'create', name: 'Tóm tắt sáng', schedule: 'every day at 8am', prompt: 'Tóm tắt tin chưa đọc' }),
      ctx
    )
    expect(created).toMatch(/Đã tạo/)
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'pause', job: 'tóm tắt sáng' }), ctx)).toMatch(/tạm dừng/)
    expect(ctx.db.listJobs()[0]).toMatchObject({ enabled: false, schedule: { kind: 'cron', expr: '0 8 * * *' } })
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'create', schedule: 'khi nào rảnh', prompt: 'x' }), ctx)).toMatch(/Lỗi: Lịch/)
    expect(await runTool('manage_jobs', JSON.stringify({ action: 'remove', job: 'Tóm tắt sáng' }), ctx)).toMatch(/Đã xoá/)
    expect(ctx.db.listJobs()).toEqual([])
  })
  it('a job made in a chat reports back there (Hermes origin), and the choice can change or fall back to the app', async () => {
    const { Scheduler } = await import('../src/main/agent/cron/scheduler')
    const noop = async (): Promise<never> => Promise.reject(new Error('unused'))
    const jobs = new Scheduler({ db: ctx.db, runAgent: noop, notify: () => {}, changed: () => {} })
    const create = (origin?: { channel: 'chat' | 'telegram'; conversationId: string | null }) =>
      runTool('manage_jobs', JSON.stringify({ action: 'create', schedule: 'every 3h', prompt: 'x' }), { ...ctx, jobs, origin })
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
