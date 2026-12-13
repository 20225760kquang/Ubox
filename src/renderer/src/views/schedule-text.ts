import cronstrue from 'cronstrue/i18n'
import { locale } from '../../../shared/i18n'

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
