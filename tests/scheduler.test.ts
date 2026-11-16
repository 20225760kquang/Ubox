import { afterEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/db'
import { Scheduler, type SchedulerDeps } from '../src/main/agent/scheduler'
import type { PostSnapshot } from '../src/main/agent/reader'
import { newItem } from './helpers'

const MIN = 60_000
const comment = (who: string, about: string): string => `${who}\nCho mình hỏi về ${about} của chương trình này với ạ, cảm ơn admin\nThích · Phản hồi · 3 phút`
const post = (topic: string): string => `Lan Anh\n2 giờ\nThông báo về ${topic}: hạn nộp hồ sơ là cuối tháng này, mọi người lưu ý nhé\n5 bình luận`

function setup(over: Partial<SchedulerDeps> = {}) {
  const db = new Db(':memory:')
  const svc = db.addService({ recipe: 'facebook', name: 'FB CLB' })
  let now = new Date('2026-11-17T08:00:00').getTime()
  let page = [post('học bổng A'), post('cuộc thi B')]
  let postPage: PostSnapshot = { reactions: 100, commentCount: 2, comments: [comment('An', 'hạn nộp'), comment('Bình', 'điều kiện')] }
  const deps = {
    db,
    now: () => now,
    runAgent: vi.fn(async (_p: string) => 'Báo cáo của agent'),
    summarize: vi.fn(async (system: string, u: string) => {
      if (system.includes('playbook')) return JSON.stringify({ playbook: '- Bỏ qua bài tuyển dụng', reason: 'Người dùng chê bài tuyển dụng' })
      const n = (u.match(/### Bài/g) ?? []).length
      return JSON.stringify({ keep: Array.from({ length: n }, (_, i) => i + 1), report: `Tóm tắt: ${n} bài` })
    }),
    read: vi.fn(async () => page),
    readPost: vi.fn(async () => postPage),
    notify: vi.fn(),
    changed: vi.fn(),
    ...over
  }
  const s = new Scheduler(deps)
  return {
    db,
    svc,
    s,
    deps,
    setPage: (p: string[]) => (page = p),
    setPost: (p: PostSnapshot) => (postPage = p),
    advance: (ms: number) => (now += ms),
    now: () => now
  }
}

afterEach(() => vi.useRealTimers())

describe('Scheduler watch jobs', () => {
  it('reports only posts it has not reported before, without calling the LLM when nothing is new', async () => {
    const t = setup()
    const job = t.s.create({ kind: 'watch', serviceId: t.svc.id, url: 'https://www.facebook.com/groups/x', topic: 'học bổng', schedule: 'every 2h' })
    expect(job.nextRunAt).toBe(t.now() + 120 * MIN - 1)

    await t.s.runNow(job.id)
    expect(t.deps.summarize).toHaveBeenLastCalledWith(expect.any(String), expect.stringContaining('Chủ đề người dùng quan tâm: học bổng'))
    expect(t.db.getJob(job.id)?.lastStatus).toBe('ok')
    expect(t.deps.notify).toHaveBeenCalledWith(expect.objectContaining({ id: job.id }), 'Tóm tắt: 2 bài', false)

    await t.s.runNow(job.id)
    expect(t.deps.summarize).toHaveBeenCalledTimes(1)
    expect(t.db.getJob(job.id)?.lastStatus).toBe('no_change')

    t.setPage([post('học bổng A'), post('việc làm C'), post('cuộc thi B')])
    await t.s.runNow(job.id)
    expect(t.deps.summarize).toHaveBeenLastCalledWith(expect.any(String), expect.stringContaining('việc làm C'))
    expect(vi.mocked(t.deps.summarize).mock.lastCall?.[1]).not.toContain('học bổng A')
    expect(t.db.listJobRuns(job.id).map((r) => r.status)).toEqual(['ok', 'no_change', 'ok'])
  })

  it('does not mark posts seen when the summary fails, and alerts once per failure streak', async () => {
    const t = setup({ summarize: vi.fn(async () => Promise.reject(new Error('LLM hết hạn mức'))) })
    const job = t.s.create({ kind: 'watch', serviceId: t.svc.id, schedule: 'every 1h' })
    await t.s.runNow(job.id)
    await t.s.runNow(job.id)
    expect(t.deps.read).toHaveBeenCalledTimes(2)
    expect(t.db.unseenKeys(job.id, ['x']).size).toBe(1)
    expect(t.db.getJob(job.id)).toMatchObject({ lastStatus: 'error', lastError: 'LLM hết hạn mức' })
    expect(t.deps.notify).toHaveBeenCalledTimes(1)
  })

  it('refuses watches outside the service domain', () => {
    const t = setup()
    expect(() => t.s.create({ kind: 'watch', serviceId: t.svc.id, url: 'https://evil.example/x', schedule: 'every 1h' })).toThrow(/tên miền/)
    expect(() => t.s.create({ kind: 'watch', serviceId: 'nope', schedule: 'every 1h' })).toThrow()
  })
})

describe('Scheduler ticking', () => {
  it('runs due jobs once, books the next slot first, and notes a catch-up after downtime', async () => {
    const t = setup()
    const job = t.s.create({ kind: 'prompt', prompt: 'Tóm tắt tin chưa đọc', schedule: '0 */3 * * *' })
    t.advance(13 * 60 * MIN) // app was off from 08:00 to 21:00
    t.s.tick()
    t.s.tick() // the second tick must not run it again
    await t.s.idle()
    expect(t.deps.runAgent).toHaveBeenCalledTimes(1)
    expect(vi.mocked(t.deps.runAgent).mock.calls[0][0]).toContain('Chạy bù')
    expect(t.db.getJob(job.id)?.nextRunAt).toBe(new Date('2026-11-18T00:00:00').getTime())
    expect(t.db.listJobRuns(job.id)[0].note).toMatch(/gộp \d+ lần/)
  })

  it('treats [SILENT] as nothing to deliver and finishes one-shot jobs', async () => {
    const t = setup({ runAgent: vi.fn(async () => ' [SILENT] ') })
    const job = t.s.create({ kind: 'prompt', prompt: 'Nhắc họp', schedule: 'in 10m' })
    t.advance(10 * MIN)
    t.s.tick()
    await t.s.idle()
    expect(t.db.getJob(job.id)).toMatchObject({ lastStatus: 'silent', enabled: false, nextRunAt: null })
    expect(t.deps.notify).not.toHaveBeenCalled()
  })
})

describe('Scheduler event jobs', () => {
  it('batches matching incoming items into one run with their ids', async () => {
    vi.useFakeTimers()
    const t = setup()
    t.s.create({ kind: 'event', prompt: 'Soạn trả lời và đề xuất gửi', source: 'telegram', keyword: 'hop' })
    t.s.onItems([
      { ...newItem({ id: 'a', text: 'Mai họp lúc 9h nhé' }), priority: null, priorityReason: null, needsReply: false },
      { ...newItem({ id: 'b', text: 'Ăn trưa không?' }), priority: null, priorityReason: null, needsReply: false },
      { ...newItem({ id: 'c', text: 'Họp dời sang 10h', fromMe: true }), priority: null, priorityReason: null, needsReply: false }
    ])
    t.s.onItems([{ ...newItem({ id: 'd', text: 'Cuộc HỌP quan trọng' }), priority: null, priorityReason: null, needsReply: false }])
    await vi.advanceTimersByTimeAsync(30_000)
    await t.s.idle()
    expect(t.deps.runAgent).toHaveBeenCalledTimes(1)
    const prompt = vi.mocked(t.deps.runAgent).mock.calls[0][0]
    expect(prompt).toContain('[a]')
    expect(prompt).toContain('[d]')
    expect(prompt).not.toContain('[b]')
    expect(prompt).not.toContain('[c]')
  })
})

describe('Scheduler self-improvement', () => {
  it('reviews after five verdicts using only what the user wrote, and applies the playbook once approved', async () => {
    const t = setup()
    const job = t.s.create({ kind: 'watch', serviceId: t.svc.id, topic: 'học bổng', schedule: 'every 2h' })
    for (let i = 0; i < 5; i++) {
      t.setPage([post(`học bổng số ${i}`), post(`tuyển dụng số ${i}`)])
      await t.s.runNow(job.id)
    }
    const runs = t.db.listJobRuns(job.id)
    expect(runs).toHaveLength(5)
    for (const [i, r] of runs.entries()) t.s.feedback(r.id, -1, i === 0 ? 'Không cần bài tuyển dụng' : '')
    await vi.waitFor(() => expect(t.db.getJob(job.id)?.proposal).toBe('- Bỏ qua bài tuyển dụng'))

    const review = vi.mocked(t.deps.summarize).mock.calls.find(([system]) => system.includes('playbook'))!
    expect(review[1]).toContain('Không cần bài tuyển dụng')
    expect(review[1]).not.toContain('Tóm tắt') // reports are built from page content
    expect(review[1]).not.toContain('hạn nộp hồ sơ') // and page text itself never reaches the reviewer
    expect(t.db.pendingFeedback(job.id)).toHaveLength(0)
    expect(t.db.getJob(job.id)?.playbook).toBe('') // nothing applies before approval

    t.s.decideProposal(job.id, true)
    expect(t.db.getJob(job.id)).toMatchObject({ playbook: '- Bỏ qua bài tuyển dụng', proposal: null })
    t.setPage([post('học bổng mới')])
    await t.s.runNow(job.id)
    expect(vi.mocked(t.deps.summarize).mock.lastCall?.[1]).toContain('Tiêu chí đã học từ phản hồi của người dùng (ưu tiên áp dụng):\n- Bỏ qua bài tuyển dụng')
  })

  it('rejecting a proposal keeps the old playbook, and a report the filter drops entirely stays silent', async () => {
    const t = setup({ summarize: vi.fn(async () => JSON.stringify({ keep: [], report: 'không nên hiện' })) })
    const job = t.s.create({ kind: 'watch', serviceId: t.svc.id, schedule: 'every 2h', playbook: '- cũ' })
    await t.s.runNow(job.id)
    expect(t.db.getJob(job.id)?.lastStatus).toBe('silent')
    expect(t.deps.notify).not.toHaveBeenCalled()
    t.db.saveJob({ ...t.db.getJob(job.id)!, proposal: '- mới', proposalReason: 'x' })
    t.s.decideProposal(job.id, false)
    expect(t.db.getJob(job.id)).toMatchObject({ playbook: '- cũ', proposal: null })
    expect(() => t.s.decideProposal(job.id, true)).toThrow()
  })
})

describe('Scheduler post jobs', () => {
  it('sets a baseline first, then reports only new comments or a clear change in reactions', async () => {
    const t = setup()
    const job = t.s.create({ kind: 'post', serviceId: t.svc.id, url: 'https://www.facebook.com/groups/x/posts/1' })
    expect(job).toMatchObject({ schedule: { kind: 'interval', minutes: 15 }, nextRunAt: t.now(), expiresAt: t.now() + 6 * 60 * MIN })

    await t.s.runNow(job.id)
    expect(t.db.listJobRuns(job.id)[0].output).toMatch(/Bắt đầu theo dõi: 100 cảm xúc, 2 bình luận/)
    expect(t.deps.summarize).not.toHaveBeenCalled()

    t.setPost({ reactions: 103, commentCount: 2, comments: [comment('An', 'hạn nộp'), comment('Bình', 'điều kiện')] })
    await t.s.runNow(job.id)
    expect(t.db.getJob(job.id)?.lastStatus).toBe('no_change') // +3 is below the threshold, nobody new

    t.setPost({ reactions: 125, commentCount: 3, comments: [comment('An', 'hạn nộp'), comment('Bình', 'điều kiện'), comment('Chi', 'học phí')] })
    await t.s.runNow(job.id)
    const run = t.db.listJobRuns(job.id)[0]
    expect(run.status).toBe('ok')
    expect(run.output).toMatch(/^\+25 cảm xúc \(tổng 125\), \+1 bình luận \(tổng 3\)/)
    const prompt = vi.mocked(t.deps.summarize).mock.lastCall![1]
    expect(prompt).toContain('học phí')
    expect(prompt).not.toContain('hạn nộp') // already reported
  })

  it('sums up on the last run before its end and then stops; a slot after the end is skipped', async () => {
    const t = setup()
    const job = t.s.create({ kind: 'post', serviceId: t.svc.id, url: 'https://www.facebook.com/p/1', schedule: 'every 1h', duration: '2h' })
    await t.s.runNow(job.id) // baseline
    t.advance(60 * MIN)
    t.s.tick()
    await t.s.idle()
    expect(t.db.getJob(job.id)?.nextRunAt).not.toBeNull()
    t.setPost({ reactions: 101, commentCount: 2, comments: [comment('An', 'hạn nộp'), comment('Bình', 'điều kiện')] })
    t.advance(60 * MIN)
    t.s.tick() // 2h: next slot would pass the end, so this is the last run
    await t.s.idle()
    const last = t.db.listJobRuns(job.id)[0]
    expect(last.output).toMatch(/Kết thúc theo dõi sau 2 giờ: \+1 cảm xúc, \+0 bình luận/)
    expect(t.db.getJob(job.id)).toMatchObject({ enabled: false, nextRunAt: null })

    const late = t.s.create({ kind: 'post', serviceId: t.svc.id, url: 'https://www.facebook.com/p/2', schedule: 'every 1h', duration: '30m' })
    t.db.saveJob({ ...t.db.getJob(late.id)!, nextRunAt: t.now() + 60 * MIN })
    t.advance(2 * 60 * MIN) // the app was off past the end
    t.s.tick()
    await t.s.idle()
    expect(t.db.listJobRuns(late.id)).toHaveLength(0)
    expect(t.db.getJob(late.id)?.enabled).toBe(false)
  })

  it('needs the post address and fails clearly when the page has no post', async () => {
    const t = setup()
    expect(() => t.s.create({ kind: 'post', serviceId: t.svc.id })).toThrow(/địa chỉ của bài/)
    const job = t.s.create({ kind: 'post', serviceId: t.svc.id, url: 'https://www.facebook.com/p/3' })
    t.setPost({ reactions: null, commentCount: null, comments: [] })
    await t.s.runNow(job.id)
    expect(t.db.getJob(job.id)?.lastError).toMatch(/Không nhận ra bài viết/)
  })
})
