import { afterEach, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { Scheduler, type AgentRun, type SchedulerDeps } from '../src/main/agent/cron/scheduler'

const MIN = 60_000

function setup(over: Partial<SchedulerDeps> = {}) {
  const db = new Db(':memory:')
  let now = new Date('2026-11-17T08:00:00').getTime()
  const deps = {
    db,
    now: () => now,
    runAgent: vi.fn(async (_task: string): Promise<AgentRun> => ({ reply: 'Báo cáo của agent' })),
    notify: vi.fn(),
    changed: vi.fn(),
    ...over
  }
  const s = new Scheduler(deps)
  return { db, s, deps, advance: (ms: number) => (now += ms), now: () => now }
}

afterEach(() => vi.useRealTimers())

describe('Scheduler', () => {
  it('runs due jobs once, books the next slot first, and notes a catch-up after downtime', async () => {
    const t = setup()
    const job = t.s.create({ prompt: 'Tóm tắt tin chưa đọc', schedule: '0 */3 * * *' })
    t.advance(13 * 60 * MIN) // app was off from 08:00 to 21:00
    t.s.tick()
    t.s.tick() // the second tick must not run it again
    await t.s.idle()
    expect(t.deps.runAgent).toHaveBeenCalledTimes(1)
    const task = vi.mocked(t.deps.runAgent).mock.calls[0][0]
    expect(task).toContain('Chạy bù')
    expect(task).toContain('Tóm tắt tin chưa đọc')
    expect(t.db.getJob(job.id)?.nextRunAt).toBe(new Date('2026-11-18T00:00:00').getTime())
    expect(t.db.listJobRuns(job.id)[0].note).toMatch(/gộp \d+ lần/)
  })

  it('treats [SILENT] as nothing to deliver and finishes one-shot jobs', async () => {
    const t = setup({ runAgent: vi.fn(async () => ({ reply: ' [SILENT] ' })) })
    const job = t.s.create({ prompt: 'Nhắc họp', schedule: 'in 10m' })
    t.advance(10 * MIN)
    t.s.tick()
    await t.s.idle()
    expect(t.db.getJob(job.id)).toMatchObject({ lastStatus: 'silent', enabled: false, nextRunAt: null })
    expect(t.deps.notify).not.toHaveBeenCalled()
  })

  it('sends nothing when [SILENT] comes after the reasoning, and only the report when there is one', async () => {
    const t = setup()
    const job = t.s.create({ prompt: 'Tổng hợp group', schedule: 'every day at 9am' })
    vi.mocked(t.deps.runAgent).mockResolvedValue({ reply: 'Kết quả tìm kiếm xác nhận: đã báo đủ 9 bài.\n\nKhông có gì đáng báo thêm.\n\n[SILENT]' })
    await t.s.runNow(job.id)
    expect(t.deps.notify).not.toHaveBeenCalled()
    expect(t.db.listJobRuns(job.id)[0]).toMatchObject({ status: 'silent', output: 'Kết quả tìm kiếm xác nhận: đã báo đủ 9 bài.\n\nKhông có gì đáng báo thêm.' })

    vi.mocked(t.deps.runAgent).mockResolvedValue({ reply: 'Đã đủ dữ liệu, viết báo cáo.\n\n[REPORT]\n2 bài mới về TOEIC\n\n1. An: hỏi chỗ học\nhttps://a.vn/1' })
    await t.s.runNow(job.id)
    expect(t.deps.notify).toHaveBeenCalledExactlyOnceWith(expect.anything(), '2 bài mới về TOEIC\n\n1. An: hỏi chỗ học\nhttps://a.vn/1', false)
  })

  it('reports each run, and alerts once per failure streak', async () => {
    const t = setup()
    const job = t.s.create({ name: 'Mail sáng', prompt: 'Mở Gmail, tóm tắt mail chưa đọc', schedule: 'every day at 8am' })
    await t.s.runNow(job.id)
    expect(t.deps.notify).toHaveBeenLastCalledWith(expect.objectContaining({ id: job.id }), 'Báo cáo của agent', false)
    vi.mocked(t.deps.runAgent).mockRejectedValue(new Error('Hết hạn mức'))
    await t.s.runNow(job.id)
    await t.s.runNow(job.id)
    expect(t.db.getJob(job.id)).toMatchObject({ lastStatus: 'error', lastError: 'Hết hạn mức' })
    expect(t.deps.notify).toHaveBeenCalledTimes(2) // the report, then one alert for two failures
  })

  it('delivers what a run out of steps gathered, marked unfinished, and keeps its steps', async () => {
    const steps = [{ tool: 'browser_scroll', args: { direction: 'down' }, result: 'Đã cuộn xuống.' }]
    const t = setup({ runAgent: vi.fn(async () => ({ reply: 'Đọc được 6 bài; trang không tải thêm.', partial: true, steps })) })
    const job = t.s.create({ prompt: 'Tổng hợp group', schedule: 'every day at 9am' })
    await t.s.runNow(job.id)
    expect(t.db.getJob(job.id)).toMatchObject({ lastStatus: 'partial', lastError: null })
    expect(t.db.listJobRuns(job.id)[0]).toMatchObject({ status: 'partial', output: 'Đọc được 6 bài; trang không tải thêm.', steps })
    expect(t.deps.notify).toHaveBeenCalledWith(expect.objectContaining({ id: job.id }), expect.stringMatching(/^Chưa xong \(hết số bước\)\n\nĐọc được 6 bài/), false)
  })

  it('stops after its duration and skips a slot that came due after the end', async () => {
    const t = setup()
    const job = t.s.create({ prompt: 'x', schedule: 'every 1h', duration: '2h' })
    t.advance(60 * MIN)
    t.s.tick()
    await t.s.idle()
    t.advance(60 * MIN)
    t.s.tick() // 2h: the next slot would pass the end, so this is the last run
    await t.s.idle()
    expect(t.db.getJob(job.id)).toMatchObject({ enabled: false, nextRunAt: null })

    const late = t.s.create({ prompt: 'y', schedule: 'every 1h', duration: '30m' })
    t.db.saveJob({ ...t.db.getJob(late.id)!, nextRunAt: t.now() + 60 * MIN })
    t.advance(2 * 60 * MIN) // the app was off past the end
    t.s.tick()
    await t.s.idle()
    expect(t.db.listJobRuns(late.id)).toHaveLength(0)
    expect(t.db.getJob(late.id)?.enabled).toBe(false)
  })

  it('needs a task and a schedule it understands', () => {
    const t = setup()
    expect(() => t.s.create({ schedule: 'every 1h' })).toThrow(/nhiệm vụ/)
    expect(() => t.s.create({ prompt: 'x', schedule: 'khi nào rảnh' })).toThrow(/Lịch/)
  })
})
