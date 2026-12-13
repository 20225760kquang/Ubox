import { locale, outputLanguage, t } from '../../../shared/i18n'
import { randomUUID } from 'node:crypto'
import type { ChatStep, Db, Delivery, Job, JobRun, JobStatus } from '../../desktop/db'
import { nextRun, parseDuration, parseSchedule, planDue } from './schedule'

const TICK_MS = 60_000
/** The reply a run gives when there is nothing worth reporting; written in the cron prompt */
export const SILENT = '[SILENT]'

export interface JobInput {
  name?: string
  schedule?: string
  prompt?: string
  enabled?: boolean
  /** Stop after this long, e.g. "6h", "3d" */
  duration?: string
  /** Where reports go; default: a conversation of its own in the app */
  deliver?: Delivery
}

export interface AgentRun {
  reply: string
  /** Ran out of steps: `reply` is a wrap-up of what was gathered */
  partial?: boolean
  steps?: ChatStep[]
}

export interface SchedulerDeps {
  db: Db
  now?: () => number
  /** Runs the agent with the cron prompt and every tool but job management, on one self-contained task */
  runAgent: (task: string, job: Job) => Promise<AgentRun>
  /** Tells the user about a report or a failure */
  notify: (job: Job, text: string, isError: boolean) => void
  changed: () => void
}


const isSilent = (reply: string): boolean => {
  const t = reply.trim()
  return !t || t === SILENT
}

/**
 * Keeps agent jobs running while Ubox runs, in the shape of Hermes Agent's cron ticker: a 60 s tick over the
 * durable job table, runs one at a time, next slot booked before each run, misses collapsed into one catch-up run.
 */
export class Scheduler {
  /** When the last tick finished; the UI shows it as the scheduler's heartbeat */
  lastTickAt = 0
  private timer: NodeJS.Timeout | undefined
  private running = new Set<string>()
  private queue: Promise<void> = Promise.resolve()

  constructor(private d: SchedulerDeps) {}

  private now(): number {
    return this.d.now?.() ?? Date.now()
  }

  start(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.tick()
  }

  stop(): void {
    clearInterval(this.timer)
  }

  /** Also called when the machine wakes up, so overdue jobs do not wait for the next minute. */
  tick(): void {
    const now = this.now()
    for (const job of this.d.db.dueJobs(now)) {
      if (this.running.has(job.id) || !job.schedule) continue
      // A slot that came due after the job's end (e.g. the app was off) is not run
      if (job.expiresAt !== null && job.nextRunAt! > job.expiresAt) {
        this.d.db.saveJob({ ...job, nextRunAt: null, enabled: false })
        this.d.changed()
        continue
      }
      const plan = planDue(job.schedule, job.nextRunAt!, now)
      let next = plan.next
      if (next !== null && job.expiresAt !== null && next > job.expiresAt) next = null // this run is the last one
      this.d.db.saveJob({ ...job, nextRunAt: next })
      void this.dispatch(job.id, plan.note)
    }
    this.lastTickAt = now
  }

  /** Queues a run; jobs run one after another so at most one agent (and its hidden windows) is busy. */
  private dispatch(id: string, note: string | null): Promise<void> {
    this.running.add(id)
    this.d.changed()
    const run = this.queue.then(() => this.execute(id, note)).finally(() => {
      this.running.delete(id)
      this.d.changed()
    })
    this.queue = run.catch(() => {})
    return run
  }

  /** Resolves once every queued run has finished. */
  idle(): Promise<void> {
    return this.queue
  }

  isRunning(id: string): boolean {
    return this.running.has(id)
  }

  runNow(id: string): Promise<void> {
    if (!this.d.db.getJob(id)) throw new Error(t('Không tìm thấy job'))
    if (this.running.has(id)) throw new Error(t('Job đang chạy'))
    return this.dispatch(id, t('Chạy thủ công'))
  }

  private async execute(id: string, note: string | null): Promise<void> {
    const job = this.d.db.getJob(id)
    if (!job) return
    const startedAt = this.now()
    let status: JobStatus = 'ok'
    let output = ''
    let error: string | null = null
    let steps: ChatStep[] | undefined
    try {
      const run = await this.d.runAgent(this.agentPrompt(job, note), job)
      steps = run.steps
      if (run.partial) status = 'partial'
      else if (isSilent(run.reply)) status = 'silent'
      if (status !== 'silent') output = run.reply.trim()
    } catch (err) {
      status = 'error'
      error = err instanceof Error ? err.message : String(err)
    }
    const finishedAt = this.now()
    this.d.db.addJobRun({ jobId: id, startedAt, finishedAt, status, output: output || error || '', note, steps })
    // Re-read: the user may have edited or removed the job while it ran
    const latest = this.d.db.getJob(id)
    if (latest) {
      this.d.db.saveJob({
        ...latest,
        lastRunAt: finishedAt,
        lastStatus: status,
        lastError: error,
        // A scheduled job with no next slot (one-shot done, or past its end) is finished
        enabled: latest.enabled && !(latest.schedule && latest.nextRunAt === null)
      })
      // Like Hermes' failure incidents: say it once when a job starts failing, not on every retry
      if (status === 'error' && job.lastStatus !== 'error') this.d.notify(latest, `${t('Lỗi')}: ${error}`, true)
      if (status === 'ok') this.d.notify(latest, output, false)
      // What it gathered still goes out, marked as unfinished, so the run's work is not lost
      if (status === 'partial') this.d.notify(latest, `${t('Chưa xong (hết số bước)')}\n\n${output}`, false)
    }
  }

  private agentPrompt(job: Job, note: string | null): string {
    const parts = [`Thời điểm chạy: ${new Date(this.now()).toLocaleString(locale())}.`]
    if (note) parts.push(`Ghi chú: ${note}.`)
    parts.push(`Nhiệm vụ "${job.name}":\n${job.prompt}`)
    // Repeated here, next to the task: a task written in another language otherwise pulls the report into it
    parts.push(`Viết báo cáo bằng ${outputLanguage()}, kể cả khi nhiệm vụ viết bằng ngôn ngữ khác.`)
    return parts.join('\n\n')
  }

  create(input: JobInput): Job {
    const job = this.validate(input, null)
    this.d.db.saveJob(job)
    this.d.changed()
    return job
  }

  update(id: string, patch: Partial<JobInput>): Job {
    const cur = this.d.db.getJob(id)
    if (!cur) throw new Error(t('Không tìm thấy job'))
    const job = this.validate({ ...toInput(cur), ...patch }, cur)
    this.d.db.saveJob(job)
    this.d.changed()
    return job
  }

  remove(id: string): void {
    this.d.db.removeJob(id)
    this.d.changed()
  }

  /** Checks a job coming from the chat tool or the UI before it is stored. */
  private validate(input: JobInput, cur: Job | null): Job {
    const now = this.now()
    const prompt = (input.prompt ?? '').trim()
    let schedule = cur?.schedule ?? null
    if (input.schedule !== undefined && input.schedule !== cur?.schedule?.display) schedule = parseSchedule(input.schedule, now)
    if (!schedule) throw new Error(t('Cần lịch chạy, ví dụ "every 2h" hoặc "weekdays at 9am"'))
    if (!prompt) throw new Error(t('Cần mô tả nhiệm vụ cho agent'))
    const duration = input.duration?.trim() ?? ''
    const expiresAt = duration ? now + parseDuration(duration) * 60_000 : (cur?.expiresAt ?? null)
    const enabled = input.enabled ?? true
    const rearm = !cur || schedule !== cur.schedule || (enabled && !cur.enabled) || Boolean(duration)
    const deliver = input.deliver ?? cur?.deliver
    return {
      id: cur?.id ?? randomUUID(),
      name: (input.name ?? '').trim().slice(0, 80) || prompt.slice(0, 60),
      schedule,
      prompt,
      enabled,
      nextRunAt: rearm ? nextRun(schedule, now - 1) : cur.nextRunAt,
      lastRunAt: cur?.lastRunAt ?? null,
      lastStatus: cur?.lastStatus ?? null,
      lastError: cur?.lastError ?? null,
      createdAt: cur?.createdAt ?? now,
      expiresAt,
      deliver: {
        channel: deliver?.channel === 'telegram' ? 'telegram' : 'chat',
        conversationId: typeof deliver?.conversationId === 'string' ? deliver.conversationId : null
      }
    }
  }

  /** One line per job, for the chat tool and the agent. */
  describe(job: Job): string {
    const when =
      `lịch "${job.schedule?.display}", lần tới ${job.nextRunAt ? new Date(job.nextRunAt).toLocaleString('vi-VN') : 'không còn'}` +
          (job.expiresAt ? `, dừng lúc ${new Date(job.expiresAt).toLocaleString('vi-VN')}` : '')
    const last = job.lastStatus ? `, lần gần nhất: ${job.lastStatus}${job.lastError ? ` (${job.lastError})` : ''}` : ''
    const to = job.deliver.channel === 'telegram' ? 'báo về Telegram' : 'báo vào phiên chat trong app'
    return `- id=${job.id} · "${job.name}"${job.enabled ? '' : ' (đang tạm dừng)'} · ${when} · ${to}${last}\n  Nhiệm vụ: ${job.prompt.replace(/\s+/g, ' ').slice(0, 200)}`
  }
}

const toInput = (j: Job): JobInput => ({
  name: j.name,
  schedule: j.schedule?.display,
  prompt: j.prompt,
  enabled: j.enabled,
  deliver: j.deliver
})

type Named = { id: string; name: string }

/** The services (accounts) a job's runs worked on, from the steps each run stored; most used first. */
export function servicesUsed<S extends Named>(runs: JobRun[], services: S[]): S[] {
  const count = new Map<S, number>()
  for (const r of runs)
    for (const s of r.steps ?? []) {
      const v = s.args.service
      if (typeof v !== 'string' || !v.trim()) continue
      // Only real services: the model sometimes passes a platform name ("facebook") that is no account
      const svc = services.find((x) => x.id === v || x.name.toLowerCase() === v.trim().toLowerCase())
      if (svc) count.set(svc, (count.get(svc) ?? 0) + 1)
    }
  return [...count].sort((a, b) => b[1] - a[1]).map(([s]) => s)
}

/** Names of the accounts a job worked on, sorted, for the Dashboard. */
export const accountsUsed = (runs: JobRun[], services: Named[]): string[] =>
  servicesUsed(runs, services)
    .map((s) => s.name)
    .sort((a, b) => a.localeCompare(b))
