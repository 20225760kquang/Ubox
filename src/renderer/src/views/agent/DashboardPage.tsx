import { locale, t } from '../../../../main/desktop/i18n'
import { useEffect, useState } from 'react'
import type { SystemSample } from '../../../../main/desktop/system-stats'
import type { GuardEvent, UsageRow, UsageTotal } from '../../../../main/desktop/db'
import { inputClass } from '../../ui'
import { Card, Page } from '../form'
import { Runs } from '../Automation'

type CronRow = Awaited<ReturnType<typeof window.api.dashboard.cron>>[number]
type Usage = Awaited<ReturnType<typeof window.api.dashboard.usage>>

const POLL_MS = 2000
const HISTORY = 60

const gb = (b: number): string => `${(b / 1024 ** 3).toFixed(1)} GB`
const mb = (b: number): string => (b >= 1024 ** 3 ? gb(b) : `${Math.round(b / 1024 ** 2)} MB`)
const pct = (n: number): string => `${n.toFixed(1)}%`
const tokens = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n))
const usd = (n: number | null): string => (n === null ? '—' : n > 0 && n < 0.0001 ? '<$0.0001' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`)
const when = (ms: number | null): string => (ms ? new Date(ms).toLocaleString(locale()) : '—')
const uptime = (s: number): string => {
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : `${h}h ${m}m`
}

/** The last HISTORY values as a small line, scaled to their own peak (at least 10%) so a quiet machine still shows a shape. */
function Sparkline({ values, className }: { values: number[]; className: string }): React.ReactNode {
  const w = 120
  const h = 28
  const top = Math.max(10, ...values)
  // Newest sample on the right edge, like a scrolling chart
  const pts = values.map((v, i) => `${w - ((values.length - 1 - i) / (HISTORY - 1)) * w},${h - 2 - (Math.max(0, v) / top) * (h - 4)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-7 w-28 shrink-0" aria-hidden="true">
      <polyline points={pts} fill="none" strokeWidth="1.5" className={className} />
    </svg>
  )
}

function Meter({ label, app, machine, appHistory, machineHistory }: { label: string; app: string; machine: string; appHistory: number[]; machineHistory: number[] }): React.ReactNode {
  return (
    <div className="space-y-1.5 rounded-md p-3 ring-1 ring-slate-200">
      <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="flex items-center gap-3">
        <span className="w-20 text-xs text-slate-500">Ubox</span>
        <span className="w-40 text-sm font-semibold whitespace-nowrap tabular-nums text-indigo-700">{app}</span>
        <Sparkline values={appHistory} className="stroke-indigo-500" />
      </div>
      <div className="flex items-center gap-3">
        <span className="w-20 text-xs text-slate-500">{t('Toàn máy')}</span>
        <span className="w-40 text-sm font-semibold whitespace-nowrap tabular-nums">{machine}</span>
        <Sparkline values={machineHistory} className="stroke-slate-400" />
      </div>
    </div>
  )
}

const Fact = ({ label, value }: { label: string; value: string }): React.ReactNode => (
  <div className="min-w-0">
    <div className="text-xs tracking-wide text-slate-500 uppercase">{label}</div>
    <div className="truncate text-sm tabular-nums">{value}</div>
  </div>
)

const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }): React.ReactNode => (
  <div className="rounded-md p-3 ring-1 ring-slate-200">
    <div className="text-xs text-slate-500">{label}</div>
    <div className="text-xl font-semibold tabular-nums">{value}</div>
    {sub && <div className="text-xs text-slate-500 tabular-nums">{sub}</div>}
  </div>
)

/** What Ubox and the whole machine use, sampled every 2 s while the tab is open. */
function SystemCard(): React.ReactNode {
  const [s, setS] = useState<SystemSample | null>(null)
  const [hist, setHist] = useState({ appCpu: [] as number[], cpu: [] as number[], appMem: [] as number[], mem: [] as number[] })
  useEffect(() => {
    const tick = (): void =>
      void window.api.dashboard.system().then((x) => {
        setS(x)
        const keep = (a: number[], v: number): number[] => [...a, v].slice(-HISTORY)
        setHist((h) => ({
          appCpu: keep(h.appCpu, x.app.cpu),
          cpu: keep(h.cpu, x.system.cpu),
          appMem: keep(h.appMem, (x.app.memory / x.system.memoryTotal) * 100),
          mem: keep(h.mem, (x.system.memoryUsed / x.system.memoryTotal) * 100)
        }))
      })
    tick()
    const timer = setInterval(tick, POLL_MS)
    return () => clearInterval(timer)
  }, [])
  if (!s) return <Card title={t('Hệ thống')} />
  const memShare = (b: number): string => `${mb(b)} (${pct((b / s.system.memoryTotal) * 100)})`
  return (
    <Card title={t('Hệ thống')} aside={<span className="text-xs text-slate-400">{t('cập nhật mỗi 2 giây')}</span>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Meter label="CPU" app={pct(s.app.cpu)} machine={`${pct(s.system.cpu)} · ${s.system.cores} cores`} appHistory={hist.appCpu} machineHistory={hist.cpu} />
        <Meter label="RAM" app={memShare(s.app.memory)} machine={`${gb(s.system.memoryUsed)} / ${gb(s.system.memoryTotal)}`} appHistory={hist.appMem} machineHistory={hist.mem} />
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 pt-1 md:grid-cols-3">
        <Fact label="OS" value={s.host.os} />
        <Fact label="Arch" value={s.host.arch} />
        <Fact label="Host" value={s.host.hostname} />
        <Fact label="Ubox" value={`v${s.host.appVersion} · Electron ${s.host.electron}`} />
        <Fact label={t('Tiến trình của Ubox')} value={String(s.app.processes)} />
        <Fact label="Load avg" value={s.system.load.map((l) => l.toFixed(2)).join(' / ')} />
        <Fact label="Disk" value={s.system.diskTotal ? `${gb(s.system.diskUsed!)} / ${gb(s.system.diskTotal)} (${pct((s.system.diskUsed! / s.system.diskTotal) * 100)})` : '—'} />
        <Fact label="Uptime" value={uptime(s.system.uptime)} />
      </div>
    </Card>
  )
}

const STATUS_STYLE: Record<string, string> = {
  ok: 'bg-green-100 text-green-700',
  silent: 'bg-slate-100 text-slate-600',
  partial: 'bg-amber-100 text-amber-800',
  error: 'bg-red-100 text-red-700',
  stopped: 'bg-slate-100 text-slate-600'
}
const Badge = ({ s }: { s: string | null }): React.ReactNode =>
  s ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[s] ?? 'bg-slate-100 text-slate-600'}`}>{s}</span> : <span className="text-xs text-slate-400">—</span>

/** Every cron job with how often it ran, since when and on which accounts; its reports one click away. */
function CronCard({ onOpenJob }: { onOpenJob: (id: string) => void }): React.ReactNode {
  const [jobs, setJobs] = useState<CronRow[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Awaited<ReturnType<typeof window.api.dashboard.searchReports>>>([])
  useEffect(() => {
    const load = (): void => void window.api.dashboard.cron().then(setJobs)
    load()
    return window.api.jobs.onChanged(load)
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => void (q.trim() ? window.api.dashboard.searchReports(q) : Promise.resolve([])).then(setHits), 250)
    return () => clearTimeout(timer)
  }, [q])
  const total = jobs.reduce((n, j) => n + j.runCount, 0)
  return (
    <Card title="Cron">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t('Tổng số job')} value={String(jobs.length)} />
        <Tile label={t('Đang bật')} value={String(jobs.filter((j) => j.enabled).length)} />
        <Tile label={t('Đang chạy')} value={String(jobs.filter((j) => j.running).length)} />
        <Tile label={t('Tổng lần chạy')} value={String(total)} />
      </div>
      {jobs.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">{t('Job')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Lịch')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Số lần chạy')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Chạy từ')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Tài khoản')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Lần gần nhất')}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3">
                    <button className="text-left font-medium text-indigo-700 hover:underline" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? null : j.id)}>
                      {j.name}
                    </button>
                    <div className="text-xs text-slate-500">{j.running ? t('Đang chạy…') : j.enabled ? t('Đang bật') : t('Đã tắt')}</div>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap text-slate-600">{j.schedule?.display ?? '—'}</td>
                  <td className="py-2 pr-3 tabular-nums">{j.runCount}</td>
                  <td className="py-2 pr-3 text-slate-600">{when(j.firstRunAt)}</td>
                  <td className="py-2 pr-3 text-slate-600">{j.accounts.join(', ') || '—'}</td>
                  <td className="py-2 pr-3">
                    <Badge s={j.lastStatus} /> <span className="text-xs text-slate-500">{when(j.lastRunAt)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <div className="space-y-2 rounded-md bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{t('Lịch sử báo cáo')}</span>
            <button className="text-xs text-indigo-700 hover:underline" onClick={() => onOpenJob(open)}>
              {t('Mở trong Cron')}
            </button>
          </div>
          <Runs jobId={open} />
        </div>
      )}
      <input id="dashboard-report-search" aria-label={t('Tìm trong báo cáo cron')} className={inputClass} placeholder={t('Tìm trong báo cáo cron…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.map((h, i) => (
        <div key={i} className="rounded-md p-3 text-sm ring-1 ring-slate-200">
          <div className="text-xs text-slate-500">
            {h.title} · {when(h.ts)}
          </div>
          <p className="line-clamp-3 whitespace-pre-wrap">{h.text}</p>
        </div>
      ))}
    </Card>
  )
}

const KIND: Record<UsageRow['kind'], string> = { chat: 'Chat', cron: 'Cron', review: 'Review', title: 'Title', guard: 'Guardrail' }

function UsageTiles({ label, u }: { label: string; u: UsageTotal }): React.ReactNode {
  return <Tile label={label} value={usd(u.costUsd)} sub={`${tokens(u.inputTokens)} in · ${tokens(u.outputTokens)} out · ${u.runs} ${t('lượt')}`} />
}

/** What the model cost and every agent run behind it (chat turns, cron runs, reviews, titles). */
function UsageCard({ onOpenConversation, onOpenJob }: { onOpenConversation: (id: string) => void; onOpenJob: (id: string) => void }): React.ReactNode {
  const [u, setU] = useState<Usage | null>(null)
  useEffect(() => {
    const load = (): void => void window.api.dashboard.usage().then(setU)
    load()
    const timer = setInterval(load, 10_000)
    return () => clearInterval(timer)
  }, [])
  if (!u) return <Card title={t('LLM & phiên agent')} />
  return (
    <Card title={t('LLM & phiên agent')} aside={<span className="text-xs text-slate-400">{t('chi phí theo giá provider công bố; endpoint tự triển khai không tính')}</span>}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <UsageTiles label={t('Hôm nay')} u={u.today.total} />
        <UsageTiles label={t('7 ngày')} u={u.week.total} />
        <UsageTiles label={t('30 ngày')} u={u.month.total} />
      </div>
      {u.month.byModel.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">{t('Model (30 ngày)')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Lượt')}</th>
                <th className="py-1.5 pr-3 font-medium">Input</th>
                <th className="py-1.5 pr-3 font-medium">Cached</th>
                <th className="py-1.5 pr-3 font-medium">Output</th>
                <th className="py-1.5 pr-3 font-medium">{t('Chi phí')}</th>
              </tr>
            </thead>
            <tbody>
              {u.month.byModel.map((m) => (
                <tr key={m.provider + m.model} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3">
                    {m.model} <span className="text-xs text-slate-500">· {m.provider}</span>
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{m.runs}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{tokens(m.inputTokens)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{tokens(m.cachedTokens)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{tokens(m.outputTokens)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{usd(m.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="text-sm font-medium">{t('Phiên gần đây')}</div>
      {!u.recent.length && <p className="text-sm text-slate-400">{t('Chưa có phiên nào được ghi.')}</p>}
      {u.recent.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">{t('Lúc')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Loại')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Phiên')}</th>
                <th className="py-1.5 pr-3 font-medium">Token</th>
                <th className="py-1.5 pr-3 font-medium">Tool</th>
                <th className="py-1.5 pr-3 font-medium">{t('Thời gian')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Chi phí')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Trạng thái')}</th>
              </tr>
            </thead>
            <tbody>
              {u.recent.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3 whitespace-nowrap text-slate-600">{when(r.ts)}</td>
                  <td className="py-1.5 pr-3">{KIND[r.kind]}</td>
                  <td className="max-w-56 truncate py-1.5 pr-3">
                    {r.ref ? (
                      <button className="truncate text-indigo-700 hover:underline" onClick={() => (r.kind === 'cron' ? onOpenJob(r.ref!) : onOpenConversation(r.ref!))}>
                        {r.label || r.ref.slice(0, 8)}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">
                    {tokens(r.inputTokens)} / {tokens(r.outputTokens)}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{r.toolCalls}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{(r.ms / 1000).toFixed(1)}s</td>
                  <td className="py-1.5 pr-3 tabular-nums">{usd(r.costUsd)}</td>
                  <td className="py-1.5 pr-3">
                    <Badge s={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

const ORIGIN: Record<GuardEvent['origin'], string> = { chat: 'Chat', telegram: 'Telegram', cron: 'Cron', 'cron-form': 'Form Cron' }

/** Requests the misuse policy blocked: where they came from, what was asked and why it was refused. */
function GuardCard({ onOpenConversation, onOpenJob }: { onOpenConversation: (id: string) => void; onOpenJob: (id: string) => void }): React.ReactNode {
  const [events, setEvents] = useState<GuardEvent[] | null>(null)
  useEffect(() => {
    const load = (): void => void window.api.dashboard.guard().then(setEvents)
    load()
    const timer = setInterval(load, 10_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <Card title="Guardrail" aside={<span className="text-xs text-slate-400">{t('yêu cầu bị chặn vì dùng tự động hoá sai mục đích')}</span>}>
      {events && !events.length && <p className="text-sm text-slate-400">{t('Chưa có yêu cầu nào bị chặn.')}</p>}
      {events && events.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">{t('Lúc')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Nguồn')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Yêu cầu')}</th>
                <th className="py-1.5 pr-3 font-medium">{t('Lý do')}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap text-slate-600">{when(e.ts)}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {e.ref ? (
                      <button className="text-indigo-700 hover:underline" onClick={() => (e.origin.startsWith('cron') ? onOpenJob(e.ref!) : onOpenConversation(e.ref!))}>
                        {ORIGIN[e.origin]}
                      </button>
                    ) : (
                      ORIGIN[e.origin]
                    )}
                  </td>
                  <td className="max-w-80 py-1.5 pr-3">
                    <span className="line-clamp-2" title={e.request}>
                      {e.request}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-rose-700">{e.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** Resources, cron jobs, and LLM cost with the agent sessions behind it, in one place. */
export default function DashboardPage({ onOpenConversation, onOpenJob }: { onOpenConversation: (id: string) => void; onOpenJob: (id: string) => void }): React.ReactNode {
  return (
    <Page title="Dashboard" wide>
      <SystemCard />
      <CronCard onOpenJob={onOpenJob} />
      <UsageCard onOpenConversation={onOpenConversation} onOpenJob={onOpenJob} />
      <GuardCard onOpenConversation={onOpenConversation} onOpenJob={onOpenJob} />
    </Page>
  )
}
