import { locale, t } from '../../../../shared/i18n'
import { useEffect, useState } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Search } from 'lucide-react'
import type { SystemSample } from '../../../../main/desktop/system-stats'
import type { UsageRow } from '../../../../main/desktop/db'
import { Card, Page, Segmented, Stat, StatusPill, type Tone } from '../../ui/form'
import { Runs } from '../Automation'
import { scheduleText } from '../schedule-text'
import { api, onEvent, type Outputs } from '../../api'

type CronRow = Outputs['dashboard']['cron'][number]
type Usage = Outputs['dashboard']['usage']

const POLL_MS = 2000
const HISTORY = 60

const gb = (b: number): string => `${(b / 1024 ** 3).toFixed(1)} GB`
const mb = (b: number): string => (b >= 1024 ** 3 ? gb(b) : `${Math.round(b / 1024 ** 2)} MB`)
const pct = (n: number): string => `${n.toFixed(1)}%`
const tokens = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n))
const usd = (n: number | null): string => (n === null ? '—' : n === 0 ? '$0' : n < 0.0001 ? '<$0.0001' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`)
const when = (ms: number | null): string =>
  ms
    ? new Date(ms).toLocaleString(locale(), {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—'
const uptime = (s: number): string => {
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : `${h}h ${m}m`
}

const KIND: Record<UsageRow['kind'], string> = {
  chat: 'Chat',
  cron: 'Cron',
  review: 'Review',
  title: 'Title',
  guard: 'Guardrail'
}
const RUN_TONE: Record<string, Tone> = {
  ok: 'ok',
  silent: 'mute',
  partial: 'warn',
  error: 'bad',
  stopped: 'mute',
  no_change: 'mute'
}
const Badge = ({ s }: { s: string | null }): React.ReactNode =>
  s ? <StatusPill tone={RUN_TONE[s] ?? 'mute'}>{s}</StatusPill> : <span className="text-xs text-slate-400">—</span>

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-slate-500'
const td = 'px-3 py-2.5'

/** The last 30 local days, filling days with no run, so the chart has one bar per day. */
function thirtyDays(days: Usage['days']): { label: string; cost: number; tokens: number; today: boolean }[] {
  const byDay = new Map(days.map((d) => [d.day, d]))
  const now = new Date()
  return Array.from({ length: 30 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29 + i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const u = byDay.get(key)
    return {
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      cost: u?.costUsd ?? 0,
      tokens: (u?.inputTokens ?? 0) + (u?.outputTokens ?? 0),
      today: i === 29
    }
  })
}

/** Cost or tokens per day for 30 days, today's bar in full colour. */
function DailyChart({ days }: { days: Usage['days'] }): React.ReactNode {
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost')
  const data = thirtyDays(days)
  const peak = data.reduce((a, b) => (b[metric] > a[metric] ? b : a), data[0])
  const fmt = (v: number): string => (metric === 'cost' ? usd(v) : tokens(v))
  return (
    <Card
      title={t('Chi phí và token 30 ngày qua')}
      description={
        peak[metric] > 0
          ? t('Cao nhất ngày {day}: {value}', {
              day: peak.label,
              value: fmt(peak[metric])
            })
          : t('Chưa có lượt nào được ghi.')
      }
      aside={
        <Segmented
          label={t('Số liệu')}
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'cost', label: t('Chi phí') },
            { value: 'tokens', label: 'Token' }
          ]}
        />
      }
    >
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="currentColor" className="text-slate-200" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={24}
              tick={{ fill: 'currentColor', fontSize: 12 }}
              className="text-slate-500"
            />
            <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={fmt} tick={{ fill: 'currentColor', fontSize: 12 }} className="text-slate-500" />
            <Tooltip cursor={{ fillOpacity: 0.08 }} formatter={(v) => [fmt(Number(v)), metric === 'cost' ? t('Chi phí') : 'Token']} />
            <Bar dataKey={metric} radius={[4, 4, 0, 0]} maxBarSize={18}>
              {data.map((d) => (
                <Cell key={d.label} fill="#4f46e5" fillOpacity={d.today ? 1 : 0.4} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function SessionsTable({
  rows,
  onOpenConversation,
  onOpenJob
}: {
  rows: Usage['recent']
  onOpenConversation: (id: string) => void
  onOpenJob: (id: string) => void
}): React.ReactNode {
  if (!rows.length) return <p className="text-sm text-slate-400">{t('Chưa có phiên nào được ghi.')}</p>
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="border-b border-slate-200">
          <tr>
            <th className={`${th} pl-5`}>{t('Lúc')}</th>
            <th className={th}>{t('Loại')}</th>
            <th className={th}>{t('Phiên')}</th>
            <th className={th}>Token</th>
            <th className={th}>Tool</th>
            <th className={th}>{t('Thời gian')}</th>
            <th className={th}>{t('Chi phí')}</th>
            <th className={`${th} pr-5`}>{t('Trạng thái')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={`${td} pl-5 whitespace-nowrap text-slate-600`}>{when(r.ts)}</td>
              <td className={td}>
                <span className="rounded-full px-2 py-0.5 text-xs ring-1 ring-slate-200">{KIND[r.kind]}</span>
              </td>
              <td className={`${td} max-w-64`}>
                {r.ref ? (
                  <button
                    className="block max-w-full truncate font-medium text-indigo-700 hover:underline"
                    onClick={() => (r.kind === 'cron' ? onOpenJob(r.ref!) : onOpenConversation(r.ref!))}
                  >
                    {r.label || r.ref.slice(0, 8)}
                  </button>
                ) : (
                  <span className="text-slate-600">{r.label || '—'}</span>
                )}
              </td>
              <td className={`${td} whitespace-nowrap`}>
                {tokens(r.inputTokens)} / {tokens(r.outputTokens)}
              </td>
              <td className={td}>{r.toolCalls}</td>
              <td className={td}>{(r.ms / 1000).toFixed(1)}s</td>
              <td className={td}>{usd(r.costUsd)}</td>
              <td className={`${td} pr-5`}>
                <Badge s={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ModelTable({ u }: { u: Usage }): React.ReactNode {
  return (
    <Card
      title={t('Theo model · 30 ngày')}
      aside={<span className="text-xs text-slate-400">{t('chi phí theo giá provider công bố; endpoint tự triển khai không tính')}</span>}
    >
      {!u.month.byModel.length ? (
        <p className="text-sm text-slate-400">{t('Chưa có phiên nào được ghi.')}</p>
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b border-slate-200">
              <tr>
                <th className={`${th} pl-5`}>Model</th>
                <th className={th}>{t('Lượt')}</th>
                <th className={th}>Input</th>
                <th className={th}>Cached</th>
                <th className={th}>Output</th>
                <th className={`${th} pr-5`}>{t('Chi phí')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {u.month.byModel.map((m) => (
                <tr key={m.provider + m.model}>
                  <td className={`${td} pl-5`}>
                    <span className="font-medium">{m.model}</span> <span className="text-xs text-slate-500">{m.provider}</span>
                  </td>
                  <td className={td}>{m.runs}</td>
                  <td className={td}>{tokens(m.inputTokens)}</td>
                  <td className={td}>{tokens(m.cachedTokens)}</td>
                  <td className={td}>{tokens(m.outputTokens)}</td>
                  <td className={`${td} pr-5`}>{usd(m.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** Every cron job with how often it ran and on which accounts; its reports one click away, and a search over them. */
function CronTab({ jobs, onOpenJob }: { jobs: CronRow[]; onOpenJob: (id: string) => void }): React.ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Outputs['dashboard']['searchReports']>([])
  useEffect(() => {
    const timer = setTimeout(() => void (q.trim() ? api.dashboard.searchReports.query(q) : Promise.resolve([])).then(setHits), 250)
    return () => clearTimeout(timer)
  }, [q])
  return (
    <>
      <Card
        title={t('Job và số lần chạy')}
        aside={
          <label className="flex w-72 max-w-full items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 focus-within:border-indigo-500">
            <Search className="size-4 text-slate-400" aria-hidden />
            <input
              id="dashboard-report-search"
              aria-label={t('Tìm trong báo cáo cron')}
              className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
              placeholder={t('Tìm trong báo cáo cron…')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        }
      >
        {hits.length > 0 && (
          <div className="space-y-2">
            {hits.map((h, i) => (
              <div key={i} className="rounded-lg p-3 text-sm ring-1 ring-slate-200">
                <div className="text-xs text-slate-500">
                  {h.title} · {when(h.ts)}
                </div>
                <p className="line-clamp-3 whitespace-pre-wrap">{h.text}</p>
              </div>
            ))}
          </div>
        )}
        {!jobs.length ? (
          <p className="text-sm text-slate-400">{t('Chưa có cronjob nào.')}</p>
        ) : (
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className={`${th} pl-5`}>Job</th>
                  <th className={th}>{t('Lịch')}</th>
                  <th className={th}>{t('Số lần chạy')}</th>
                  <th className={th}>{t('Tài khoản')}</th>
                  <th className={`${th} pr-5`}>{t('Lần gần nhất')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <tr key={j.id} className="align-top">
                    <td className={`${td} pl-5`}>
                      <button
                        className="text-left font-medium text-indigo-700 hover:underline"
                        aria-expanded={open === j.id}
                        onClick={() => setOpen(open === j.id ? null : j.id)}
                      >
                        {j.name}
                      </button>
                      <div className="text-xs text-slate-500">{j.running ? t('Đang chạy…') : j.enabled ? t('Đang bật') : t('Đã tắt')}</div>
                    </td>
                    <td className={`${td} text-slate-600`}>{j.schedule ? scheduleText(j.schedule.display) : '—'}</td>
                    <td className={`${td} tabular-nums`}>{j.runCount}</td>
                    <td className={`${td} text-slate-600`}>{j.accounts.join(', ') || '—'}</td>
                    <td className={`${td} pr-5 whitespace-nowrap`}>
                      <Badge s={j.lastStatus} /> <span className="text-xs text-slate-500">{when(j.lastRunAt)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && (
        <Card
          title={jobs.find((j) => j.id === open)?.name}
          aside={
            <button className="text-sm font-medium text-indigo-700 hover:underline" onClick={() => onOpenJob(open)}>
              {t('Mở trong Cron')}
            </button>
          }
        >
          <Runs jobId={open} />
        </Card>
      )}
    </>
  )
}

/** The last HISTORY samples as a small line (recharts), scaled to their own peak so a quiet machine still shows a shape. */
const Spark = ({ values, color }: { values: number[]; color: string }): React.ReactNode => (
  <div className="h-8 w-28 shrink-0" aria-hidden>
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={values.map((v, i) => ({ i, v }))}>
        <YAxis hide domain={[0, (max: number) => Math.max(10, max)]} />
        <Line type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>
)

function Meter({
  label,
  aside,
  app,
  machine,
  appShare,
  machineShare,
  appHistory,
  machineHistory
}: {
  label: string
  aside: string
  app: string
  machine: string
  appShare: number
  machineShare: number
  appHistory: number[]
  machineHistory: number[]
}): React.ReactNode {
  const line = (name: string, value: string, share: number, hist: number[], color: string, bar: string): React.ReactNode => (
    <div className="space-y-1.5">
      <div className="flex items-center gap-3 text-sm">
        <span className="w-28 shrink-0 text-slate-500">{name}</span>
        <span className="flex-1 font-semibold whitespace-nowrap tabular-nums">{value}</span>
        <Spark values={hist} color={color} />
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, share)}%` }} />
      </div>
    </div>
  )
  return (
    <Card title={label} aside={<span className="rounded-full px-2 text-xs text-slate-500 ring-1 ring-slate-200">{aside}</span>}>
      {line('Ubox', app, appShare, appHistory, '#6366f1', 'bg-indigo-600')}
      {line(t('Toàn máy'), machine, machineShare, machineHistory, '#94a3b8', 'bg-slate-400')}
    </Card>
  )
}

/** What Ubox and the whole machine use, sampled every 2 s while this tab is open. */
function SystemTab(): React.ReactNode {
  const [s, setS] = useState<SystemSample | null>(null)
  const [hist, setHist] = useState({
    appCpu: [] as number[],
    cpu: [] as number[],
    appMem: [] as number[],
    mem: [] as number[]
  })
  useEffect(() => {
    const tick = (): void =>
      void api.dashboard.system.query().then((x) => {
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
  if (!s) return null
  const memPct = (b: number): number => (b / s.system.memoryTotal) * 100
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Meter
          label="CPU"
          aside={`${s.system.cores} cores`}
          app={pct(s.app.cpu)}
          machine={pct(s.system.cpu)}
          appShare={s.app.cpu}
          machineShare={s.system.cpu}
          appHistory={hist.appCpu}
          machineHistory={hist.cpu}
        />
        <Meter
          label="RAM"
          aside={gb(s.system.memoryTotal)}
          app={`${mb(s.app.memory)} · ${pct(memPct(s.app.memory))}`}
          machine={`${gb(s.system.memoryUsed)} · ${pct(memPct(s.system.memoryUsed))}`}
          appShare={memPct(s.app.memory)}
          machineShare={memPct(s.system.memoryUsed)}
          appHistory={hist.appMem}
          machineHistory={hist.mem}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
        <Stat label={t('Hệ điều hành')} value={<span className="text-base">{s.host.os}</span>} sub={`${s.host.arch} · ${s.host.hostname}`} />
        <Stat label="Ubox" value={<span className="text-base">v{s.host.appVersion}</span>} sub={`Electron ${s.host.electron}`} />
        <Stat
          label={t('Tiến trình của Ubox')}
          value={<span className="text-base">{s.app.processes}</span>}
          sub={`Load ${s.system.load.map((l) => l.toFixed(2)).join(' / ')}`}
        />
        <Stat
          label="Disk"
          value={<span className="text-base">{s.system.diskTotal ? `${gb(s.system.diskUsed!)} / ${gb(s.system.diskTotal)}` : '—'}</span>}
          sub={`Uptime ${uptime(s.system.uptime)}`}
        />
      </div>
    </>
  )
}

type Tab = 'overview' | 'usage' | 'cron' | 'system'

/** Model cost, agent runs, cron and machine resources in one place, one tab each; Overview first. */
export default function DashboardPage({
  onOpenConversation,
  onOpenJob
}: {
  onOpenConversation: (id: string) => void
  onOpenJob: (id: string) => void
}): React.ReactNode {
  const [tab, setTab] = useState<Tab>('overview')
  const [u, setU] = useState<Usage | null>(null)
  const [jobs, setJobs] = useState<CronRow[]>([])
  useEffect(() => {
    const load = (): void => {
      void api.dashboard.usage.query().then(setU)
    }
    const loadJobs = (): void => void api.dashboard.cron.query().then(setJobs)
    load()
    loadJobs()
    const timer = setInterval(load, 10_000)
    const off = onEvent('jobs:changed', loadJobs)
    return () => {
      clearInterval(timer)
      off()
    }
  }, [])

  const tabs: { value: Tab; label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'usage', label: 'Usage' },
    { value: 'cron', label: 'Cron' },
    { value: 'system', label: 'System' }
  ]
  return (
    <Tabs.Root value={tab} onValueChange={(v) => setTab(v as Tab)} className="h-full">
      <Page
        title="Dashboard"
        wide
        actions={
          <Tabs.List aria-label="Dashboard" className="inline-flex flex-wrap gap-0.5 rounded-lg bg-slate-100 p-0.5">
            {tabs.map((x) => (
              <Tabs.Trigger
                key={x.value}
                value={x.value}
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-sm"
              >
                {x.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        }
      >
        <Tabs.Content value="overview" className="space-y-4 outline-none">
          {u && (
            <>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">
                <Stat label={t('Chi phí hôm nay')} value={usd(u.today.total.costUsd)} sub={t('{n} lượt agent', { n: u.today.total.runs })} />
                <Stat
                  label={t('Chi phí 30 ngày')}
                  value={usd(u.month.total.costUsd)}
                  sub={`${tokens(u.month.total.inputTokens)} in · ${tokens(u.month.total.outputTokens)} out`}
                />
                <Stat label={t('Lượt agent 30 ngày')} value={u.month.total.runs} sub={t('{n} trong 7 ngày', { n: u.week.total.runs })} />
                <Stat label={t('Cron đang bật')} value={jobs.filter((j) => j.enabled).length} sub={t('{n} job', { n: jobs.length })} />
              </div>
              <DailyChart days={u.days} />
              <Card
                title={t('Phiên gần đây')}
                aside={
                  <button className="text-sm font-medium text-indigo-700 hover:underline" onClick={() => setTab('usage')}>
                    {t('Xem tất cả')}
                  </button>
                }
              >
                <SessionsTable rows={u.recent.slice(0, 5)} onOpenConversation={onOpenConversation} onOpenJob={onOpenJob} />
              </Card>
            </>
          )}
        </Tabs.Content>
        <Tabs.Content value="usage" className="space-y-4 outline-none">
          {u && (
            <>
              <DailyChart days={u.days} />
              <ModelTable u={u} />
              <Card title={t('Phiên gần đây')}>
                <SessionsTable rows={u.recent} onOpenConversation={onOpenConversation} onOpenJob={onOpenJob} />
              </Card>
            </>
          )}
        </Tabs.Content>
        <Tabs.Content value="cron" className="space-y-4 outline-none">
          <CronTab jobs={jobs} onOpenJob={onOpenJob} />
        </Tabs.Content>
        <Tabs.Content value="system" className="space-y-4 outline-none">
          <SystemTab />
        </Tabs.Content>
      </Page>
    </Tabs.Root>
  )
}
