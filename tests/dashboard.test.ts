import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { costOf, parsePrices, Prices } from '../src/main/agent/pricing'
import { cpuPercent } from '../src/main/desktop/system-stats'
import { Scheduler, servicesUsed } from '../src/main/agent/cron/scheduler'

describe('pricing', () => {
  it('reads OpenRouter prices per token and Together prices per million tokens', () => {
    const or = parsePrices('openrouter', [
      { id: 'z-ai/glm-4.6', pricing: { prompt: '0.0000005', completion: '0.000002', input_cache_read: '0.0000001' } },
      { id: 'free/broken', pricing: { prompt: 'n/a' } }
    ])
    expect(or.get('z-ai/glm-4.6')).toEqual({ input: 5e-7, output: 2e-6, cachedInput: 1e-7 })
    expect(or.has('free/broken')).toBe(false)
    const tg = parsePrices('together', [{ id: 'zai-org/GLM-5.3-Flash', pricing: { input: 0.5, output: 2 } }])
    expect(tg.get('zai-org/GLM-5.3-Flash')).toEqual({ input: 5e-7, output: 2e-6 })
    expect(parsePrices('openai-compatible', [{ id: 'llama', pricing: { input: 1, output: 1 } }]).size).toBe(0)
  })

  it('charges cached input at its own price when the provider has one', () => {
    const t = { inputTokens: 1000, cachedTokens: 400, outputTokens: 100 }
    expect(costOf({ input: 1e-6, output: 2e-6, cachedInput: 1e-7 }, t)).toBeCloseTo(600e-6 + 40e-6 + 200e-6)
    expect(costOf({ input: 1e-6, output: 2e-6 }, t)).toBeCloseTo(1000e-6 + 200e-6)
  })

  it('downloads a catalogue once a day and gives null for an unknown model or a failed download', async () => {
    let now = 0
    const load = vi.fn(async () => [{ id: 'm', pricing: { prompt: '0.000001', completion: '0.000002' } }])
    const p = new Prices(load, () => now)
    expect(await p.of('openrouter', 'm')).toMatchObject({ input: 1e-6 })
    expect(await p.of('openrouter', 'other')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)
    now = 25 * 3_600_000
    await p.of('openrouter', 'm')
    expect(load).toHaveBeenCalledTimes(2)
    const failing = new Prices(async () => Promise.reject(new Error('offline')))
    expect(await failing.of('together', 'm')).toBeNull()
  })
})

describe('dashboard data', () => {
  it('counts every run of a job, past the 50 runs job_runs keeps, and remembers the first one', async () => {
    const db = new Db(':memory:')
    const s = new Scheduler({ db, runAgent: async () => ({ reply: 'ok' }), notify: () => {}, changed: () => {} })
    const job = s.create({ prompt: 'x', schedule: 'every 1h' })
    for (let i = 0; i < 55; i++) db.addJobRun({ jobId: job.id, startedAt: 1000 + i, finishedAt: 1001 + i, status: 'ok', output: '', note: null })
    expect(db.listJobRuns(job.id, 100)).toHaveLength(50)
    expect(db.jobTotals().get(job.id)).toEqual({ runCount: 55, firstRunAt: 1000 })
  })

  it('jobs from before the counter start from the runs still kept', async () => {
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const Database = (await import('better-sqlite3')).default
    const file = join(mkdtempSync(join(tmpdir(), 'ubox-db-')), 'unify.db')
    new Db(file).close()
    const raw = new Database(file)
    raw.exec(`ALTER TABLE jobs DROP COLUMN run_count; ALTER TABLE jobs DROP COLUMN first_run_at;
      INSERT INTO jobs (id, name, kind, created_at) VALUES ('j', 'Mail', 'prompt', 0);
      INSERT INTO job_runs (job_id, started_at, finished_at, status) VALUES ('j', 500, 501, 'ok'), ('j', 300, 301, 'ok');`)
    raw.close()
    const db = new Db(file)
    expect(db.jobTotals().get('j')).toEqual({ runCount: 2, firstRunAt: 300 })
    db.close()
  })

  it('sums usage since a time, overall and per model; cost only from rows that have a price', () => {
    const db = new Db(':memory:')
    const row = { kind: 'chat' as const, ref: 'c1', label: 'Mail', provider: 'together', requests: 2, cachedTokens: 0, toolCalls: 3, ms: 900, status: 'ok' as const }
    db.addUsage({ ...row, ts: 100, model: 'a', inputTokens: 1000, outputTokens: 50, costUsd: 0.01 })
    db.addUsage({ ...row, ts: 200, model: 'a', inputTokens: 500, outputTokens: 50, costUsd: null })
    db.addUsage({ ...row, ts: 300, model: 'b', inputTokens: 10, outputTokens: 5, costUsd: null })
    const all = db.usageSince(0)
    expect(all.total).toEqual({ runs: 3, inputTokens: 1510, cachedTokens: 0, outputTokens: 105, costUsd: 0.01 })
    expect(all.byModel.map((m) => [m.model, m.costUsd])).toEqual([['a', 0.01], ['b', null]])
    expect(db.usageSince(250).total.runs).toBe(1)
    expect(db.recentUsage(2).map((r) => r.ts)).toEqual([300, 200])
  })

  it('lists cron report conversations apart from chats, and marks old report conversations on open', async () => {
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const Database = (await import('better-sqlite3')).default
    const file = join(mkdtempSync(join(tmpdir(), 'ubox-db-')), 'u.db')
    const raw = new Db(file)
    const chat = raw.createConversation('Hỏi về mail')
    const old = raw.createConversation('Báo cáo: Mail')
    const fresh = raw.createConversation('Theo dõi bài', 'cron')
    raw.close()
    const sql = new Database(file)
    sql.exec(`INSERT INTO jobs (id, name, kind, created_at, deliver_conversation) VALUES ('a', 'Mail', 'prompt', 0, '${old.id}'), ('b', 'Hỏi', 'prompt', 0, '${chat.id}');`)
    sql.close()
    const db = new Db(file)
    expect(db.listConversations(10).map((c) => c.id)).toEqual([chat.id])
    expect(db.listConversations(10, true).map((c) => c.id).sort()).toEqual([old.id, fresh.id].sort())
    expect(db.conversationChannel(chat.id)).toBeNull()
    expect(db.conversationChannel('missing')).toBeUndefined()
    db.close()
  })

  it('groups usage by local calendar day for the cost chart', () => {
    const db = new Db(':memory:')
    const row = { kind: 'cron' as const, ref: 'j', label: 'Mail', provider: 'together', model: 'a', requests: 1, cachedTokens: 0, toolCalls: 0, ms: 1, status: 'ok' as const }
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime()
    db.addUsage({ ...row, ts: at(9, 0), inputTokens: 100, outputTokens: 10, costUsd: 0.01 })
    db.addUsage({ ...row, ts: at(9, 23), inputTokens: 50, outputTokens: 5, costUsd: null })
    db.addUsage({ ...row, ts: at(10, 1), inputTokens: 7, outputTokens: 1, costUsd: 0.002 })
    expect(db.usageByDay(at(1, 0))).toEqual([
      { day: '2026-12-09', runs: 2, inputTokens: 150, outputTokens: 15, costUsd: 0.01 },
      { day: '2026-12-10', runs: 1, inputTokens: 7, outputTokens: 1, costUsd: 0.002 }
    ])
    expect(db.usageByDay(at(10, 0)).map((d) => d.day)).toEqual(['2026-12-10'])
  })

  it('finds the accounts a job worked on from the steps of its runs, most used first', () => {
    const services = [{ id: 'g2', name: 'Gmail 2' }, { id: 'fb', name: 'Facebook 2' }]
    const step = (service: unknown) => ({ tool: 'browser_snapshot', args: { service } })
    const run = (steps: ReturnType<typeof step>[]) => ({ id: 1, jobId: 'j', startedAt: 0, finishedAt: 0, status: 'ok' as const, output: '', note: null, steps })
    // Ids or names both count; a platform name ("facebook") is no account
    expect(servicesUsed([run([step('g2'), step('gmail 2')]), run([step('Facebook 2'), step(undefined), step('facebook')])], services).map((s) => s.id)).toEqual(['g2', 'fb'])
    expect(servicesUsed([run([step('fb'), step('g2'), step('g2')])], services).map((s) => s.id)).toEqual(['g2', 'fb'])
  })

  it('measures machine CPU as busy time over all time between two samples', () => {
    const t = (user: number, idle: number) => ({ user, nice: 0, sys: 0, idle, irq: 0 })
    expect(cpuPercent([t(100, 100), t(100, 100)], [t(150, 150), t(200, 100)])).toBe(75)
    expect(cpuPercent([t(1, 1)], [t(1, 1)])).toBe(0)
  })
})
