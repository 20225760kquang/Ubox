import { locale, t } from '../../../shared/i18n'
import { useCallback, useEffect, useState } from 'react'
import {
  AlarmClock,
  Bell,
  ChevronDown,
  Eye,
  FilePlus,
  Mail,
  MessageCircle,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Send,
  Trash2,
  X,
  type LucideIcon
} from 'lucide-react'
import type { Delivery, Job, JobRun, JobStatus } from '../../../main/desktop/db'
import type { JobInput } from '../../../main/agent/cron/scheduler'
import { BLANKS, blanksOf, fillTemplate, type CronTemplate } from '../../../shared/cron-templates'
import type { Service } from '../../../shared/recipes'
import { Button, Dialog, inputClass } from '../ui'
import { api, onEvent } from '../api'
import { errorText, Page, Stat, StatusPill, type Tone } from '../ui/form'
import { fromNow, scheduleText } from './schedule-text'

type JobView = Job & { running: boolean }

const STATUS: Record<JobStatus, [string, Tone]> = {
  ok: ['Đã báo cáo', 'ok'],
  silent: ['Không có gì đáng báo', 'mute'],
  partial: ['Chưa xong', 'warn'],
  no_change: ['Không có bài mới', 'mute'],
  error: ['Lỗi', 'bad']
}

const time = (ms: number | null): string => (ms ? new Date(ms).toLocaleString(locale()) : '—')

export function StatusBadge({ status }: { status: JobStatus | null }): React.ReactNode {
  if (!status) return <StatusPill>{t('chưa chạy')}</StatusPill>
  const [label, tone] = STATUS[status]
  return <StatusPill tone={tone}>{t(label)}</StatusPill>
}

const DELIVERY_LABEL: Record<Delivery['channel'], string> = {
  telegram: 'App và Telegram',
  chat: 'Chỉ trong app'
}

/** Where a job's reports go besides its own conversation (always) and the desktop popup: also Telegram, while the bot runs. */
function DeliverySelect({ id, value, onChange }: { id: string; value: Delivery['channel']; onChange: (c: Delivery['channel']) => void }): React.ReactNode {
  return (
    <select
      id={id}
      aria-label={t('Báo kết quả về')}
      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-indigo-500"
      value={value}
      onChange={(e) => onChange(e.target.value as Delivery['channel'])}
    >
      {(Object.keys(DELIVERY_LABEL) as Delivery['channel'][]).map((c) => (
        <option key={c} value={c}>
          {t(DELIVERY_LABEL[c])}
        </option>
      ))}
    </select>
  )
}

const EMPTY: JobInput = {
  name: '',
  schedule: 'every day at 8am',
  prompt: '',
  duration: ''
}

const TEMPLATE_ICON: Record<string, LucideIcon> = {
  'watch-page': Eye,
  notifications: Bell,
  'watch-post': MessageCircle,
  'unread-mail': Mail,
  reminder: AlarmClock
}

/** Template picker as a grid of cards: blank, the built-in templates, then the user's own (deletable). */
function Templates({
  list,
  chosen,
  onPick,
  onRemoved
}: {
  list: CronTemplate[]
  chosen: string | null
  onPick: (t: CronTemplate | null) => void
  onRemoved: () => void
}): React.ReactNode {
  const card = (active: boolean): string =>
    `flex h-full w-full flex-col items-start gap-1.5 rounded-xl p-3 text-left ring-1 transition-colors ${active ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'ring-slate-200 hover:bg-slate-50'}`
  const items: {
    id: string | null
    name: string
    description: string
    icon: LucideIcon
    tpl: CronTemplate | null
    own: boolean
  }[] = [
    {
      id: null,
      name: t('Trống'),
      description: t('Tự viết nhiệm vụ'),
      icon: FilePlus,
      tpl: null,
      own: false
    },
    ...list.map((tpl) => ({
      id: tpl.id,
      name: tpl.builtIn ? t(tpl.name) : tpl.name,
      description: tpl.builtIn ? t(tpl.description ?? '') : (tpl.description ?? tpl.prompt.slice(0, 60)),
      icon: TEMPLATE_ICON[tpl.id] ?? FilePlus,
      tpl,
      own: !tpl.builtIn
    }))
  ]
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2" role="radiogroup" aria-label={t('Template')}>
      {items.map(({ id, name, description, icon: I, tpl, own }) => (
        <div key={id ?? 'blank'} className="relative">
          <button type="button" role="radio" aria-checked={chosen === id} className={card(chosen === id)} onClick={() => onPick(tpl)}>
            <I className="size-5 text-indigo-600" aria-hidden />
            <span className="text-sm font-semibold">{name}</span>
            <span className="line-clamp-2 text-xs text-slate-500">{description}</span>
          </button>
          {own && (
            <button
              type="button"
              aria-label={t('Xoá template "{name}"', { name })}
              className="absolute top-2 right-2 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
              onClick={() => void api.cronTemplates.remove.mutate(tpl!.id).then(onRemoved)}
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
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
  const loadTemplates = useCallback(() => void api.cronTemplates.list.query().then(setTemplates), [])
  // Telegram by default when the bot is running, so reports reach the user away from the computer
  useEffect(() => void api.telegramBot.status.query().then((b) => setDeliver((d) => d ?? (b.state === 'connected' ? 'telegram' : 'chat'))), [])
  useEffect(() => {
    loadTemplates()
    void api.services.list.query().then((l) => setServices(l.filter((x) => x.enabled)))
  }, [loadTemplates])
  const pick = (tpl: CronTemplate | null): void => {
    setChosen(tpl?.id ?? null)
    setError(null)
    setNote(null)
    setF(
      tpl
        ? {
            name: tpl.builtIn ? t(tpl.name) : tpl.name,
            prompt: tpl.prompt,
            schedule: tpl.schedule,
            duration: tpl.duration ?? ''
          }
        : EMPTY
    )
    setValues(Object.fromEntries(Object.entries(BLANKS).flatMap(([k, b]) => (b.value ? [[k, b.value]] : []))))
  }
  const blanks = blanksOf(f.prompt ?? '')
  const label = (b: string): string => (BLANKS[b] ? t(BLANKS[b].label) : b)

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        const filled = fillTemplate(f.prompt ?? '', values)
        if (filled.missing.length)
          return setError(
            t('Còn thiếu: {fields}', {
              fields: filled.missing.map(label).join(', ')
            })
          )
        api.jobs.create
          .mutate({
            ...f,
            prompt: filled.prompt,
            deliver: { channel: deliver ?? 'chat', conversationId: null }
          })
          .then(
            () => {
              pick(null)
              onCreated()
            },
            (err: unknown) => setError(errorText(err))
          )
      }}
    >
      <p className="text-sm text-slate-500">
        {t('Mỗi lần chạy, agent làm nhiệm vụ với đủ công cụ, kể cả mở dịch vụ đã đăng nhập trong cửa sổ ẩn. Ghi rõ dịch vụ nào, làm gì, báo cáo gì.')}
      </p>
      <Templates list={templates} chosen={chosen} onPick={pick} onRemoved={loadTemplates} />
      <label className="block space-y-1 text-sm font-medium text-slate-700">
        <span>{t('Tên')}</span>
        <input id="cron-name" className={inputClass} placeholder={t('Tên (tuỳ chọn)')} value={f.name} onChange={(e) => set('name', e.target.value)} />
      </label>
      {blanks.map((b) => (
        // A visible label: a filled field (e.g. "10") would otherwise not say what it is
        <label key={b} htmlFor={`cron-blank-${b}`} className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{label(b)}</span>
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
          <summary className="cursor-pointer font-medium text-slate-600">{t('Xem hoặc sửa nhiệm vụ đầy đủ')}</summary>
          <textarea
            id="cron-task"
            aria-label={t('Nhiệm vụ')}
            className={`${inputClass} mt-2 min-h-24`}
            value={f.prompt}
            onChange={(e) => set('prompt', e.target.value)}
          />
        </details>
      ) : (
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{t('Nhiệm vụ')}</span>
          <textarea
            id="cron-task"
            className={`${inputClass} min-h-24`}
            placeholder={t('Vd. Mở Gmail, đọc mail chưa đọc trong hộp thư đến và tóm tắt mail quan trọng.')}
            value={f.prompt}
            onChange={(e) => set('prompt', e.target.value)}
          />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{t('Lịch chạy')}</span>
          <input id="cron-schedule" className={inputClass} value={f.schedule} onChange={(e) => set('schedule', e.target.value)} />
        </label>
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{t('Tự dừng sau')}</span>
          <input
            id="cron-duration"
            className={inputClass}
            placeholder={t('vd. 6h, 3d')}
            value={f.duration ?? ''}
            onChange={(e) => set('duration', e.target.value)}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-green-700">
          {note}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
        <Button
          type="button"
          variant="secondary"
          className="mr-auto"
          disabled={!f.prompt?.trim()}
          onClick={() => {
            setError(null)
            api.cronTemplates.save
              .mutate({
                name: f.name || (f.prompt ?? '').slice(0, 40),
                prompt: f.prompt,
                schedule: f.schedule,
                duration: f.duration
              })
              .then(
                (tpl) => {
                  setNote(t('Đã lưu template "{name}"', { name: tpl.name }))
                  setChosen(tpl.id)
                  loadTemplates()
                },
                (err: unknown) => setError(errorText(err))
              )
          }}
        >
          {t('Lưu thành template')}
        </Button>
        <span className="text-sm whitespace-nowrap text-slate-500">{t('Báo kết quả về')}</span>
        <DeliverySelect id="cron-deliver" value={deliver ?? 'chat'} onChange={setDeliver} />
        <Button type="submit">{t('Tạo job')}</Button>
      </div>
    </form>
  )
}

/** A job's reports, newest first, as a timeline. */
export function Runs({ jobId }: { jobId: string }): React.ReactNode {
  const [runs, setRuns] = useState<JobRun[] | null>(null)
  useEffect(() => {
    const load = (): void => void api.jobs.runs.query(jobId).then(setRuns)
    load()
    return onEvent('jobs:changed', load)
  }, [jobId])
  if (!runs) return null
  if (!runs.length) return <p className="text-sm text-slate-400">{t('Chưa có lần chạy nào.')}</p>
  return (
    <ol className="space-y-1">
      {runs.map((r) => (
        <li key={r.id} className="grid gap-x-4 gap-y-1 py-2 text-sm sm:grid-cols-[9rem_1fr]">
          <time className="text-slate-500 tabular-nums">{time(r.startedAt)}</time>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={r.status} />
              <span className="text-xs text-slate-500">
                {t('{n} giây', {
                  n: Math.max(1, Math.round((r.finishedAt - r.startedAt) / 1000))
                })}
              </span>
              {r.note && <span className="text-xs text-amber-800">{r.note}</span>}
            </div>
            {r.output && <p className="whitespace-pre-wrap text-slate-700">{r.output}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

const DOT: Record<Tone, string> = {
  ok: 'bg-green-600',
  warn: 'bg-amber-500',
  bad: 'bg-red-600',
  info: 'bg-indigo-600',
  mute: 'bg-slate-400'
}

/** One job as a row: state, name, schedule in words, next run and where reports go; opens to its task and reports. */
function JobRow({
  j,
  open,
  onToggle,
  act,
  onOpenConversation
}: {
  j: JobView
  open: boolean
  onToggle: () => void
  act: (fn: () => Promise<unknown>) => void
  onOpenConversation: (id: string) => void
}): React.ReactNode {
  const tone: Tone = j.running ? 'info' : !j.enabled ? 'mute' : j.lastStatus ? STATUS[j.lastStatus][1] : 'mute'
  const next = !j.schedule ? '—' : !j.enabled ? (j.nextRunAt === null ? t('đã kết thúc') : t('Tạm dừng')) : j.nextRunAt ? fromNow(j.nextRunAt) : '—'
  const iconBtn = 'rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40'
  return (
    <li className="border-t border-slate-200 first:border-t-0">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:flex-nowrap">
        <span className={`size-2.5 shrink-0 rounded-full ${DOT[tone]} ${j.running ? 'animate-pulse motion-reduce:animate-none' : ''}`} aria-hidden />
        <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={open} onClick={onToggle}>
          <span className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{j.name}</span>
            <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
            {j.schedule ? scheduleText(j.schedule.display) : t('Chạy một lần')}
            <span className="inline-flex items-center gap-1 rounded-full px-2 text-xs ring-1 ring-slate-200">
              {j.deliver.channel === 'telegram' ? <Send className="size-3" aria-hidden /> : <MessageSquare className="size-3" aria-hidden />}
              {t(DELIVERY_LABEL[j.deliver.channel])}
            </span>
          </span>
        </button>
        <div className="hidden text-right text-sm whitespace-nowrap sm:block">
          <div className="text-slate-700">{next}</div>
          <div className="text-xs text-slate-400">{t('lần tới')}</div>
        </div>
        {j.running ? (
          <StatusPill tone="info" live>
            {t('Đang chạy…')}
          </StatusPill>
        ) : (
          <StatusBadge status={j.lastStatus} />
        )}
        <div className="flex">
          <button
            type="button"
            className={iconBtn}
            aria-label={t('Chạy ngay')}
            title={t('Chạy ngay')}
            disabled={j.running}
            onClick={() => act(() => api.jobs.run.mutate(j.id))}
          >
            <Play className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconBtn}
            aria-label={j.enabled ? t('Tạm dừng') : t('Tiếp tục')}
            title={j.enabled ? t('Tạm dừng') : t('Tiếp tục')}
            onClick={() =>
              act(() =>
                api.jobs.update.mutate({
                  id: j.id,
                  patch: { enabled: !j.enabled }
                })
              )
            }
          >
            {j.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4 text-green-700" aria-hidden />}
          </button>
          <button
            type="button"
            className={`${iconBtn} hover:bg-red-50 hover:text-red-600`}
            aria-label={t('Xoá')}
            title={t('Xoá')}
            onClick={() => confirm(t('Xoá "{name}" và lịch sử của nó?', { name: j.name })) && act(() => api.jobs.remove.mutate(j.id))}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      {open && (
        <div className="space-y-4 px-4 pb-4 sm:pl-10">
          <p className="rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-700">{j.prompt}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500">
            {j.expiresAt && (
              <span>
                {t('Dừng lúc:')} {time(j.expiresAt)}
              </span>
            )}
            <span>
              {t('Lần gần nhất:')} {time(j.lastRunAt)}
            </span>
            <span className="flex items-center gap-2">
              {t('Báo kết quả về')}
              <DeliverySelect
                id={`deliver-${j.id}`}
                value={j.deliver.channel}
                onChange={(channel) =>
                  act(() =>
                    api.jobs.update.mutate({
                      id: j.id,
                      patch: { deliver: { ...j.deliver, channel } }
                    })
                  )
                }
              />
            </span>
            {j.deliver.conversationId && (
              <button className="font-medium text-indigo-700 hover:underline" onClick={() => onOpenConversation(j.deliver.conversationId!)}>
                {t('Mở phiên chat')}
              </button>
            )}
          </div>
          {j.lastStatus === 'error' && j.lastError && <p className="text-sm text-red-600">{j.lastError}</p>}
          <Runs jobId={j.id} />
        </div>
      )}
    </li>
  )
}

export default function Automation({ focusJobId, onOpenConversation }: { focusJobId?: string; onOpenConversation: (id: string) => void }): React.ReactNode {
  const [jobs, setJobs] = useState<JobView[]>([])
  const [lastTickAt, setLastTickAt] = useState(0)
  const [open, setOpen] = useState<string | null>(focusJobId ?? null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await api.jobs.list.query()
    setJobs(r.jobs)
    setLastTickAt(r.lastTickAt)
  }, [])

  useEffect(() => {
    void load()
    const off = onEvent('jobs:changed', () => void load())
    const timer = setInterval(() => void load(), 30_000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [load])

  const act = (fn: () => Promise<unknown>): void => {
    setError(null)
    fn().then(load, (e: unknown) => setError(errorText(e)))
  }

  const stale = Date.now() - lastTickAt > 3 * 60_000
  const enabled = jobs.filter((j) => j.enabled)
  const upcoming = enabled.filter((j) => j.nextRunAt).sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0]
  const weekAgo = Date.now() - 7 * 86_400_000

  return (
    <Page
      title="Scheduled"
      description={t('Việc trợ lý tự làm theo lịch, kể cả mở dịch vụ đã đăng nhập trong cửa sổ ẩn.')}
      actions={
        <>
          <span role="status">
            {stale ? (
              <StatusPill tone="warn">{t('Bộ lập lịch chưa chạy gần đây')}</StatusPill>
            ) : (
              <StatusPill tone="ok" live>
                {t('Bộ lập lịch đang chạy · {time}', {
                  time: new Date(lastTickAt).toLocaleTimeString(locale(), {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                })}
              </StatusPill>
            )}
          </span>
          <Button className="inline-flex items-center gap-1.5" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden />
            New job
          </Button>
        </>
      }
    >
      {jobs.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">
          <Stat
            label={t('Đang bật')}
            value={`${enabled.length} / ${jobs.length}`}
            sub={jobs.length - enabled.length ? t('{n} job tạm dừng', { n: jobs.length - enabled.length }) : t('tất cả đang chạy')}
          />
          <Stat
            label={t('Lần chạy tới')}
            value={
              upcoming
                ? new Date(upcoming.nextRunAt!).toLocaleTimeString(locale(), {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : '—'
            }
            sub={upcoming?.name}
          />
          <Stat label={t('Chạy trong 7 ngày')} value={String(jobs.filter((j) => (j.lastRunAt ?? 0) > weekAgo).length)} sub={t('job có báo cáo gần đây')} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {jobs.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-10 text-center ring-1 ring-slate-200">
          <AlarmClock className="size-8 text-indigo-600" aria-hidden />
          <p className="max-w-sm text-sm text-slate-500">{t('Chưa có job nào. Tạo một job để trợ lý tự đọc mail, theo dõi group hay nhắc việc theo lịch.')}</p>
          <Button onClick={() => setCreating(true)}>New job</Button>
        </div>
      ) : (
        <ul className="rounded-2xl bg-white ring-1 ring-slate-200">
          {jobs.map((j) => (
            <JobRow
              key={j.id}
              j={j}
              open={open === j.id}
              onToggle={() => setOpen(open === j.id ? null : j.id)}
              act={act}
              onOpenConversation={onOpenConversation}
            />
          ))}
        </ul>
      )}
      {creating && (
        <Dialog title="New job" wide onClose={() => setCreating(false)}>
          <CreateForm
            onCreated={() => {
              setCreating(false)
              void load()
            }}
          />
        </Dialog>
      )}
    </Page>
  )
}
