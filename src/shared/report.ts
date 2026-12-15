/** The reply a run gives when there is nothing worth reporting; written in the cron prompt */
export const SILENT = '[SILENT]'
/** Starts the part of a run's reply meant for the user; what the agent wrote before it is its own working */
export const REPORT = '[REPORT]'

const SILENT_LINE = /^[*\s]*\[SILENT\][*.\s]*$/i

/**
 * A cron run's reply as the user should see it. Models often think out loud first, so the part before [REPORT] is
 * dropped, and [SILENT] counts as the first or last line too (as in Hermes), not only as the whole reply. A reply
 * without [REPORT] is kept whole: a report must never be lost to a missing marker.
 */
export function readReport(reply: string): { silent: boolean; text: string; headline: string; body: string } {
  const lines = reply.trim().split('\n')
  const silent = !reply.trim() || SILENT_LINE.test(lines[0]) || SILENT_LINE.test(lines[lines.length - 1])
  const parts = lines
    .filter((l) => !SILENT_LINE.test(l))
    .join('\n')
    .split(/^[*#\s]*\[REPORT\][*:]*/im)
    .map((p) => p.trim())
    .filter(Boolean)
  const text = parts.at(-1) ?? ''
  const [headline, ...rest] = text.split('\n')
  return { silent, text, headline, body: rest.join('\n').trim() }
}
