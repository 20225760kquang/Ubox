import { readJobPrompt } from '../src/shared/cron-templates'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/main/agent/memory'
import { SkillLibrary } from '../src/main/agent/skills'
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { runTool, toolSpecs, type ToolContext } from '../src/main/agent/tools/index'
import { CAPTURE_FN, EDITABLE_FOCUS_JS, FOCUS_JS, ITEM_LINK, LINK_OF, READ_JS } from '../src/main/agent/browser/dom'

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
    // What only the agent needs stays out of the instruction the user reads, and survives a new instruction
    await runTool('manage_jobs', JSON.stringify({ action: 'update', job: 'Tóm tắt sáng', notes: 'Dịch vụ dự phòng: id 1d5a' }), ctx)
    await runTool('manage_jobs', JSON.stringify({ action: 'update', job: 'Tóm tắt sáng', prompt: 'Tóm tắt mail' }), ctx)
    expect(readJobPrompt(ctx.db.listJobs()[0].prompt)).toMatchObject({ instruction: 'Tóm tắt mail', notes: 'Dịch vụ dự phòng: id 1d5a' })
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

describe('browser scripts', () => {
  it('cites links without per-view tracking, and tells a post link from a profile', () => {
    const linkOf = new Function(`return ${LINK_OF}`)() as (a: unknown) => string
    const a = (href: string) => ({ href: new URL(href, 'https://www.facebook.com/').href, getAttribute: () => href })
    const post = 'https://www.facebook.com/groups/dhbachkhoahn/posts/123/'
    expect(linkOf(a(`${post}?__cft__[0]=AZX&__tn__=%2CO%2CP-R#?eef`))).toBe(post)
    expect(linkOf(a('https://mail.google.com/mail/u/0/#inbox/FMfcg'))).toBe('https://mail.google.com/mail/u/0/#inbox/FMfcg')
    expect(linkOf(a('https://www.youtube.com/watch?v=abc&utm_source=x'))).toBe('https://www.youtube.com/watch?v=abc')
    expect(linkOf(a('#'))).toBe('')
    expect(linkOf(a('javascript:void(0)'))).toBe('')
    const item = new Function(`return ${ITEM_LINK}`)() as RegExp
    expect([post, 'https://www.facebook.com/permalink.php?story_fbid=1&id=2', 'https://x.com/a/status/9', 'https://www.threads.com/@dng_o.km/post/DFRabc123'].every((u) => item.test(u))).toBe(true)
    expect(item.test('https://www.facebook.com/profile.php?id=100')).toBe(false)
    expect(item.test('https://www.facebook.com/groups/dhbachkhoahn/')).toBe(false)
    expect(item.test('https://www.threads.com/@dng_o.km')).toBe(false)
    for (const js of [READ_JS, CAPTURE_FN, FOCUS_JS, EDITABLE_FOCUS_JS]) expect(() => new Function(`return ${js}`)).not.toThrow()
  })
})
