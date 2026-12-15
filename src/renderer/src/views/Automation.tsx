import { locale, t } from '../../../shared/i18n'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import * as RSelect from '@radix-ui/react-select'
import { AlarmClock, CheckCircle2, ChevronDown, ChevronRight, Clock, Loader2, FileText, Library, Pause, Pencil, Play, Plus, Search, Trash2, X } from 'lucide-react'
import type { Delivery, Job, JobRun, JobStatus } from '../../../main/desktop/db'
import { BUILTIN_TEMPLATES, fieldOk, GROUPS, jobFields, jobPrompt, MAX_COUNT, readJobPrompt, shownValue, type CronTemplate, type TemplateField } from '../../../shared/cron-templates'
import { EN } from '../../../shared/i18n-en'
import { readReport } from '../../../shared/report'
import { nextRun, parseDuration, parseSchedule } from '../../../shared/schedule'
import { CATEGORY_LABEL, recipeOf, type Service } from '../../../shared/recipes'
import { Button, Dialog, inputClass, ServiceIcon } from '../ui'
import { api, onEvent } from '../api'
import { Card, errorText, Page, StatusPill, type Tone } from '../ui/form'
import { Markdown } from './agent/Markdown'
import { clockDate, fromFrequency, scheduleText, toFrequency, type Frequency } from './schedule-text'

type JobView = Job & { running: boolean; services: string[] }
/** A paused job's state; not t('Tạm dừng'), which is the "Pause" button in English */
const paused = (): string => (locale().startsWith('vi') ? 'Tạm dừng' : 'Paused')

const STATUS: Record<JobStatus, [string, Tone]> = {
  ok: ['Đã báo cáo', 'ok'],
  silent: ['Không có gì mới', 'mute'],
  partial: ['Chưa xong', 'warn'],
  no_change: ['Không có bài mới', 'mute'],
  error: ['Lỗi', 'bad']
}

export function StatusBadge({ status }: { status: JobStatus | null }): React.ReactNode {
  if (!status) return <StatusPill>{t('chưa chạy')}</StatusPill>
  const [label, tone] = STATUS[status]
  return <StatusPill tone={tone}>{t(label)}</StatusPill>
}

const DELIVERY_LABEL: Record<Delivery['channel'], string> = {
  telegram: 'App và Telegram',
  chat: 'Chỉ trong app'
}

const PRESETS: [Frequency['kind'], string][] = [
  ['hourly', 'Mỗi giờ'],
  ['daily', 'Mỗi ngày'],
  ['weekdays', 'Ngày thường (T2–T6)'],
  ['weekly', 'Mỗi tuần'],
  ['custom', 'Tuỳ chỉnh']
]
const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy']
const DEFAULT_SCHEDULE = 'every day at 8am'
const heading = 'text-sm font-semibold text-slate-800'
/** inputClass at another width: appending a width would lose to its w-full */
const sized = (w: string): string => inputClass.replace('w-full', w)
const startCard = (on: boolean): string =>
  `flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${on ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300 hover:bg-slate-50'}`
const tplName = (x: CronTemplate): string => (x.builtIn ? t(x.name) : x.name)
const tplText = (x: CronTemplate): string => (x.builtIn ? t(x.description) : x.description || x.prompt.slice(0, 80))

/** Templates in their groups, filtered by a search box; the user's own ones (under General) can be deleted. */
function TemplateList({ list, onPick, onRemoved }: { list: CronTemplate[]; onPick: (x: CronTemplate) => void; onRemoved: () => void }): React.ReactNode {
  const [q, setQ] = useState('')
  const shown = list.filter((x) => `${tplName(x)} ${tplText(x)}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" className={`${inputClass} pl-9`} placeholder={t('Tìm template')} aria-label={t('Tìm template')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="rounded-lg border border-slate-200 p-2">
        {GROUPS.map(([g, label]) => {
          const items = shown.filter((x) => (x.group ?? 'general') === g)
          if (!items.length) return null
          return (
            <section key={g} className="mb-2 last:mb-0" aria-label={t(label)}>
              <h3 className="mx-2 my-1 inline-block rounded border border-slate-300 px-1.5 text-xs text-slate-600">{t(label)}</h3>
              <ul>
                {items.map((x) => (
                  <li key={x.id} className="relative">
                    <button type="button" className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-slate-100 ${x.builtIn ? '' : 'pr-9'}`} onClick={() => onPick(x)}>
                      <span className="block text-sm font-medium text-slate-900">{tplName(x)}</span>
                      <span className="block truncate text-xs text-slate-500">{tplText(x)}</span>
                    </button>
                    {!x.builtIn && (
                      <button
                        type="button"
                        aria-label={t('Xoá template "{name}"', { name: x.name })}
                        className="absolute top-2 right-2 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        onClick={() => void api.cronTemplates.remove.mutate(x.id).then(onRemoved)}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {!shown.length && <p className="p-3 text-sm text-slate-400">{t('Không có template nào khớp.')}</p>}
      </div>
    </div>
  )
}

/** A platform to pick, with each service's logo (a native <select> cannot show one): its kind first, then other web apps. */
function ServicePicker({
  id,
  value,
  onChange,
  fits,
  others
}: {
  id: string
  value: string
  onChange: (id: string) => void
  fits: Service[]
  others: Service[]
}): React.ReactNode {
  const chosen = [...fits, ...others].find((x) => x.id === value)
  const item = (x: Service): React.ReactNode => (
    <RSelect.Item
      key={x.id}
      value={x.id}
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-indigo-50 data-[state=checked]:font-semibold"
    >
      <ServiceIcon source={x.recipe} name={x.name} icon={x.options.icon} size="size-5" />
      <RSelect.ItemText>{x.name}</RSelect.ItemText>
    </RSelect.Item>
  )
  return (
    <RSelect.Root value={value} onValueChange={onChange}>
      <RSelect.Trigger id={id} className={`${sized('w-auto min-w-56')} inline-flex items-center gap-2 text-left`}>
        <RSelect.Value>
          {chosen && (
            <span className="flex items-center gap-2">
              <ServiceIcon source={chosen.recipe} name={chosen.name} icon={chosen.options.icon} size="size-5" />
              {chosen.name}
            </span>
          )}
        </RSelect.Value>
        <RSelect.Icon className="ml-auto">
          <ChevronDown className="size-4 text-slate-500" aria-hidden />
        </RSelect.Icon>
      </RSelect.Trigger>
      {/* No portal: the content stays inside the modal <dialog>, which sits in the top layer above <body> */}
      <RSelect.Content
        position="popper"
        sideOffset={4}
        className="z-50 max-h-72 min-w-(--radix-select-trigger-width) overflow-y-auto rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200"
      >
        <RSelect.Viewport>
          {fits.map(item)}
          {others.length > 0 && (
            <RSelect.Group>
              <RSelect.Label className="px-2 pt-2 pb-1 text-xs text-slate-500">{t('Dịch vụ khác')}</RSelect.Label>
              {others.map(item)}
            </RSelect.Group>
          )}
        </RSelect.Viewport>
      </RSelect.Content>
    </RSelect.Root>
  )
}

/** What makes a task cheap and useful, each with words to copy; from runs that wandered for lack of them */
const PROMPT_TIPS: [string, string][] = [
  ['Chỉ rõ nơi cần xem', 'Tên dịch vụ và link group, trang hoặc bài post, để agent không phải tự đi tìm.'],
  ['Giới hạn số kết quả', 'Vd. "lấy tối đa 5 bài mới nhất".'],
  ['Giới hạn thời gian', 'Vd. "chỉ lấy bài đăng trong 24 giờ qua".'],
  ['Nói khi nào dừng', 'Vd. "cuộn 3 lần liền không có bài đúng chủ đề thì dừng". Thiếu câu này agent có thể tìm rất lâu.'],
  ['Nói rõ cần báo gì', 'Vd. "mỗi bài một dòng: người đăng, ý chính, link".'],
  ['Nói khi nào không cần báo', 'Vd. "không có gì mới thì không cần báo".'],
  ['Mỗi job một việc', 'Nhiều việc thì tách thành nhiều job, dễ theo dõi và dễ sửa hơn.'],
  ['Chọn tần suất vừa đủ', 'Chạy mỗi giờ là 24 lần mỗi ngày, tốn hơn nhiều so với chạy một lần.']
]

function PromptGuide(): React.ReactNode {
  return (
    <div className="space-y-4 text-sm">
      <ul className="list-disc space-y-2 pl-5 text-slate-600 marker:text-slate-400">
        {PROMPT_TIPS.map(([tip, how]) => (
          <li key={tip}>
            <strong className="font-semibold text-slate-800">{t(tip)}.</strong> {t(how)}
          </li>
        ))}
      </ul>
      <dl className="space-y-3 border-t border-slate-200 pt-4">
        <div>
          <dt className="font-semibold text-slate-800">{t('Chưa rõ, dễ tốn')}</dt>
          <dd className="text-slate-600">{t('Tìm bài về kí túc xá.')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-slate-800">{t('Rõ ràng, tiết kiệm')}</dt>
          <dd className="text-slate-600">
            {t(
              'Mở group https://www.facebook.com/groups/abc trên Facebook, tìm bài về kí túc xá đăng trong 7 ngày qua, lấy tối đa 5 bài. Cuộn 3 lần liền không có bài đúng chủ đề thì dừng. Mỗi bài một dòng: người đăng, ý chính, link. Không có bài mới thì không cần báo.'
            )}
          </dd>
        </div>
      </dl>
    </div>
  )
}

/** "New job" as a panel on the right: start blank or from a template, then the task, how often, where reports go. */
function JobDrawer({ job, onClose, onSaved }: { /** The job to edit; none makes a new one */ job?: Job; onClose: () => void; onSaved: (job: { id: string; name: string }) => void }): React.ReactNode {
  /** The edited job as the form had it. Taken once: the list reloads every 30 s and must not undo what is being typed */
  const [saved] = useState(() => {
    if (!job) return null
    const { instruction, notes, context } = readJobPrompt(job.prompt)
    const made = jobFields(context)
    const display = job.schedule?.display ?? DEFAULT_SCHEDULE
    const text = inAppLanguage(instruction, BUILTIN_TEMPLATES.map((x) => x.prompt))
    return { job, made, display, tpl: { id: '', name: job.name, description: '', prompt: text, notes, fields: made.map((m) => m.field), schedule: display } satisfies CronTemplate }
  })
  const [start, setStart] = useState<'blank' | 'template' | null>(saved ? 'blank' : null)
  const [tpl, setTpl] = useState<CronTemplate | null>(saved?.tpl ?? null)
  const [name, setName] = useState(saved?.job.name ?? '')
  const [prompt, setPrompt] = useState(saved?.tpl.prompt ?? '')
  const [freq, setFreq] = useState<Frequency>(() => toFrequency(saved?.display ?? DEFAULT_SCHEDULE))
  const [duration, setDuration] = useState('')
  const [telegram, setTelegram] = useState(saved?.job.deliver.channel === 'telegram')
  const [bot, setBot] = useState(false)
  const [templates, setTemplates] = useState<CronTemplate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [services, setServices] = useState<Service[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  /** "Now" for the first-run preview; render must not read the clock */
  const [openedAt] = useState(Date.now)
  /** Creating takes seconds (main checks the task with the guardrail model first): one request at a time */
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const loadTemplates = useCallback(() => void api.cronTemplates.list.query().then(setTemplates), [])
  useEffect(() => {
    loadTemplates()
    void api.services.list.query().then((l) => {
      const on = l.filter((x) => x.enabled)
      setServices(on)
      if (!saved) return
      const valueOf = (f: TemplateField, v?: string): string => (f.kind === 'service' ? (on.find((x) => x.name === shownValue(v ?? ''))?.id ?? '') : (v ?? (f.kind === 'count' ? '10' : '')))
      setValues(Object.fromEntries(saved.made.map(({ field, value }) => [field.key, valueOf(field, value)])))
    })
    // Telegram by default when the bot is running, so reports reach the user away from the computer
    void api.telegramBot.status.query().then((b) => {
      setBot(b.state === 'connected')
      if (!saved) setTelegram(b.state === 'connected')
    })
  }, [loadTemplates, saved])

  /**
   * The services a field offers: those of its kind, then the user's own web apps (FPT Chat…), which have no kind and
   * so are offered everywhere rather than asking the user to classify them
   */
  const servicesFor = (f: TemplateField): [Service[], Service[]] =>
    f.category
      ? [services.filter((x) => recipeOf(x.recipe)?.category === f.category), services.filter((x) => recipeOf(x.recipe)?.category === 'custom')]
      : [services, []]
  const fields = tpl?.fields ?? []
  const fill = (x: CronTemplate | null): void => {
    setTpl(x)
    setName(x ? tplName(x) : '')
    setPrompt(x ? (x.builtIn ? t(x.prompt) : x.prompt) : '')
    setFreq(toFrequency(x?.schedule ?? DEFAULT_SCHEDULE))
    setDuration(x?.duration ?? '')
    // Filled in already: the platform, with the first of the user's services that fits, and how many results
    setValues(Object.fromEntries((x?.fields ?? []).map((f) => [f.key, f.kind === 'service' ? (servicesFor(f).flat()[0]?.id ?? '') : f.kind === 'count' ? '10' : ''])))
    setError(null)
    setNote(null)
  }
  const editing = start === 'blank' || tpl !== null
  const schedule = fromFrequency(freq)
  let first: number | null = null
  let preview: string | null = null
  let scheduleError: string | null = null
  try {
    const s = parseSchedule(schedule)
    first = nextRun(s, openedAt)
    if (s.kind === 'cron' && freq.kind === 'custom') preview = scheduleText(s.expr)
  } catch (e) {
    scheduleError = schedule.trim() ? errorText(e) : null
  }
  // A stop time before the first run makes a job that never runs (e.g. a template's 6h, then "every day")
  let durationError: string | null = null
  const newSchedule = !saved || schedule !== fromFrequency(toFrequency(saved.display))
  if (first !== null && (duration.trim() || newSchedule)) {
    try {
      const end = duration.trim() ? openedAt + parseDuration(duration) * 60_000 : saved?.job.expiresAt
      if (end && first > end) durationError = t('Job sẽ tự dừng trước lần chạy đầu tiên. Tăng "Tự dừng sau" (mục Nâng cao) hoặc đổi tần suất.')
    } catch (e) {
      durationError = errorText(e)
    }
  }
  const ready = editing && !!prompt.trim() && (first !== null || !newSchedule) && !durationError && fields.every((f) => fieldOk(f, values[f.key]))
  /** What the user chose, as the agent reads it at the top of the job's task */
  const context = (): [string, string][] =>
    fields.map((f) => {
      const v = values[f.key] ?? ''
      const x = f.kind === 'service' ? services.find((s) => s.id === v) : undefined
      const platform = x && (recipeOf(x.recipe)?.name ?? x.recipe)
      return [t(f.label), x ? `dịch vụ "${x.name}"${x.name === platform ? '' : ` (${platform})`}` : v]
    })

  const save = (): void => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    const task = jobPrompt(prompt, tpl?.notes, context())
    const input = {
      // Not left to main, which would name it after the task's first words: those are the fields, not the instruction
      name: name.trim() || prompt.trim().slice(0, 60),
      duration,
      deliver: { channel: telegram ? ('telegram' as const) : ('chat' as const), conversationId: saved?.job.deliver.conversationId ?? null },
      // Only when changed: a new schedule books a new run, a new task goes through the guardrail model
      ...(newSchedule && { schedule }),
      ...(task !== saved?.job.prompt && { prompt: task })
    }
    ;(saved ? api.jobs.update.mutate({ id: saved.job.id, patch: input }) : api.jobs.create.mutate(input)).then(onSaved, (err: unknown) => {
      sending.current = false
      setBusy(false)
      setError(errorText(err))
    })
  }
  const saveTemplate = (): void => {
    setError(null)
    api.cronTemplates.save.mutate({ name: name || prompt.slice(0, 40), prompt, notes: tpl?.notes, fields: tpl?.fields, schedule, duration }).then(
      (x) => {
        setNote(t('Đã lưu template "{name}"', { name: x.name }))
        loadTemplates()
      },
      (err: unknown) => setError(errorText(err))
    )
  }

  return (
    <Dialog
      side
      wide
      title={saved ? t('Sửa job') : t('Tạo job mới')}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-2">
          {/* In the footer, not below the form, so it shows without scrolling */}
          {(error ?? durationError) && (
            <p role="alert" className="text-sm text-red-600">
              {error ?? durationError}
            </p>
          )}
          {note && (
            <p role="status" className="text-sm text-green-700">
              {note}
            </p>
          )}
          {editing && newSchedule && first !== null && (
            <p className="flex items-center justify-end gap-1.5 text-xs text-slate-500">
              <Clock className="size-3.5" aria-hidden />
              {saved ? t('Lần chạy tới:') : t('Lần chạy đầu:')} {clockDate(first)}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button type="button" className="mr-auto rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100" onClick={onClose}>
              {t('Huỷ')}
            </button>
            <Button variant="secondary" type="button" disabled={!ready || busy} onClick={saveTemplate}>
              {t('Lưu thành template')}
            </Button>
            <Button type="submit" form="cron-form" disabled={!ready || busy} aria-busy={busy} className="inline-flex items-center gap-1.5">
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {saved ? (busy ? t('Đang lưu…') : t('Lưu thay đổi')) : busy ? t('Đang tạo…') : t('Tạo job')}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="cron-form"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !busy) save()
        }}
      >
        {!saved && (
          <div className="space-y-1.5">
            <span className={heading}>{t('Bắt đầu từ')}</span>
            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label={t('Bắt đầu từ')}>
              <button
                type="button"
                role="radio"
                aria-checked={start === 'blank'}
                className={startCard(start === 'blank')}
                onClick={() => {
                  setStart('blank')
                  fill(null)
                }}
              >
                <FileText className="size-5 shrink-0 text-slate-600" aria-hidden />
                <span>
                  <span className="block text-sm font-semibold">{t('Trống')}</span>
                  <span className="block text-xs text-slate-500">{t('Tự viết nhiệm vụ')}</span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={start === 'template'}
                className={startCard(start === 'template')}
                onClick={() => {
                  setStart('template')
                  fill(null)
                }}
              >
                <Library className="size-5 shrink-0 text-slate-600" aria-hidden />
                <span>
                  <span className="block text-sm font-semibold">Template</span>
                  <span className="block text-xs text-slate-500">{t('Chọn từ template có sẵn')}</span>
                </span>
              </button>
            </div>
          </div>
        )}

        {start === null && (
          <section className="space-y-3 rounded-xl bg-slate-100 p-4">
            <h3 className={heading}>{t('Viết nhiệm vụ thế nào để job chạy nhanh và ít tốn')}</h3>
            <PromptGuide />
          </section>
        )}

        {start === 'template' &&
          (tpl ? (
            <p className="text-xs text-slate-500">
              {t('Từ template:')} {tplName(tpl)}{' '}
              <button type="button" className="font-medium text-slate-800 underline underline-offset-2 hover:text-indigo-700" onClick={() => fill(null)}>
                {t('Đổi')}
              </button>
            </p>
          ) : (
            <TemplateList list={templates} onPick={fill} onRemoved={loadTemplates} />
          ))}

        {editing && (
          <>
            <label className="block space-y-1.5">
              <span className={heading}>
                {t('Tên')} <span className="text-xs font-normal text-slate-500">({t('tuỳ chọn')})</span>
              </span>
              <input id="cron-name" className={inputClass} placeholder={t('Vd. Tóm tắt mail buổi sáng')} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            {fields.map((f) => {
              const v = values[f.key] ?? ''
              const set = (value: string): void => setValues({ ...values, [f.key]: value })
              const [fits, others] = f.kind === 'service' ? servicesFor(f) : [[], []]
              return (
                <div key={f.key} className="space-y-1.5">
                  <label htmlFor={`cron-field-${f.key}`} className={`block ${heading}`}>
                    {t(f.label)} {f.optional && <span className="text-xs font-normal text-slate-500">({t('tuỳ chọn')})</span>}
                  </label>
                  {f.kind !== 'service' ? (
                    <input
                      id={`cron-field-${f.key}`}
                      type={f.kind === 'url' ? 'url' : f.kind === 'count' ? 'number' : 'text'}
                      {...(f.kind === 'count' && { min: 1, max: MAX_COUNT })}
                      className={f.kind === 'count' ? sized('w-28') : inputClass}
                      placeholder={f.placeholder ? t(f.placeholder) : ''}
                      value={v}
                      onChange={(e) => set(e.target.value)}
                    />
                  ) : fits.length + others.length ? (
                    <ServicePicker id={`cron-field-${f.key}`} value={v} onChange={set} fits={fits} others={others} />
                  ) : (
                    <p role="alert" className="text-xs text-amber-700">
                      {t('Chưa có dịch vụ {kind} nào. Thêm dịch vụ ở thanh bên trái rồi mở lại form.', { kind: t(CATEGORY_LABEL[f.category ?? 'custom']).toLowerCase() })}
                    </p>
                  )}
                  {f.kind === 'url' && v.trim() && !fieldOk(f, v) && <p className="text-xs text-red-600">{t('Link cần bắt đầu bằng https://')}</p>}
                  {f.kind === 'count' && !fieldOk(f, v) && <p className="text-xs text-red-600">{t('Nhập số từ 1 đến {max}', { max: MAX_COUNT })}</p>}
                </div>
              )
            })}
            <label className="block space-y-1.5">
              <span className={heading}>{t('Nhiệm vụ')}</span>
              <textarea
                id="cron-task"
                className={`${inputClass} min-h-28`}
                placeholder={t('Mỗi lần chạy agent làm gì? Vd. Mở Gmail, đọc mail chưa đọc trong hộp thư đến và tóm tắt mail quan trọng.')}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            {/* The tips stay at hand while a task is written from scratch; a template already words its own */}
            {start === 'blank' && !saved && (
              <details className="group rounded-xl bg-slate-100 px-4 py-3">
                <summary className={`flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden ${heading}`}>
                  {t('Gợi ý viết nhiệm vụ')}
                  <ChevronDown className="size-4 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="mt-3">
                  <PromptGuide />
                </div>
              </details>
            )}
            <div className="space-y-1.5">
              <label htmlFor="cron-frequency" className={`block ${heading}`}>
                {t('Tần suất')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="cron-frequency"
                  className={sized('w-auto')}
                  value={freq.kind}
                  // Custom starts from the preset's own words, so the user edits rather than retypes
                  onChange={(e) => setFreq({ ...freq, kind: e.target.value as Frequency['kind'], text: freq.kind === 'custom' ? freq.text : schedule })}
                >
                  {PRESETS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {t(l)}
                    </option>
                  ))}
                </select>
                {freq.kind === 'weekly' && (
                  <select aria-label={t('Thứ')} className={sized('w-auto')} value={freq.day} onChange={(e) => setFreq({ ...freq, day: Number(e.target.value) })}>
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={i}>
                        {t(d)}
                      </option>
                    ))}
                  </select>
                )}
                {freq.kind !== 'hourly' && freq.kind !== 'custom' && (
                  <>
                    <span className="text-sm text-slate-500">{t('lúc')}</span>
                    <input
                      type="time"
                      aria-label={t('Giờ chạy')}
                      className={sized('w-32')}
                      value={freq.time}
                      onChange={(e) => e.target.value && setFreq({ ...freq, time: e.target.value })}
                    />
                  </>
                )}
              </div>
              {freq.kind === 'custom' && (
                <>
                  <input id="cron-schedule" className={inputClass} placeholder="every 2h" value={freq.text} onChange={(e) => setFreq({ ...freq, text: e.target.value })} />
                  <p className="text-xs text-slate-500">{t('Viết như "every 2h", "weekdays at 9am" hoặc cron "0 9 * * 1-5".')}</p>
                </>
              )}
              {scheduleError ? (
                <p role="alert" className="text-xs text-red-600">
                  {scheduleError}
                </p>
              ) : (
                preview && <p className="text-xs text-slate-500">{preview}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className={heading}>{t('Gửi kết quả tới')}</span>
                <span className="text-xs text-slate-500">{t('Mọi lần chạy đều lưu trong app')}</span>
              </div>
              <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <label className={`flex items-center gap-2 text-sm ${bot ? 'text-slate-800' : 'text-slate-400'}`}>
                  <input
                    id="cron-deliver"
                    type="checkbox"
                    className="size-4 accent-indigo-600"
                    disabled={!bot && !telegram}
                    checked={telegram}
                    onChange={(e) => setTelegram(e.target.checked)}
                  />
                  Telegram
                </label>
                {!bot && <p className="text-xs text-slate-500">{t('Chưa kết nối kênh nhắn tin nào. Kết nối Telegram ở trang Channels.')}</p>}
                <p className="text-xs text-slate-500">{t('Không chọn? Kết quả vẫn lưu trong phiên chat của job.')}</p>
              </div>
            </div>

            <details className="group rounded-xl bg-slate-100 px-4 py-3">
              <summary className={`flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden ${heading}`}>
                {t('Nâng cao')}
                <ChevronDown className="size-4 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <label className="mt-3 block space-y-1.5">
                <span className={`block ${heading}`}>{t('Tự dừng sau')}</span>
                <input id="cron-duration" className={sized('w-40')} placeholder={t('vd. 6h, 3d')} value={duration} onChange={(e) => setDuration(e.target.value)} />
                <span className="block text-xs text-slate-500">{saved?.job.expiresAt
                    ? t('Để trống thì giữ nguyên: tự dừng lúc {time}.', { time: clockDate(saved.job.expiresAt) })
                    : t('Để trống thì chạy cho tới khi bạn tạm dừng hoặc xoá.')}</span>
              </label>
            </details>
          </>
        )}

      </form>
    </Dialog>
  )
}

/**
 * A job's runs, newest first: when, how it went and the one line that matters; a run opens to its full report.
 * The stored text goes through readReport again for runs made before it existed ("…long reasoning… [SILENT]").
 */
export function Runs({ jobId }: { jobId: string }): React.ReactNode {
  const [runs, setRuns] = useState<JobRun[] | null>(null)
  useEffect(() => {
    const load = (): void => void api.jobs.runs.query(jobId).then(setRuns)
    load()
    return onEvent('jobs:changed', load)
  }, [jobId])
  if (!runs) return null
  if (!runs.length) return <p className="rounded-2xl bg-slate-100 px-6 py-5 text-sm text-slate-500">{t('Chưa có lần chạy nào.')}</p>
  return (
    <div className="divide-y divide-slate-200 rounded-lg bg-white text-sm ring-1 ring-slate-200">
      {runs.map((r) => {
        const { silent, text, headline, body } = readReport(r.output)
        const quiet = r.status === 'silent' || (r.status === 'ok' && silent)
        return (
          <details key={r.id} className="group">
            <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-2.5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
              <time className="w-36 shrink-0 text-slate-500 tabular-nums">{clockDate(r.startedAt)}</time>
              {r.status === 'ok' && !quiet ? null : <StatusBadge status={quiet ? 'silent' : r.status} />}
              <span className="line-clamp-2 min-w-0 flex-1 text-slate-800 group-open:line-clamp-none">{!quiet && headline}</span>
              <ChevronDown className="mt-0.5 size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-2 px-3 pb-3 text-slate-700 sm:pl-[10.5rem]">
              {(quiet ? text : body) && <Markdown text={quiet ? text : body} done />}
              <p className="text-xs text-slate-500">
                {[r.note, t('Chạy trong {n} giây', { n: Math.max(1, Math.round((r.finishedAt - r.startedAt) / 1000)) })].filter(Boolean).join(' · ')}
              </p>
            </div>
          </details>
        )
      })}
    </div>
  )
}

/** How the job's page names a template's fields; a field not listed keeps its label from the form */
const SHOWN: Record<string, string> = {
  'Nền tảng': 'Nền tảng thực hiện',
  'Chủ đề': 'Chủ đề cần tìm',
  'Link bài post': 'Link bài post muốn theo dõi',
  'Chỉ tìm trong group hoặc trang': 'Chỉ tìm trong group hoặc trang',
  'Số bài tối đa mỗi lần': 'Số bài tối đa mỗi lần'
}
/** A template's text stored in either language, in the language of the app now; the user's own text as is */
const inAppLanguage = (text: string, known: string[]): string => {
  const vi = known.find((k) => k === text || EN[k] === text)
  return vi ? t(SHOWN[vi] ?? vi) : text
}

/** A job's task as one running text: the instruction as the form had it, then each field, the user's value in bold. */
function JobTask({ prompt }: { prompt: string }): React.ReactNode {
  const [all, setAll] = useState(false)
  const { context, instruction } = readJobPrompt(prompt)
  // Jobs made in a chat may carry service ids, which say nothing to the user
  const text = inAppLanguage(instruction, BUILTIN_TEMPLATES.map((x) => x.prompt)).replace(/\s*\(id [0-9a-f-]{36}\)/g, '')
  // Every built-in template fits; only the long tasks an assistant wrote in a chat are folded
  const long = instruction.length > 500
  return (
    <div className="text-sm text-slate-800">
      <p className={`break-words whitespace-pre-wrap ${long && !all ? 'line-clamp-3' : ''}`}>
        {text}
        {context.length > 0 && !/[.!?…]$/.test(text) && '.'}
        {context.map(([label, value]) => (
          <Fragment key={label}>
            {' '}
            {inAppLanguage(label, Object.keys(SHOWN))}: <strong className="font-semibold">{shownValue(value)}</strong>.
          </Fragment>
        ))}
      </p>
      {long && (
        <button type="button" className="font-medium text-indigo-700 hover:underline" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t('Thu gọn') : t('Xem thêm')}
        </button>
      )}
    </div>
  )
}

/** How often a job runs, in the form's words ("Mỗi ngày lúc 22:00"); other schedules as scheduleText reads them */
function frequencyText(display: string): string {
  const f = toFrequency(display)
  if (f.kind === 'custom') return scheduleText(display)
  const every = t(f.kind === 'weekly' ? WEEKDAYS[f.day] : PRESETS.find(([k]) => k === f.kind)![1])
  return f.kind === 'hourly' ? every : `${every} ${t('lúc')} ${f.time}`
}

function JobState({ j }: { j: JobView }): React.ReactNode {
  if (j.running) return <StatusPill live>{t('Đang chạy…')}</StatusPill>
  if (j.enabled) return <StatusPill tone="ok">{t('Sẵn sàng')}</StatusPill>
  return <StatusPill>{j.schedule && j.nextRunAt === null ? t('Đã kết thúc') : paused()}</StatusPill>
}

/** One job in the list: where it works, its name and its state; everything else is on its own page. */
function JobRow({ j, services, onOpen }: { j: JobView; /** Most used first: their logos say what the job is about at a glance */ services: Service[]; onOpen: () => void }): React.ReactNode {
  return (
    <tr id={`job-${j.id}`} className="cursor-pointer scroll-mt-4 border-t border-slate-200 align-middle hover:bg-slate-50" onClick={onOpen}>
      <td className="py-3.5 pr-3 pl-5">
        <span className={`flex w-12 shrink-0 items-center ${j.enabled ? '' : 'opacity-50 grayscale'}`} title={services.map((s) => s.name).join(', ')}>
          {services.length ? (
            services.slice(0, 3).map((s) => (
              <span key={s.id} className="-ml-2 rounded-lg bg-white p-0.5 first:ml-0">
                <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
              </span>
            ))
          ) : (
            <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <AlarmClock className="size-4" aria-hidden />
            </span>
          )}
        </span>
      </td>
      <td className="max-w-0 py-3.5 pr-3">
        <button type="button" className="w-full truncate text-left font-semibold">
          {j.name}
        </button>
      </td>
      <td className="py-3.5 pr-5 whitespace-nowrap">
        <span className="flex items-center justify-between gap-2">
          <JobState j={j} />
          <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
        </span>
      </td>
    </tr>
  )
}

const iconButton = 'inline-flex size-8 items-center justify-center p-0!'

/** One job's own page, laid out as a routine in Hermes: its task beside when it runs, then its run history. */
function JobDetail({
  j,
  notice,
  onBack,
  onEdit,
  act,
  onOpenConversation
}: {
  j: JobView
  /** Errors and confirmations of the page, under the title */
  notice: React.ReactNode
  onBack: () => void
  onEdit: () => void
  act: (fn: () => Promise<unknown>) => void
  onOpenConversation: (id: string) => void
}): React.ReactNode {
  const toggle = j.enabled ? t('Tạm dừng') : t('Tiếp tục')
  const facts: [string, React.ReactNode][] = [
    [t('Tần suất'), j.schedule ? frequencyText(j.schedule.display) : t('Chạy một lần')],
    [t('Lần gần nhất'), j.lastRunAt ? clockDate(j.lastRunAt) : t('Chưa chạy lần nào')],
    [t('Lần chạy tới'), j.enabled && j.nextRunAt ? clockDate(j.nextRunAt) : '—'],
    ...(j.expiresAt ? [[t('Tự dừng lúc'), clockDate(j.expiresAt)] as [string, string]] : []),
    [
      t('Gửi kết quả tới'),
      <>
        {t(DELIVERY_LABEL[j.deliver.channel])}
        {j.deliver.conversationId && (
          <button className="block font-medium text-indigo-700 hover:underline" onClick={() => onOpenConversation(j.deliver.conversationId!)}>
            {t('Mở phiên chat')}
          </button>
        )}
      </>
    ]
  ]
  return (
    <Page
      wide
      crumb={
        <nav className="mb-1 flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
          <button type="button" className="hover:text-slate-900 hover:underline" onClick={onBack}>
            Scheduled
          </button>
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{j.name}</span>
        </nav>
      }
      title={
        <span className="flex flex-wrap items-center gap-3">
          {j.name}
          <span className="inline-flex text-base tracking-normal">
            <JobState j={j} />
          </span>
        </span>
      }
      actions={
        <>
          <Button disabled={j.running} onClick={() => act(() => api.jobs.run.mutate(j.id))}>
            {j.running ? t('Đang chạy…') : t('Chạy ngay')}
          </Button>
          <Button variant="secondary" className={iconButton} aria-label={toggle} title={toggle} onClick={() => act(() => api.jobs.update.mutate({ id: j.id, patch: { enabled: !j.enabled } }))}>
            {j.enabled ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </Button>
          <Button variant="secondary" className={iconButton} aria-label={t('Sửa job')} title={t('Sửa job')} onClick={onEdit}>
            <Pencil className="size-4" aria-hidden />
          </Button>
          <Button
            variant="danger"
            className={iconButton}
            aria-label={t('Xoá')}
            title={t('Xoá')}
            onClick={() =>
              confirm(t('Xoá "{name}" và lịch sử của nó?', { name: j.name })) &&
              act(async () => {
                await api.jobs.remove.mutate(j.id)
                onBack()
              })
            }
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </>
      }
    >
      {notice}
      <section className="grid gap-x-10 gap-y-6 rounded-2xl bg-slate-100 p-6 md:grid-cols-[1fr_14rem]">
        <div className="min-w-0 space-y-2">
          <h2 className={heading}>{t('Nhiệm vụ')}</h2>
          <JobTask prompt={j.prompt} />
        </div>
        <dl className="space-y-4 text-sm">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold text-slate-800">{label}</dt>
              <dd className="mt-0.5 text-slate-600">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="space-y-2">
        <h2 className={heading}>{t('Lịch sử chạy')}</h2>
        <Runs jobId={j.id} />
      </section>
    </Page>
  )
}

export default function Automation({ focusJobId, onOpenConversation }: { focusJobId?: string; onOpenConversation: (id: string) => void }): React.ReactNode {
  const [jobs, setJobs] = useState<JobView[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [open, setOpen] = useState<string | null>(focusJobId ?? null)
  const [form, setForm] = useState<'create' | 'edit' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const doneTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const load = useCallback(async () => {
    const r = await api.jobs.list.query()
    setJobs(r.jobs)
  }, [])
  useEffect(() => {
    void api.services.list.query().then(setServices)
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
  const show = (id: string | null): void => {
    setOpen(id)
    setError(null)
  }
  const job = jobs.find((j) => j.id === open)

  const notice = (
    <>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-green-50 px-4 py-2.5 text-sm text-green-800 ring-1 ring-green-200">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          {done}
        </p>
      )}
    </>
  )
  const newJob = (className = ''): React.ReactNode => (
    <Button className={`inline-flex items-center gap-1.5 ${className}`} onClick={() => setForm('create')}>
      <Plus className="size-4" aria-hidden />
      New job
    </Button>
  )

  return (
    <>
      {job ? (
        <JobDetail key={job.id} j={job} notice={notice} onBack={() => show(null)} onEdit={() => setForm('edit')} act={act} onOpenConversation={onOpenConversation} />
      ) : (
        <Page title="Scheduled" wide actions={newJob()}>
          {notice}
          {jobs.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl bg-slate-100 px-6 py-8 text-center">
              <p className="text-sm font-semibold text-slate-900">{t('Chưa có job nào')}</p>
              <p className="max-w-md text-sm text-slate-500">{t('Để trợ lý tự làm việc vào giờ bạn chọn, như đọc mail, theo dõi group hay nhắc việc, rồi gửi kết quả cho bạn.')}</p>
              {newJob('mt-2')}
            </div>
          ) : (
            <Card flat title={t('Danh sách job')}>
              <table className="w-full table-fixed text-left">
                <colgroup>
                  <col className="w-28" />
                  <col />
                  <col className="w-44" />
                </colgroup>
                <thead className="text-xs font-medium text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-3 pl-5 font-medium whitespace-nowrap">{t('Nền tảng')}</th>
                    <th className="py-2.5 pr-3 font-medium">{t('Tác vụ')}</th>
                    <th className="py-2.5 pr-3 font-medium">{t('Trạng thái')}</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <JobRow key={j.id} j={j} services={j.services.map((id) => services.find((s) => s.id === id)).filter((s) => s !== undefined)} onOpen={() => show(j.id)} />
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </Page>
      )}
      {form && (
        <JobDrawer
          job={form === 'edit' ? job : undefined}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            // Back on the page the form was opened from, with a word that it worked
            setForm(null)
            setDone(form === 'edit' ? t('Đã lưu job "{name}".', { name: saved.name }) : t('Đã tạo job "{name}".', { name: saved.name }))
            clearTimeout(doneTimer.current)
            doneTimer.current = setTimeout(() => setDone(null), 6000)
            void load().then(() => requestAnimationFrame(() => document.getElementById(`job-${saved.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })))
          }}
        />
      )}
    </>
  )
}
