import { t } from '../../../shared/i18n'

/**
 * Schedules for agent jobs. Ported from Hermes Agent (MIT, Nous Research) `cron/jobs.py`:
 * the same formats, the same "a bare duration repeats, `in 30m` fires once" rule, and the same
 * catch-up window (half the period, clamped to 2 minutes–2 hours). Times are the machine's local clock.
 */

export type Schedule =
  | { kind: 'once'; runAt: number; display: string }
  | { kind: 'interval'; minutes: number; display: string }
  | { kind: 'cron'; expr: string; display: string }

const MINUTE = 60_000
const MIN_GRACE_MS = 2 * MINUTE
const MAX_GRACE_MS = 120 * MINUTE
const UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 1440 }

export function parseDuration(s: string): number {
  const m = /^(\d*)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/.exec(s.trim().toLowerCase())
  if (!m) throw new Error(t('Thời lượng không hợp lệ: "{value}". Dùng dạng 30m, 2h, 1d.', { value: s }))
  const minutes = (m[1] ? Number(m[1]) : 1) * UNIT_MINUTES[m[2][0]]
  if (minutes < 1) throw new Error(t('Thời lượng phải từ 1 phút trở lên'))
  return minutes
}

// Cron weekday numbering: 0 = Sunday … 6 = Saturday
const WEEKDAYS: Record<string, string> = {
  sunday: '0', sun: '0', monday: '1', mon: '1', tuesday: '2', tue: '2', tues: '2', wednesday: '3', wed: '3',
  thursday: '4', thu: '4', thur: '4', thurs: '4', friday: '5', fri: '5', saturday: '6', sat: '6'
}
const DAYSPECS: Record<string, string> = {
  day: '*', daily: '*', everyday: '*', weekday: '1-5', weekdays: '1-5', weekend: '0,6', weekends: '0,6'
}

function parseClockTime(text: string): [number, number] | null {
  const t = text.trim().toLowerCase().replace(/\s/g, '')
  if (t === 'noon' || t === 'midday') return [12, 0]
  if (t === 'midnight') return [0, 0]
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(t)
  if (!m) return null
  let hour = Number(m[1])
  const minute = Number(m[2] ?? 0)
  if (m[3]) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (m[3] === 'pm' ? 12 : 0)
  }
  return hour > 23 || minute > 59 ? null : [hour, minute]
}

/** "monday 9am", "weekdays at 9am", "monday, wednesday at 9:30" → cron, or null. */
function naturalToCron(rest: string): string | null {
  const tokens = rest.toLowerCase().replace(/,/g, ' ').split(/\s+/).filter(Boolean)
  if (!tokens.length) return null
  let dow = DAYSPECS[tokens[0]]
  let idx = 1
  if (dow === undefined) {
    const days: string[] = []
    idx = tokens.length
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === 'and') continue
      const d = WEEKDAYS[tokens[i]]
      if (d === undefined) {
        idx = i
        break
      }
      if (!days.includes(d)) days.push(d)
    }
    if (!days.length) return null
    dow = days.join(',')
  }
  let timeTokens = tokens.slice(idx)
  if (timeTokens[0] === 'at') timeTokens = timeTokens.slice(1)
  const clock = timeTokens.length ? parseClockTime(timeTokens.join(' ')) : null
  return clock && `${clock[1]} ${clock[0]} * * ${dow}`
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DOW_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

interface CronField {
  values: Set<number>
  star: boolean
}

function parseField(spec: string, min: number, max: number, names?: string[], nameBase = 0): CronField {
  const values = new Set<number>()
  const num = (s: string): number => {
    const named = names?.indexOf(s.toLowerCase()) ?? -1
    const n = named >= 0 ? named + nameBase : Number(s)
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(t('Giá trị cron "{value}" ngoài khoảng {min}-{max}', { value: s, min, max }))
    return n
  }
  for (const part of spec.split(',')) {
    const [range, stepText] = part.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) throw new Error(t('Bước cron "{value}" không hợp lệ', { value: part }))
    let lo: number
    let hi: number
    if (range === '*') [lo, hi] = [min, max]
    else if (range.includes('-')) [lo, hi] = range.split('-').map(num) as [number, number]
    else [lo, hi] = [num(range), stepText === undefined ? num(range) : max]
    if (lo > hi) throw new Error(t('Khoảng cron "{value}" bị ngược', { value: part }))
    for (let v = lo; v <= hi; v += step) values.add(v)
  }
  return { values, star: spec.startsWith('*') }
}

interface Cron {
  minute: CronField
  hour: CronField
  dom: CronField
  month: CronField
  dow: CronField
}

function parseCron(expr: string): Cron {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) throw new Error(t('Biểu thức cron cần đúng 5 trường: phút giờ ngày tháng thứ'))
  const dow = parseField(f[4], 0, 7, DOW_NAMES)
  if (dow.values.delete(7)) dow.values.add(0) // 7 is Sunday too
  return {
    minute: parseField(f[0], 0, 59),
    hour: parseField(f[1], 0, 23),
    dom: parseField(f[2], 1, 31),
    month: parseField(f[3], 1, 12, MONTH_NAMES, 1),
    dow
  }
}

/** First matching minute strictly after `after`, or null if none within ~5 years. */
function cronNext(c: Cron, after: number): number | null {
  const t = new Date(after)
  t.setSeconds(0, 0)
  t.setMinutes(t.getMinutes() + 1)
  // Vixie cron: when both day fields are restricted, either one matching is enough
  const dayOk = (): boolean => {
    const dom = c.dom.values.has(t.getDate())
    const dow = c.dow.values.has(t.getDay())
    return c.dom.star || c.dow.star ? dom && dow : dom || dow
  }
  for (let i = 0; i < 100_000; i++) {
    if (!c.month.values.has(t.getMonth() + 1)) {
      t.setMonth(t.getMonth() + 1, 1)
      t.setHours(0, 0, 0, 0)
    } else if (!dayOk()) {
      t.setDate(t.getDate() + 1)
      t.setHours(0, 0, 0, 0)
    } else if (!c.hour.values.has(t.getHours())) t.setHours(t.getHours() + 1, 0, 0, 0)
    else if (!c.minute.values.has(t.getMinutes())) t.setMinutes(t.getMinutes() + 1, 0, 0)
    else return t.getTime()
  }
  return null
}

/** `every 2h`, `30m` and natural day/time phrases repeat; `in 30m` and ISO timestamps fire once; 5 fields = cron. */
export function parseSchedule(input: string, now = Date.now()): Schedule {
  const original = input.trim()
  const lower = original.toLowerCase()
  const isEvery = lower.startsWith('every ')
  const rest = isEvery ? lower.slice(6).trim() : lower
  const natural = naturalToCron(rest)
  if (natural) return { kind: 'cron', expr: natural, display: original }
  if (isEvery) return { kind: 'interval', minutes: parseDuration(rest), display: original }

  const parts = original.split(/\s+/)
  if (parts.length === 5 && parts.every((p) => /^[A-Za-z\d*\-,/]+$/.test(p))) {
    const c = parseCron(original)
    if (cronNext(c, now) === null) throw new Error(t('Biểu thức cron không bao giờ khớp'))
    return { kind: 'cron', expr: original, display: original }
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(original)) {
    const runAt = new Date(original).getTime() // no zone = local time, the clock the user reads
    if (Number.isNaN(runAt)) throw new Error(t('Thời điểm "{value}" không hợp lệ', { value: original }))
    if (runAt < now - MIN_GRACE_MS) throw new Error(t('Thời điểm đã qua'))
    return { kind: 'once', runAt, display: original }
  }
  if (lower.startsWith('in ')) return { kind: 'once', runAt: now + parseDuration(lower.slice(3)) * MINUTE, display: original }
  try {
    return { kind: 'interval', minutes: parseDuration(lower), display: original }
  } catch {
    throw new Error(
      t('Lịch "{value}" không hợp lệ. Dùng: "every 2h" hoặc "30m" (lặp lại), "in 30m" (một lần), "every monday 9am" / "weekdays at 9am", cron "0 9 * * *", hoặc thời điểm "2026-12-01T09:00".', { value: original })
    )
  }
}

/** Next run strictly after `after`; null when a one-shot has nothing left to run. */
export function nextRun(s: Schedule, after: number): number | null {
  if (s.kind === 'once') return s.runAt > after ? s.runAt : null
  if (s.kind === 'interval') return after + s.minutes * MINUTE
  return cronNext(parseCron(s.expr), after)
}

function cadenceMs(s: Schedule, from: number): number | null {
  if (s.kind === 'interval') return s.minutes * MINUTE
  if (s.kind === 'once') return null
  const a = nextRun(s, from)
  const b = a === null ? null : nextRun(s, a)
  return a === null || b === null ? null : b - a
}

/** How late a run may start and still count as on schedule rather than a catch-up. */
export function graceMs(s: Schedule, from = Date.now()): number {
  const period = cadenceMs(s, from)
  return period ? Math.max(MIN_GRACE_MS, Math.min(Math.floor(period / 2), MAX_GRACE_MS)) : MIN_GRACE_MS
}

/** Occurrences in (from, to], capped: how many runs a downtime swallowed. */
export function countRuns(s: Schedule, from: number, to: number, cap = 1000): number {
  let n = 0
  for (let t = nextRun(s, from); t !== null && t <= to && n < cap; t = nextRun(s, t)) n++
  return n
}

export interface DuePlan {
  /** When to run next after this one; null = the job is finished */
  next: number | null
  /** Set when the run is a catch-up after the app was not running */
  note: string | null
}

const clock = (ms: number): string =>
  new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })

/**
 * Called when a job is due. The next slot is computed before the run starts (Hermes' pre-dispatch advance), so a
 * crash mid-run never re-fires the same occurrence; every missed occurrence collapses into this single run.
 */
export function planDue(s: Schedule, dueAt: number, now: number): DuePlan {
  if (s.kind === 'once') return { next: null, note: now - dueAt > MIN_GRACE_MS ? t('Chạy muộn, lẽ ra lúc {time}', { time: clock(dueAt) }) : null }
  const late = now - dueAt
  const missed = late > graceMs(s, dueAt) ? countRuns(s, dueAt, now) : 0
  return {
    next: nextRun(s, now),
    note: missed ? t('Chạy bù: Ubox không chạy từ {time}, gộp {n} lần đến hạn thành 1 lần', { time: clock(dueAt), n: missed + 1 }) : null
  }
}
