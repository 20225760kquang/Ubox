import cronstrue from 'cronstrue/i18n'
import { locale } from '../../../shared/i18n'
import { parseSchedule, type Schedule } from '../../../shared/schedule'

/**
 * A job's schedule as words. Jobs made in the form keep the user's own words ("every day at 8am"); jobs the agent
 * makes often carry a raw cron expression ("30 8 * * *"), which cronstrue reads out in the app's language.
 */
export function scheduleText(display: string): string {
  const expr = display.trim()
  if (!/^[\d*/,\-\s]+$/.test(expr) || expr.split(/\s+/).length !== 5) return display
  try {
    return cronstrue.toString(expr, {
      locale: locale().slice(0, 2),
      use24HourTimeFormat: true
    })
  } catch {
    return display
  }
}

/** A moment as "9h00 14/12/2026" (Vietnamese) or "9:00 14/12/2026": the clock first, then the day. */
export function clockDate(ms: number): string {
  const d = new Date(ms)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getHours()}${locale().startsWith('vi') ? 'h' : ':'}${two(d.getMinutes())} ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`
}

/** The form's Frequency: a preset with its clock (and day for weekly), or the user's own schedule text. */
export interface Frequency {
  kind: 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'custom'
  /** "08:00", as <input type="time"> gives it */
  time: string
  /** Cron weekday, 0 = Sunday */
  day: number
  text: string
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** The schedule string the scheduler reads, in the grammar of shared/schedule.ts. */
export function fromFrequency(f: Frequency): string {
  if (f.kind === 'hourly') return 'every 1h'
  if (f.kind === 'daily') return `every day at ${f.time}`
  if (f.kind === 'weekdays') return `weekdays at ${f.time}`
  if (f.kind === 'weekly') return `every ${DAY_NAMES[f.day]} at ${f.time}`
  return f.text
}

/** A schedule string as the form's Frequency: a preset when it is one ("every day at 8am" → daily 08:00), else custom. */
export function toFrequency(schedule: string): Frequency {
  const f: Frequency = { kind: 'custom', time: '08:00', day: 1, text: schedule }
  let s: Schedule
  try {
    s = parseSchedule(schedule)
  } catch {
    return f
  }
  if (s.kind === 'interval' && s.minutes === 60) return { ...f, kind: 'hourly' }
  const m = s.kind === 'cron' ? /^(\d+) (\d+) \* \* (\*|1-5|[0-6])$/.exec(s.expr) : null
  if (!m) return f
  const time = `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}`
  return m[3] === '*' ? { ...f, kind: 'daily', time } : m[3] === '1-5' ? { ...f, kind: 'weekdays', time } : { ...f, kind: 'weekly', time, day: Number(m[3]) }
}
