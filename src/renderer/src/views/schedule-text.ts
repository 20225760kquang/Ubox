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

/** "in 13 hours" / "13 giờ nữa", for the next run */
export function fromNow(ms: number): string {
  const diff = ms - Date.now()
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' })
  const abs = Math.abs(diff)
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute')
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour')
  return rtf.format(Math.round(diff / 86_400_000), 'day')
}
