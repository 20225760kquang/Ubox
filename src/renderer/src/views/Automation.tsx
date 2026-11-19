import { locale, t } from '../../../main/i18n'
import { useCallback, useEffect, useState } from 'react'
import type { Delivery, Job, JobKind, JobRun, JobStatus } from '../../../main/db'
import type { JobInput } from '../../../main/agent/scheduler'
import { MAX_PLAYBOOK_CHARS, type Service } from '../../../main/recipes'
import { SOURCES, type Source } from '../../../main/connectors/types'
import { Button, inputClass, SOURCE_LABEL } from '../ui'

type JobView = Job & { running: boolean; feedbackPending: number }

const KIND_LABEL: Record<JobKind, string> = {
  watch: 'Theo dõi trang',
  post: 'Theo dõi bài viết',
  prompt: 'Nhiệm vụ theo lịch',
  event: 'Khi có tin mới'
}

const KIND_HINT: Record<JobKind, string> = {
  watch: 'Định kỳ đọc một group, bài viết hoặc trang thông báo bằng tài khoản đã đăng nhập, chỉ báo bài mới đúng chủ đề.',
  post: 'Theo dõi bình luận và cảm xúc của một bài: lần đầu ghi mốc, sau đó chỉ báo bình luận mới hoặc cảm xúc tăng rõ, hết hạn thì tổng kết.',
  prompt: 'Định kỳ giao việc cho agent, ví dụ tóm tắt tin chưa đọc mỗi sáng.',
  event: 'Agent xử lý ngay khi có tin hoặc thông báo khớp điều kiện; tin trả lời chỉ được gửi sau khi bạn duyệt.'
}

const STATUS: Record<JobStatus, [string, string]> = {
  ok: ['Đã báo cáo', 'bg-green-100 text-green-700'],
  silent: ['Không có gì đáng báo', 'bg-slate-100 text-slate-600'],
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

const EMPTY: JobInput = { kind: 'watch', name: '', schedule: 'every 3h', prompt: '', serviceId: '', url: '', topic: '', source: null, keyword: '', duration: '' }
const POST_DEFAULTS = { schedule: 'every 15m', duration: '6h' }

function CreateForm({ services, onCreated }: { services: Service[]; onCreated: () => void }): React.ReactNode {
  const [f, setF] = useState<JobInput>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [deliver, setDeliver] = useState<Delivery['channel'] | null>(null)
  const set = <K extends keyof JobInput>(k: K, v: JobInput[K]): void => setF({ ...f, [k]: v })
  // Telegram by default when the bot is running, so reports reach the user away from the computer
  useEffect(() => void window.api.telegramBot.status().then((b) => setDeliver((d) => d ?? (b.state === 'connected' ? 'telegram' : 'chat'))), [])

  return (
    <form
      className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        window.api.jobs.create({ ...f, deliver: { channel: deliver ?? 'chat', conversationId: null } }).then(
          () => {
            setF({ ...EMPTY, kind: f.kind })
            onCreated()
          },
          (err: unknown) => setError(String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, ''))
        )
      }}
    >
      <h2 className="font-medium">{t('Tạo việc tự động')}</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Loại job')}>
        {(Object.keys(KIND_LABEL) as JobKind[]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={f.kind === k}
            onClick={() => setF({ ...f, kind: k, ...(k === 'post' ? POST_DEFAULTS : f.kind === 'post' ? { schedule: EMPTY.schedule, duration: '' } : {}) })}
            className={`rounded-full px-3 py-1 text-sm ring-1 ${f.kind === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'ring-slate-300 hover:bg-slate-50'}`}
          >
            {t(KIND_LABEL[k])}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">{t(KIND_HINT[f.kind])}</p>
      <input aria-label={t('Tên')} className={inputClass} placeholder={t('Tên (tuỳ chọn)')} value={f.name} onChange={(e) => set('name', e.target.value)} />
      {(f.kind === 'watch' || f.kind === 'post') && (
        <>
          <select aria-label={t('Dịch vụ')} className={inputClass} value={f.serviceId ?? ''} onChange={(e) => set('serviceId', e.target.value)}>
            <option value="">{t('Chọn dịch vụ (tài khoản dùng để đọc)')}</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            aria-label={t('Địa chỉ cần theo dõi')}
            className={inputClass}
            placeholder={f.kind === 'post' ? t('Địa chỉ của bài viết, vd. https://www.facebook.com/groups/.../posts/...') : t('https://www.facebook.com/groups/... (trống = trang chủ dịch vụ)')}
            value={f.url ?? ''}
            onChange={(e) => set('url', e.target.value)}
          />
          {f.kind === 'watch' && <input aria-label={t('Chủ đề')} className={inputClass} placeholder={t('Chủ đề cần lọc, vd. học bổng (trống = mọi bài mới)')} value={f.topic} onChange={(e) => set('topic', e.target.value)} />}
        </>
      )}
      {f.kind === 'event' && (
        <div className="flex flex-wrap gap-2">
          <select aria-label={t('Nền tảng')} className={`${inputClass} w-48`} value={f.source ?? ''} onChange={(e) => set('source', (e.target.value || null) as Source | null)}>
            <option value="">{t('Mọi nền tảng')}</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
          <input aria-label={t('Từ khoá')} className={`${inputClass} flex-1`} placeholder={t('Chỉ tin chứa từ khoá (tuỳ chọn)')} value={f.keyword} onChange={(e) => set('keyword', e.target.value)} />
        </div>
      )}
      {(f.kind === 'prompt' || f.kind === 'event') && (
        <textarea
          aria-label={t('Nhiệm vụ')}
          className={`${inputClass} min-h-20`}
          placeholder={f.kind === 'event' ? t('Vd. Nếu ai hỏi lịch họp, soạn câu trả lời lịch sự và đề xuất gửi.') : t('Vd. Tóm tắt các tin cần trả lời, sắp theo mức gấp.')}
          value={f.prompt}
          onChange={(e) => set('prompt', e.target.value)}
        />
      )}
      {f.kind !== 'event' && (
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
          <p className="mt-1 text-xs text-slate-500">
            {t('"every 3h", "30m" (lặp lại) · "in 30m" (một lần) · "every day at 8am", "weekdays at 9am" · cron "0 9 * * *"')}
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <span className="text-sm whitespace-nowrap text-slate-500">{t('Báo kết quả về')}</span>
        <DeliverySelect value={deliver ?? 'chat'} onChange={setDeliver} />
        <Button type="submit">{t('Tạo')}</Button>
      </div>
    </form>
  )
}

/** 👍/👎 on one report, with an optional reason: the only input the learning loop accepts. */
function Feedback({ run }: { run: JobRun }): React.ReactNode {
  const [note, setNote] = useState(run.feedbackNote ?? '')
  const [asking, setAsking] = useState(false)
  const give = (verdict: 1 | -1 | null, text = ''): void => void window.api.jobs.feedback(run.id, verdict, text)
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <button
        aria-label={t('Báo cáo hữu ích')}
        aria-pressed={run.feedback === 1}
        className={`rounded px-2 py-0.5 ring-1 ${run.feedback === 1 ? 'bg-green-100 ring-green-700' : 'ring-slate-300'}`}
        onClick={() => give(run.feedback === 1 ? null : 1)}
      >
        👍
      </button>
      <button
        aria-label={t('Báo cáo không hữu ích')}
        aria-pressed={run.feedback === -1}
        className={`rounded px-2 py-0.5 ring-1 ${run.feedback === -1 ? 'bg-red-100 ring-red-700' : 'ring-slate-300'}`}
        onClick={() => {
          setAsking(true)
          give(-1, note)
        }}
      >
        👎
      </button>
      {(asking || run.feedbackNote) && (
        <form
          className="flex flex-1 gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            give(run.feedback ?? -1, note)
            setAsking(false)
          }}
        >
          <input
            aria-label={t('Lý do')}
            className={`${inputClass} py-0.5 text-xs`}
            placeholder={t('Vì sao? Vd. không cần bài tuyển dụng, chỉ học bổng thạc sĩ')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button type="submit" variant="secondary" className="py-0.5 text-xs">
            {t('Lưu')}
          </Button>
        </form>
      )}
    </div>
  )
}

/** The learned criteria, editable, plus the reviewer's proposal waiting for approval. */
function Playbook({ job, onError }: { job: JobView; onError: (e: string) => void }): React.ReactNode {
  const [text, setText] = useState(job.playbook)
  const [busy, setBusy] = useState(false)
  useEffect(() => setText(job.playbook), [job.playbook])
  const call = (fn: () => Promise<unknown>): void => {
    setBusy(true)
    fn()
      .catch((e: unknown) => onError(String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '')))
      .finally(() => setBusy(false))
  }
  return (
    <div className="space-y-2 rounded-md bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('Tiêu chí đã học')}</h3>
        <Button variant="secondary" disabled={busy || !job.feedbackPending} onClick={() => call(() => window.api.jobs.review(job.id))}>
          {busy ? t('Đang học…') : t('Học từ {n} phản hồi mới', { n: job.feedbackPending })}
        </Button>
      </div>
      {job.proposal && (
        <div role="status" className="space-y-2 rounded-md bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
          <p className="font-medium">{t('Đề xuất từ phản hồi của bạn')}{job.proposalReason ? `: ${job.proposalReason}` : ''}</p>
          <p className="whitespace-pre-wrap">{job.proposal}</p>
          <div className="flex gap-2">
            <Button onClick={() => call(() => window.api.jobs.decide(job.id, true))}>{t('Duyệt')}</Button>
            <Button variant="secondary" onClick={() => call(() => window.api.jobs.decide(job.id, false))}>
              {t('Bỏ')}
            </Button>
          </div>
        </div>
      )}
      <textarea
        aria-label={t('Tiêu chí đã học')}
        className={`${inputClass} min-h-16 text-sm`}
        maxLength={MAX_PLAYBOOK_CHARS}
        placeholder={t('Chưa có. Chấm 👍/👎 các báo cáo (kèm lý do), Ubox sẽ đề xuất tiêu chí; bạn cũng có thể tự viết.')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text !== job.playbook && (
        <Button variant="secondary" onClick={() => call(() => window.api.jobs.update(job.id, { playbook: text }))}>
          {t('Lưu tiêu chí')}
        </Button>
      )}
    </div>
  )
}

function Runs({ jobId }: { jobId: string }): React.ReactNode {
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
          {r.status === 'ok' && <Feedback run={r} />}
        </li>
      ))}
    </ol>
  )
}

type Suggestion = { serviceId: string; service: string; url: string; title: string; days: number; visits: number }

/** Pages the user keeps coming back to, learned from behaviour: one click turns them into a watch. */
function Suggestions({ onCreated }: { onCreated: () => void }): React.ReactNode {
  const [list, setList] = useState<Suggestion[]>([])
  const load = useCallback(() => void window.api.activity.stats().then((s) => setList(s.suggestions)), [])
  useEffect(load, [load])
  if (!list.length) return null
  return (
    <section className="space-y-2 rounded-lg bg-indigo-50 p-4 ring-1 ring-slate-200">
      <h2 className="font-medium">{t('Gợi ý từ thói quen của bạn')}</h2>
      {list.map((p) => (
        <div key={p.serviceId + p.url} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate">
            {p.title || p.url} <span className="text-slate-500">· {p.service} · {t('xem {n} ngày trong 2 tuần', { n: p.days })}</span>
          </span>
          <Button
            variant="secondary"
            onClick={() =>
              void window.api.jobs
                .create({ kind: 'watch', name: (p.title || t('Trang hay xem')).slice(0, 60), serviceId: p.serviceId, url: p.url, schedule: 'every 3h' })
                .then(() => {
                  load()
                  onCreated()
                })
            }
          >
            {t('Theo dõi bài mới')}
          </Button>
        </div>
      ))}
    </section>
  )
}

export default function Automation({ focusJobId, onOpenConversation }: { focusJobId?: string; onOpenConversation: (id: string) => void }): React.ReactNode {
  const [jobs, setJobs] = useState<JobView[]>([])
  const [lastTickAt, setLastTickAt] = useState(0)
  const [services, setServices] = useState<Service[]>([])
  const [open, setOpen] = useState<string | null>(focusJobId ?? null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await window.api.jobs.list()
    setJobs(r.jobs)
    setLastTickAt(r.lastTickAt)
  }, [])

  useEffect(() => {
    void load()
    void window.api.services.list().then(setServices)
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
  const serviceName = (id: string | null): string => services.find((s) => s.id === id)?.name ?? t('dịch vụ đã xoá')

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold">Cron</h1>
          <span role="status" className={`text-sm ${stale ? 'text-amber-800' : 'text-slate-500'}`}>
            {stale ? t('⚠️ Bộ lập lịch chưa chạy gần đây') : t('● Bộ lập lịch hoạt động · kiểm tra lúc {time}', { time: new Date(lastTickAt).toLocaleTimeString(locale()) })}
          </span>
        </div>
        <p className="text-sm text-slate-500">
          {t('Việc trợ lý tự làm theo lịch hoặc khi có tin mới, chạy khi Ubox đang mở hoặc chạy nền trong khay. Máy tắt hoặc ngủ thì lần lỡ được chạy bù một lần khi Ubox chạy lại. Kết quả báo về bot Telegram hoặc một phiên chat trong app; việc nhờ trợ lý tạo (vd. "theo dõi group X về học bổng 3 lần mỗi ngày") báo về đúng nơi bạn nhờ.')}
        </p>
        <Suggestions onCreated={() => void load()} />
        <CreateForm services={services} onCreated={() => void load()} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <section className="space-y-3">
          {jobs.length === 0 && <p className="text-sm text-slate-400">{t('Chưa có việc tự động nào.')}</p>}
          {jobs.map((j) => (
            <article key={j.id} className="space-y-2 rounded-lg bg-white p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate font-medium">{j.name}</h2>
                {j.running ? <span className="text-xs text-indigo-700">{t('Đang chạy…')}</span> : <StatusBadge status={j.lastStatus} />}
              </div>
              <div className="text-sm text-slate-500">
                {t(KIND_LABEL[j.kind])}
                {(j.kind === 'watch' || j.kind === 'post') && ` · ${serviceName(j.serviceId)} · ${j.url}${j.topic ? ` · ${t('chủ đề "{topic}"', { topic: j.topic })}` : ''}`}
                {j.kind === 'event' && ` · ${j.source ? SOURCE_LABEL[j.source] : t('mọi nền tảng')}${j.keyword ? ` · ${t('chứa "{keyword}"', { keyword: j.keyword })}` : ''}`}
                {j.schedule && ` · ${t('lịch "{schedule}"', { schedule: j.schedule.display })}`}
              </div>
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
                  {t('Báo cáo')}{j.proposal ? ` · ${t('có đề xuất')}` : ''}
                </Button>
                <Button variant="danger" onClick={() => confirm(t('Xoá "{name}" và lịch sử của nó?', { name: j.name })) && act(() => window.api.jobs.remove(j.id))}>
                  {t('Xoá')}
                </Button>
              </div>
              {open === j.id && (
                <>
                  <Playbook job={j} onError={setError} />
                  <Runs jobId={j.id} />
                </>
              )}
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}
