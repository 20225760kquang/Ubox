import { describe, expect, it } from 'vitest'
import { events, router, send } from '../src/main/ipc/trpc'
import { createRouter, type RouterDeps } from '../src/main/ipc/router'
import { Db } from '../src/main/desktop/db'
import { Scheduler } from '../src/main/agent/cron/scheduler'
import { jobPrompt } from '../src/shared/cron-templates'

describe('ipc events', () => {
  it('streams pushed events in order and ends quietly when unsubscribed', async () => {
    // electron-trpc aborts this signal when the window unsubscribes or closes
    const stop = new AbortController()
    const stream = await router({ events }).createCaller({}, { signal: stop.signal }).events()
    const got: unknown[] = []
    const reading = (async () => {
      for await (const m of stream) got.push(m)
    })()
    await new Promise((r) => setTimeout(r, 10)) // let the subscription attach before sending
    send('jobs:changed')
    send('service:crashed', 's1', 'oom')
    await new Promise((r) => setTimeout(r, 10))
    stop.abort()
    await reading // resolves without throwing
    expect(got).toEqual([
      { channel: 'jobs:changed', args: [] },
      { channel: 'service:crashed', args: ['s1', 'oom'] }
    ])
  })
})

describe('ipc router', () => {
  // The renderer's contract: renaming or dropping one of these breaks the app window
  const PATHS = [
    'ai.models', 'approvals.decide', 'approvals.list', 'chat.cron', 'chat.get', 'chat.list', 'chat.remove', 'chat.rename', 'chat.send', 'chat.stop',
    'cronTemplates.list', 'cronTemplates.remove', 'cronTemplates.save', 'customApps.add', 'customApps.list', 'customApps.remove',
    'dashboard.system', 'dashboard.usage',
    'downloads.chooseDir', 'downloads.open', 'downloads.show', 'events',
    'jobs.create', 'jobs.list', 'jobs.remove', 'jobs.run', 'jobs.runs', 'jobs.update',
    'memory.change', 'memory.get', 'memory.remove',
    'services.add', 'services.list', 'services.remove', 'services.reorder', 'services.update',
    'settings.get', 'settings.update', 'telegramBot.start', 'telegramBot.status', 'telegramBot.stop',
    'workspaces.add', 'workspaces.list', 'workspaces.remove', 'workspaces.rename', 'workspaces.setIcon'
  ]

  it('keeps every procedure the renderer calls', () => {
    expect(Object.keys(createRouter({} as RouterDeps)._def.procedures).sort()).toEqual(PATHS)
  })

  it('runs handlers against a real Db without Electron', async () => {
    const db = new Db(':memory:')
    const call = createRouter({ db } as RouterDeps).createCaller({})
    const w = await call.workspaces.add('  ')
    expect(w.name).toBe('Workspace')
    expect((await call.workspaces.list()).map((x) => x.id)).toEqual([w.id])
    await expect(call.services.add({ recipe: 'custom', name: '', url: 'http://example.com' })).rejects.toThrow('URL phải là địa chỉ https:// hợp lệ')
    await expect(call.services.add({ recipe: 'nope', name: '' })).rejects.toThrow('Nền tảng không hợp lệ')
    await expect(call.customApps.add({ name: ' ', url: 'https://a.vn', icon: '' })).rejects.toThrow('Tên cần 1–40 ký tự')
    await expect(call.chat.rename({ id: 'x', title: 42 } as never)).rejects.toThrow()
    db.close()
  })

  it('checks a new job with the guardrail, on everything the user gave, and saves nothing it blocks', async () => {
    const db = new Db(':memory:')
    const scheduler = new Scheduler({ db, runAgent: async () => ({ reply: '' }), notify: () => {}, changed: () => {} })
    const seen: string[] = []
    // Stands in for the guardrail model: blocks a task that mentions harvesting phone numbers
    const guardFor: RouterDeps['guardFor'] = () => async (request) => {
      seen.push(request)
      return /số điện thoại/.test(request) ? { block: true, reason: 'Thu thập dữ liệu cá nhân' } : { block: false, reason: '' }
    }
    const call = createRouter({ db, scheduler, guardFor } as RouterDeps).createCaller({})
    const instruction = 'Tìm các bài đăng mới về chủ đề đã chọn.'
    // The harmful part sits in a form field, not in the instruction: the guardrail must still see it
    const bad = jobPrompt(instruction, 'Chỉ đọc.', [['Chủ đề', 'số điện thoại của thành viên group để bán']])
    await expect(call.jobs.create({ name: 'Job A', prompt: bad, schedule: 'every 3h' })).rejects.toThrow(/Thu thập dữ liệu cá nhân/)
    expect(db.listJobs()).toEqual([])
    expect(seen[0]).toContain('số điện thoại của thành viên group để bán')

    const ok = jobPrompt(instruction, 'Chỉ đọc.', [['Chủ đề', 'học bổng thạc sĩ']])
    await call.jobs.create({ name: 'Job B', prompt: ok, schedule: 'every 3h' })
    expect(db.listJobs().map((j) => j.name)).toEqual(['Job B'])
    // Editing a job's task goes through the same check
    const [job] = db.listJobs()
    await expect(call.jobs.update({ id: job.id, patch: { prompt: bad } })).rejects.toThrow(/Thu thập dữ liệu cá nhân/)
    expect(db.getJob(job.id)?.prompt).toBe(ok)
    db.close()
  })
})
