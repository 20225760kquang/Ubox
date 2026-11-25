import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { MemoryStore } from '../src/main/agent/memory/store'
import { SkillLibrary } from '../src/main/agent/skills'
import { classify, isWriteLabel } from '../src/main/agent/permissions/classify'
import { Approvals } from '../src/main/agent/permissions/approvals'
import { pausableDeadline } from '../src/main/agent/cron/deadline'
import { runAssistant } from '../src/main/agent/core/agent_loop'
import type { ToolContext } from '../src/main/agent/tools/index'

function context(browser: Partial<ToolContext['browser']>, create?: ReturnType<typeof vi.fn>): ToolContext {
  const db = new Db(':memory:')
  db.addService({ recipe: 'gmail', name: 'Gmail 2' })
  return {
    db,
    browser: browser as ToolContext['browser'],
    llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm'],
    memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
    skills: new SkillLibrary(null)
  }
}

afterEach(() => vi.useRealTimers())

describe('classify', () => {
  it('treats buttons that send, publish or change something as writes, in Vietnamese and English', () => {
    for (const w of ['button "Gửi"', 'button "Send"', 'button "Đăng"', 'button "Bày tỏ cảm xúc Thích về bài viết của An"', 'menuitem "Xoá cuộc trò chuyện"', 'button "Reply all"'])
      expect(isWriteLabel(w), w).toBe(true)
    for (const r of ['button "Xem thêm"', 'combobox "Tìm kiếm trên Facebook"', 'link "Hộp thư đến 1.630 chưa đọc"', 'button "Đăng nhập"'])
      expect(isWriteLabel(r), r).toBe(false)
  })

  it('asks before a click on a write button, typing with Enter, and Enter in a message box, but not in a search box', async () => {
    let field = { search: false, label: 'textbox "Nhắn tin"', text: 'Mai gặp nhé' }
    const ctx = context({ describeRef: async (_s: string, ref: number) => (ref === 1 ? 'button "Gửi"' : 'link "Trang chủ"'), focusInfo: async () => field })
    const svc = ctx.db.listServices()[0]
    expect(await classify('browser_click', { service: svc.id, ref: 1 }, ctx)).toMatchObject({ service: 'Gmail 2', kind: 'click', label: 'Bấm button "Gửi"' })
    expect(await classify('browser_click', { service: svc.id, ref: 2 }, ctx)).toBeNull()
    expect(await classify('browser_type', { service: 'Gmail 2', ref: 2, text: 'Chào', submit: true }, ctx)).toMatchObject({ kind: 'send', detail: 'Chào' })
    expect(await classify('browser_type', { service: 'Gmail 2', ref: 2, text: 'Chào' }, ctx)).toBeNull()
    expect(await classify('browser_press', { service: 'Gmail 2', key: 'Enter' }, ctx)).toMatchObject({ kind: 'send', detail: 'Mai gặp nhé' })
    field = { search: true, label: 'searchbox "Tìm kiếm"', text: 'học bổng' }
    expect(await classify('browser_press', { service: 'Gmail 2', key: 'Enter' }, ctx)).toBeNull()
    expect(await classify('browser_snapshot', { service: 'Gmail 2' }, ctx)).toBeNull()
  })

  it('asks before a skill action that posts, not one that only reads', async () => {
    const ctx = context({})
    expect(await classify('skill_run', { service: 'x', skill: 'facebook-use', action: 'create_post', args: { content: 'Xin chào' } }, ctx)).toMatchObject({
      kind: 'skill',
      detail: 'content: Xin chào'
    })
    expect(await classify('skill_run', { service: 'x', skill: 'facebook-use', action: 'read_notifications' }, ctx)).toBeNull()
  })
})

describe('Approvals', () => {
  const req = { service: 'Gmail 2', kind: 'click' as const, label: 'Bấm button "Gửi"', detail: '', key: 'g|click|Gửi' }

  it('waits for the answer, and "Allow for this session" covers the same action in that conversation only', async () => {
    const changed = vi.fn()
    const a = new Approvals(changed)
    const first = a.request(req, { kind: 'chat', id: 'c1', label: 'Mail' })
    const [p] = a.list()
    expect(changed).toHaveBeenCalledWith(p)
    a.decide(p.id, { allow: true, session: true })
    expect(await first).toEqual({ allow: true, session: true, note: undefined })
    expect(await a.request(req, { kind: 'chat', id: 'c1', label: 'Mail' })).toEqual({ allow: true })
    void a.request(req, { kind: 'chat', id: 'c2', label: 'Khác' })
    expect(a.list()).toHaveLength(1) // another conversation is asked again
  })

  it('denies when a cron request expires or the turn is stopped', async () => {
    vi.useFakeTimers()
    const a = new Approvals(() => {})
    const cron = a.request(req, { kind: 'cron', id: 'job', label: 'Mail sáng' }, 30 * 60_000)
    vi.advanceTimersByTime(30 * 60_000)
    expect(await cron).toMatchObject({ allow: false, note: 'Hết thời gian chờ duyệt.' })
    const chat = a.request(req, { kind: 'chat', id: 'c1', label: 'Mail' })
    a.cancel('c1')
    expect(await chat).toMatchObject({ allow: false })
    expect(a.decide('gone', { allow: true })).toBe(false)
  })

  it('a cron deadline does not count the time spent waiting for approval', () => {
    vi.useFakeTimers()
    const d = pausableDeadline(10 * 60_000)
    vi.advanceTimersByTime(6 * 60_000)
    d.pause()
    vi.advanceTimersByTime(60 * 60_000) // an hour waiting for the user
    expect(d.signal.aborted).toBe(false)
    d.resume()
    vi.advanceTimersByTime(4 * 60_000)
    expect(d.signal.aborted).toBe(true)
  })
})

describe('agent loop approvals', () => {
  const clickSend = {
    choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'browser_click', arguments: '{"service":"Gmail 2","ref":1}' } }] } }]
  }
  const done = { choices: [{ message: { role: 'assistant', content: 'Xong.' } }] }
  const setup = (label = 'button "Gửi"') => {
    const create = vi.fn().mockResolvedValueOnce(clickSend).mockResolvedValueOnce(done)
    const click = vi.fn(async () => 'Đã click [1].')
    const ctx = context({ describeRef: async () => label, click }, create)
    return { ctx, create, click }
  }
  const toolResult = (create: ReturnType<typeof vi.fn>): string =>
    ((create.mock.calls[1] as unknown as [{ messages: { role: string; content: string }[] }])[0].messages.find((m) => m.role === 'tool')?.content) ?? ''

  it('runs a write only after the user allows it', async () => {
    const t = setup()
    const approve = vi.fn(async () => ({ allow: true }))
    expect(await runAssistant([{ role: 'user', content: 'Gửi mail' }], t.ctx, { approve })).toBe('Xong.')
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ label: 'Bấm button "Gửi"', service: 'Gmail 2' }))
    expect(t.click).toHaveBeenCalledTimes(1)
  })

  it('a denied write never runs, and the model is told why and not to work around it', async () => {
    const t = setup()
    await runAssistant([{ role: 'user', content: 'Gửi mail' }], t.ctx, { approve: async () => ({ allow: false, note: 'sai người nhận' }) })
    expect(t.click).not.toHaveBeenCalled()
    expect(toolResult(t.create)).toContain('Người dùng không cho phép: Bấm button "Gửi" (lý do: sai người nhận)')
  })

  it('without anyone to ask, every write is denied; reads never ask', async () => {
    const t = setup()
    await runAssistant([{ role: 'user', content: 'Gửi mail' }], t.ctx)
    expect(t.click).not.toHaveBeenCalled()
    const r = setup('link "Hộp thư đến"')
    const approve = vi.fn()
    await runAssistant([{ role: 'user', content: 'Mở hộp thư' }], r.ctx, { approve })
    expect(approve).not.toHaveBeenCalled()
    expect(r.click).toHaveBeenCalledTimes(1)
  })
})
