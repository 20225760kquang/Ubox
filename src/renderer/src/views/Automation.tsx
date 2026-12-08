import { locale, t } from '../../../main/desktop/i18n'
import { useCallback, useEffect, useState } from 'react'
import type { Delivery, Job, JobRun, JobStatus } from '../../../main/desktop/db'
import type { JobInput } from '../../../main/agent/cron/scheduler'
import { BLANKS, blanksOf, fillTemplate, type CronTemplate } from '../../../main/agent/cron/templates'
import type { Service } from '../../../main/desktop/recipes'
import { Button, inputClass } from '../ui'

type JobView = Job & { running: boolean }

const STATUS: Record<JobStatus, [string, string]> = {
  ok: ['Đã báo cáo', 'bg-green-100 text-green-700'],
  silent: ['Không có gì đáng báo', 'bg-slate-100 text-slate-600'],
  partial: ['Chưa xong', 'bg-amber-100 text-amber-700'],
  no_change: ['Không có bài mới', 'bg-slate-100 text-slate-600'],
  error: ['Lỗi', 'bg-red-100 text-red-700']
}

const time = (ms: number | null): string => (ms ? new Date(ms).toLocaleString(locale()) : '—')

function StatusBadge({ status }: { status: JobStatus | null }): React.ReactNode {
  if (!status) return <span className="text-xs text-slate-400">{t('chưa chạy')}</span>
  const [label, style] = STATUS[status]
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${style}`}>{t(label)}</span>
}

const DELIVERY_LABEL: Record<Delivery['channel'], string> = {
  telegram: 'Bot Telegram',
  chat: 'Phiên chat trong app'
}

/** Where a job's reports go (besides the desktop popup); Telegram falls back to the app while the bot is off. */
function DeliverySelect({ value, onChange }: { value: Delivery['channel']; onChange: (c: Delivery['channel']) => void }): React.ReactNode {
  return (
    <select
      aria-label={t('Báo kết quả về')}
      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-indigo-500"
      value={value} onChange={(e) => onChange(e.target.value as Delivery['channel'])}>
      {(Object.keys(DELIVERY_LABEL) as Delivery['channel'][]).map((c) => (
        <option key={c} value={c}>
          {t(DELIVERY_LABEL[c])}
        </option>
      ))}
    </select>
  )
}

const EMPTY: JobInput = { name: '', schedule: 'every day at 8am', prompt: '', duration: '' }

const errorMessage = (err: unknown): string => String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '')

/** Template picker: the built-in templates and the user's own, which they can delete. */
function Templates({ list, chosen, onPick, onRemoved }: { list: CronTemplate[]; chosen: string | null; onPick: (t: CronTemplate | null) => void; onRemoved: () => void }): React.ReactNode {
  const chip = (active: boolean): string => `rounded-full px-3 py-1 text-sm ring-1 ${active ? 'bg-indigo-600 text-white ring-indigo-600' : 'ring-slate-300 hover:bg-slate-50'}`
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Template')}>
      <button type="button" role="radio" aria-checked={chosen === null} className={chip(chosen === null)} onClick={() => onPick(null)}>
        {t('Trống')}
      </button>
      {list.map((tpl) => (
        <span key={tpl.id} className="inline-flex items-center">
          <button type="button" role="radio" aria-checked={chosen === tpl.id} title={tpl.description} className={chip(chosen === tpl.id)} onClick={() => onPick(tpl)}>
            {tpl.builtIn ? t(tpl.name) : tpl.name}
          </button>
          {!tpl.builtIn && (
            <button
              type="button"
              aria-label={t('Xoá template "{name}"', { name: tpl.name })}
              className="ml-0.5 rounded px-1 text-slate-400 hover:text-red-600"
              onClick={() => void window.api.cronTemplates.remove(tpl.id).then(onRemoved)}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  )
}

function CreateForm({ onCreated }: { onCreated: () => void }): React.ReactNode {
  const [f, setF] = useState<JobInput>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [deliver, setDeliver] = useState<Delivery['channel'] | null>(null)
  const [templates, setTemplates] = useState<CronTemplate[]>([])
  const [chosen, setChosen] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [services, setServices] = useState<Service[]>([])
  const set = <K extends keyof JobInput>(k: K, v: JobInput[K]): void => setF({ ...f, [k]: v })
  const loadTemplates = useCallback(() => void window.api.cronTemplates.list().then(setTemplates), [])
  // Telegram by default when the bot is running, so reports reach the user away from the computer
  useEffect(() => void window.api.telegramBot.status().then((b) => setDeliver((d) => d ?? (b.state === 'connected' ? 'telegram' : 'chat'))), [])
  useEffect(() => {
    loadTemplates()
    void window.api.services.list().then((l) => setServices(l.filter((x) => x.enabled)))
  }, [loadTemplates])
  const pick = (tpl: CronTemplate | null): void => {
    setChosen(tpl?.id ?? null)
    setError(null)
    setNote(null)
    setF(tpl ? { name: tpl.builtIn ? t(tpl.name) : tpl.name, prompt: tpl.prompt, schedule: tpl.schedule, duration: tpl.duration ?? '' } : EMPTY)
    setValues(Object.fromEntries(Object.entries(BLANKS).flatMap(([k, b]) => (b.value ? [[k, b.value]] : []))))
  }
  const blanks = blanksOf(f.prompt ?? '')
  const label = (b: string): string => (BLANKS[b] ? t(BLANKS[b].label) : b)

  return (
    <form
      className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        const filled = fillTemplate(f.prompt ?? '', values)
        if (filled.missing.length) return setError(t('Còn thiếu: {fields}', { fields: filled.missing.map(label).join(', ') }))
        window.api.jobs.create({ ...f, prompt: filled.prompt, deliver: { channel: deliver ?? 'chat', conversationId: null } }).then(
          () => {
            pick(null)
            onCreated()
          },
          (err: unknown) => setError(errorMessage(err))
        )
      }}
    >
      <h2 className="font-medium">{t('Tạo cronjob')}</h2>
      <p className="text-sm text-slate-500">
        {t('Mỗi lần chạy, agent làm nhiệm vụ với đủ công cụ, kể cả mở dịch vụ đã đăng nhập trong cửa sổ ẩn. Ghi rõ dịch vụ nào, làm gì, báo cáo gì.')}
      </p>
      <Templates list={templates} chosen={chosen} onPick={pick} onRemoved={loadTemplates} />
      <input aria-label={t('Tên')} className={inputClass} placeholder={t('Tên (tuỳ chọn)')} value={f.name} onChange={(e) => set('name', e.target.value)} />
      {blanks.map((b) => (
        // A visible label: a filled field (e.g. "10") would otherwise not say what it is
        <label key={b} htmlFor={`cron-blank-${b}`} className="flex items-center gap-3 text-sm">
          <span className="w-40 shrink-0 text-slate-500">{label(b)}</span>
          {BLANKS[b]?.kind === 'service' ? (
            <select id={`cron-blank-${b}`} className={inputClass} value={values[b] ?? ''} onChange={(e) => setValues({ ...values, [b]: e.target.value })}>
              <option value="">{t('Chọn dịch vụ')}</option>
              {services.map((x) => (
                <option key={x.id} value={x.name}>
                  {x.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`cron-blank-${b}`}
              className={inputClass}
              placeholder={BLANKS[b]?.placeholder ? t(BLANKS[b].placeholder) : ''}
              value={values[b] ?? ''}
              onChange={(e) => setValues({ ...values, [b]: e.target.value })}
            />
          )}
        </label>
      ))}
      {chosen ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-500">{t('Xem hoặc sửa nhiệm vụ đầy đủ')}</summary>
          <textarea aria-label={t('Nhiệm vụ')} className={`${inputClass} mt-2 min-h-24`} value={f.prompt} onChange={(e) => set('prompt', e.target.value)} />
        </details>
      ) : (
        <textarea
          aria-label={t('Nhiệm vụ')}
          className={`${inputClass} min-h-20`}
          placeholder={t('Vd. Mở Gmail, đọc mail chưa đọc trong hộp thư đến và tóm tắt mail quan trọng.')}
          value={f.prompt}
          onChange={(e) => set('prompt', e.target.value)}
        />
      )}
      <div>
        <div className="flex gap-2">
          <input aria-label={t('Lịch chạy')} className={inputClass} value={f.schedule} onChange={(e) => set('schedule', e.target.value)} />
          <input
            aria-label={t('Tự dừng sau')}
            className={`${inputClass} w-44`}
            placeholder={t('Tự dừng sau (vd. 6h, 3d)')}
            value={f.duration ?? ''}
            onChange={(e) => set('duration', e.target.value)}
          />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {note && <p role="status" className="text-sm text-green-700">{note}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          className="mr-auto"
          disabled={!f.prompt?.trim()}
          onClick={() => {
            setError(null)
            window.api.cronTemplates
              .save({ name: f.name || (f.prompt ?? '').slice(0, 40), prompt: f.prompt, schedule: f.schedule, duration: f.duration })
              .then(
                (tpl) => {
                  setNote(t('Đã lưu template "{name}"', { name: tpl.name }))
                  setChosen(tpl.id)
                  loadTemplates()
                },
                (err: unknown) => setError(errorMessage(err))
              )
          }}
        >
          {t('Lưu thành template')}
        </Button>
        <span className="text-sm whitespace-nowrap text-slate-500">{t('Báo kết quả về')}</span>
        <DeliverySelect value={deliver ?? 'chat'} onChange={setDeliver} />
        <Button type="submit">{t('Tạo')}</Button>
      </div>
    </form>
  )
}

/** A job's task, two lines until the user asks for all of it: tasks written by the agent are often long. */
function TaskText({ text }: { text: string }): React.ReactNode {
  const [all, setAll] = useState(false)
  const long = text.length > 160 || text.includes('\n')
  return (
    <div className="text-sm text-slate-600">
      <p className={`whitespace-pre-wrap ${long && !all ? 'line-clamp-2' : ''}`}>{text}</p>
      {long && (
        <button type="button" className="text-xs text-indigo-700 hover:underline" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t('Thu gọn') : t('Xem đầy đủ')}
        </button>
      )}
    </div>
  )
}

export function Runs({ jobId }: { jobId: string }): React.ReactNode {
  const [runs, setRuns] = useState<JobRun[] | null>(null)
  useEffect(() => {
    const load = (): void => void window.api.jobs.runs(jobId).then(setRuns)
    load()
    return window.api.jobs.onChanged(load)
  }, [jobId])
  if (!runs) return null
  if (!runs.length) return <p className="text-sm text-slate-400">{t('Chưa có lần chạy nào.')}</p>
  return (
    <ol className="space-y-2">
      {runs.map((r) => (
        <li key={r.id} className="rounded-md bg-slate-50 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{time(r.startedAt)}</span>
            <StatusBadge status={r.status} />
            <span>{t('{n} giây', { n: Math.max(1, Math.round((r.finishedAt - r.startedAt) / 1000)) })}</span>
            {r.note && <span className="text-amber-800">{r.note}</span>}
          </div>
          {r.output && <p className="mt-1 whitespace-pre-wrap">{r.output}</p>}
        </li>
      ))}
    </ol>
  )
}

export default function Automation({ focusJobId, onOpenConversation }: { focusJobId?: string; onOpenConversation: (id: string) => void }): React.ReactNode {
  const [jobs, setJobs] = useState<JobView[]>([])
  const [lastTickAt, setLastTickAt] = useState(0)
  const [open, setOpen] = useState<string | null>(focusJobId ?? null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await window.api.jobs.list()
    setJobs(r.jobs)
    setLastTickAt(r.lastTickAt)
  }, [])

  useEffect(() => {
    void load()
    const off = window.api.jobs.onChanged(() => void load())
    const timer = setInterval(() => void load(), 30_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [load])

  const act = (fn: () => Promise<unknown>): void => {
    setError(null)
    fn().then(load, (e: unknown) => setError(String(e)))
  }

  const stale = Date.now() - lastTickAt > 3 * 60_000

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold">Cron</h1>
          <span role="status" className={`text-sm ${stale ? 'text-amber-800' : 'text-slate-500'}`}>
            {stale ? t('⚠️ Bộ lập lịch chưa chạy gần đây') : t('● Bộ lập lịch hoạt động · kiểm tra lúc {time}', { time: new Date(lastTickAt).toLocaleTimeString(locale()) })}
          </span>
        </div>
        <CreateForm onCreated={() => void load()} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <section className="space-y-3">
          {jobs.length === 0 && <p className="text-sm text-slate-400">{t('Chưa có cronjob nào.')}</p>}
          {jobs.map((j) => (
            <article key={j.id} className="space-y-2 rounded-lg bg-white p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate font-medium">{j.name}</h2>
                {j.running ? <span className="text-xs text-indigo-700">{t('Đang chạy…')}</span> : <StatusBadge status={j.lastStatus} />}
              </div>
              <TaskText text={j.prompt} />
              {j.schedule && <div className="text-sm text-slate-500">{t('lịch "{schedule}"', { schedule: j.schedule.display })}</div>}
              <div className="text-xs text-slate-500">
                {j.schedule && <>{t('Lần tới:')} {j.enabled ? time(j.nextRunAt) : j.nextRunAt === null ? t('đã kết thúc') : t('đang tạm dừng')} · </>}
                {j.expiresAt && <>{t('Dừng lúc:')} {time(j.expiresAt)} · </>}
                {t('Lần gần nhất:')} {time(j.lastRunAt)}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {t('Báo kết quả về')}
                <DeliverySelect value={j.deliver.channel} onChange={(channel) => act(() => window.api.jobs.update(j.id, { deliver: { ...j.deliver, channel } }))} />
                {j.deliver.conversationId && (
                  <button className="text-indigo-600 hover:underline" onClick={() => onOpenConversation(j.deliver.conversationId!)}>
                    {j.deliver.channel === 'telegram' ? t('Mở phiên dự phòng') : t('Mở phiên chat')}
                  </button>
                )}
              </div>
              {j.lastStatus === 'error' && j.lastError && <p className="text-sm text-red-600">{j.lastError}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={j.running} onClick={() => act(() => window.api.jobs.run(j.id))}>
                  {t('Chạy ngay')}
                </Button>
                <Button variant="secondary" onClick={() => act(() => window.api.jobs.update(j.id, { enabled: !j.enabled }))}>
                  {j.enabled ? t('Tạm dừng') : t('Tiếp tục')}
                </Button>
                <Button variant="secondary" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? null : j.id)}>
                  {t('Báo cáo')}
                </Button>
                <Button variant="danger" onClick={() => confirm(t('Xoá "{name}" và lịch sử của nó?', { name: j.name })) && act(() => window.api.jobs.remove(j.id))}>
                  {t('Xoá')}
                </Button>
              </div>
              {open === j.id && <Runs jobId={j.id} />}
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}
