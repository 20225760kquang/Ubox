import { useCallback, useEffect, useState } from 'react'
import type { Job, JobKind, JobRun, JobStatus } from '../../../main/db'
import type { JobInput } from '../../../main/agent/scheduler'
import type { Service } from '../../../main/recipes'
import { SOURCES, type Source } from '../../../main/connectors/types'
import { Button, inputClass, SOURCE_LABEL } from '../ui'

type JobView = Job & { running: boolean }

const KIND_LABEL: Record<JobKind, string> = {
  watch: 'Theo dõi trang',
  prompt: 'Nhiệm vụ theo lịch',
  event: 'Khi có tin mới'
}

const KIND_HINT: Record<JobKind, string> = {
  watch: 'Định kỳ đọc một group, bài viết hoặc trang thông báo bằng tài khoản đã đăng nhập, chỉ báo bài mới đúng chủ đề.',
  prompt: 'Định kỳ giao việc cho agent, ví dụ tóm tắt tin chưa đọc mỗi sáng.',
  event: 'Agent xử lý ngay khi có tin hoặc thông báo khớp điều kiện; tin trả lời chỉ được gửi sau khi bạn duyệt.'
}

const STATUS: Record<JobStatus, [string, string]> = {
  ok: ['Đã báo cáo', 'bg-green-100 text-green-700'],
  silent: ['Không có gì đáng báo', 'bg-slate-100 text-slate-600'],
  no_change: ['Không có bài mới', 'bg-slate-100 text-slate-600'],
  error: ['Lỗi', 'bg-red-100 text-red-700']
}

const time = (ms: number | null): string => (ms ? new Date(ms).toLocaleString('vi-VN') : '—')

function StatusBadge({ status }: { status: JobStatus | null }): React.ReactNode {
  if (!status) return <span className="text-xs text-slate-400">chưa chạy</span>
  const [label, style] = STATUS[status]
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${style}`}>{label}</span>
}

const EMPTY: JobInput = { kind: 'watch', name: '', schedule: 'every 3h', prompt: '', serviceId: '', url: '', topic: '', source: null, keyword: '' }

function CreateForm({ services, onCreated }: { services: Service[]; onCreated: () => void }): React.ReactNode {
  const [f, setF] = useState<JobInput>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof JobInput>(k: K, v: JobInput[K]): void => setF({ ...f, [k]: v })

  return (
    <form
      className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        window.api.jobs.create(f).then(
          () => {
            setF({ ...EMPTY, kind: f.kind })
            onCreated()
          },
          (err: unknown) => setError(String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, ''))
        )
      }}
    >
      <h2 className="font-medium">Tạo việc tự động</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Loại job">
        {(Object.keys(KIND_LABEL) as JobKind[]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={f.kind === k}
            onClick={() => set('kind', k)}
            className={`rounded-full px-3 py-1 text-sm ring-1 ${f.kind === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'ring-slate-300 hover:bg-slate-50'}`}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">{KIND_HINT[f.kind]}</p>
      <input aria-label="Tên" className={inputClass} placeholder="Tên (tuỳ chọn)" value={f.name} onChange={(e) => set('name', e.target.value)} />
      {f.kind === 'watch' && (
        <>
          <select aria-label="Dịch vụ" className={inputClass} value={f.serviceId ?? ''} onChange={(e) => set('serviceId', e.target.value)}>
            <option value="">Chọn dịch vụ (tài khoản dùng để đọc)</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input aria-label="Địa chỉ cần theo dõi" className={inputClass} placeholder="https://www.facebook.com/groups/... (trống = trang chủ dịch vụ)" value={f.url ?? ''} onChange={(e) => set('url', e.target.value)} />
          <input aria-label="Chủ đề" className={inputClass} placeholder="Chủ đề cần lọc, vd. học bổng (trống = mọi bài mới)" value={f.topic} onChange={(e) => set('topic', e.target.value)} />
        </>
      )}
      {f.kind === 'event' && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Nền tảng" className={`${inputClass} w-48`} value={f.source ?? ''} onChange={(e) => set('source', (e.target.value || null) as Source | null)}>
            <option value="">Mọi nền tảng</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
          <input aria-label="Từ khoá" className={`${inputClass} flex-1`} placeholder="Chỉ tin chứa từ khoá (tuỳ chọn)" value={f.keyword} onChange={(e) => set('keyword', e.target.value)} />
        </div>
      )}
      {f.kind !== 'watch' && (
        <textarea
          aria-label="Nhiệm vụ"
          className={`${inputClass} min-h-20`}
          placeholder={f.kind === 'event' ? 'Vd. Nếu ai hỏi lịch họp, soạn câu trả lời lịch sự và đề xuất gửi.' : 'Vd. Tóm tắt các tin cần trả lời, sắp theo mức gấp.'}
          value={f.prompt}
          onChange={(e) => set('prompt', e.target.value)}
        />
      )}
      {f.kind !== 'event' && (
        <div>
          <input aria-label="Lịch chạy" className={inputClass} value={f.schedule} onChange={(e) => set('schedule', e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">
            "every 3h", "30m" (lặp lại) · "in 30m" (một lần) · "every day at 8am", "weekdays at 9am" · cron "0 9 * * *"
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit">Tạo</Button>
      </div>
    </form>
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
  if (!runs.length) return <p className="text-sm text-slate-400">Chưa có lần chạy nào.</p>
  return (
    <ol className="space-y-2">
      {runs.map((r) => (
        <li key={r.id} className="rounded-md bg-slate-50 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{time(r.startedAt)}</span>
            <StatusBadge status={r.status} />
            <span>{Math.max(1, Math.round((r.finishedAt - r.startedAt) / 1000))} giây</span>
            {r.note && <span className="text-amber-800">{r.note}</span>}
          </div>
          {r.output && <p className="mt-1 whitespace-pre-wrap">{r.output}</p>}
        </li>
      ))}
    </ol>
  )
}

export default function Automation({ focusJobId }: { focusJobId?: string }): React.ReactNode {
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
  const serviceName = (id: string | null): string => services.find((s) => s.id === id)?.name ?? 'dịch vụ đã xoá'

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold">Tự động</h1>
          <span role="status" className={`text-sm ${stale ? 'text-amber-800' : 'text-slate-500'}`}>
            {stale ? '⚠️ Bộ lập lịch chưa chạy gần đây' : `● Bộ lập lịch hoạt động · kiểm tra lúc ${new Date(lastTickAt).toLocaleTimeString('vi-VN')}`}
          </span>
        </div>
        <p className="text-sm text-slate-500">
          Các việc dưới đây chạy khi Ubox đang mở hoặc chạy nền trong khay. Máy tắt hoặc ngủ thì lần lỡ được chạy bù một lần khi Ubox chạy lại.
          Bạn cũng có thể nhờ trợ lý tạo, ví dụ "theo dõi group X về học bổng 3 lần mỗi ngày".
        </p>
        <CreateForm services={services} onCreated={() => void load()} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <section className="space-y-3">
          {jobs.length === 0 && <p className="text-sm text-slate-400">Chưa có việc tự động nào.</p>}
          {jobs.map((j) => (
            <article key={j.id} className="space-y-2 rounded-lg bg-white p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate font-medium">{j.name}</h2>
                {j.running ? <span className="text-xs text-indigo-700">Đang chạy…</span> : <StatusBadge status={j.lastStatus} />}
              </div>
              <div className="text-sm text-slate-500">
                {KIND_LABEL[j.kind]}
                {j.kind === 'watch' && ` · ${serviceName(j.serviceId)} · ${j.url}${j.topic ? ` · chủ đề "${j.topic}"` : ''}`}
                {j.kind === 'event' && ` · ${j.source ? SOURCE_LABEL[j.source] : 'mọi nền tảng'}${j.keyword ? ` · chứa "${j.keyword}"` : ''}`}
                {j.schedule && ` · lịch "${j.schedule.display}"`}
              </div>
              <div className="text-xs text-slate-500">
                {j.schedule && <>Lần tới: {j.enabled ? time(j.nextRunAt) : 'đang tạm dừng'} · </>}
                Lần gần nhất: {time(j.lastRunAt)}
              </div>
              {j.lastStatus === 'error' && j.lastError && <p className="text-sm text-red-600">{j.lastError}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={j.running} onClick={() => act(() => window.api.jobs.run(j.id))}>
                  Chạy ngay
                </Button>
                <Button variant="secondary" onClick={() => act(() => window.api.jobs.update(j.id, { enabled: !j.enabled }))}>
                  {j.enabled ? 'Tạm dừng' : 'Tiếp tục'}
                </Button>
                <Button variant="secondary" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? null : j.id)}>
                  Báo cáo
                </Button>
                <Button variant="danger" onClick={() => confirm(`Xoá "${j.name}" và lịch sử của nó?`) && act(() => window.api.jobs.remove(j.id))}>
                  Xoá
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
