import { describe, expect, it } from 'vitest'
import { countRuns, graceMs, nextRun, parseSchedule, planDue } from '../src/main/agent/cron/schedule'

const at = (s: string): number => new Date(s).getTime()
const NOW = at('2026-11-17T08:00:00') // a Tuesday, local time
const MIN = 60_000

describe('parseSchedule (Hermes formats)', () => {
  it('reads intervals, one-shots and natural phrases', () => {
    expect(parseSchedule('every 2h', NOW)).toMatchObject({ kind: 'interval', minutes: 120 })
    expect(parseSchedule('30m', NOW)).toMatchObject({ kind: 'interval', minutes: 30 })
    expect(parseSchedule('in 30m', NOW)).toMatchObject({ kind: 'once', runAt: NOW + 30 * MIN })
    expect(parseSchedule('every monday 9am', NOW)).toMatchObject({ kind: 'cron', expr: '0 9 * * 1' })
    expect(parseSchedule('weekdays at 9:30pm', NOW)).toMatchObject({ kind: 'cron', expr: '30 21 * * 1-5' })
    expect(parseSchedule('every day at noon', NOW)).toMatchObject({ kind: 'cron', expr: '0 12 * * *' })
    expect(parseSchedule('2026-11-20T09:00', NOW)).toMatchObject({ kind: 'once', runAt: at('2026-11-20T09:00') })
  })
  it('rejects nonsense and the past', () => {
    expect(() => parseSchedule('sometimes', NOW)).toThrow()
    expect(() => parseSchedule('2020-01-01T09:00', NOW)).toThrow()
    expect(() => parseSchedule('61 * * * *', NOW)).toThrow()
    expect(() => parseSchedule('0 0 31 2 *', NOW)).toThrow()
  })
})

describe('nextRun for cron', () => {
  it('finds the next matching minute', () => {
    expect(nextRun(parseSchedule('0 9 * * *', NOW), NOW)).toBe(at('2026-11-17T09:00:00'))
    expect(nextRun(parseSchedule('0 7 * * *', NOW), NOW)).toBe(at('2026-11-18T07:00:00'))
    expect(nextRun(parseSchedule('*/15 * * * *', NOW), NOW)).toBe(at('2026-11-17T08:15:00'))
    expect(nextRun(parseSchedule('0 9 * * mon', NOW), NOW)).toBe(at('2026-11-23T09:00:00'))
    expect(nextRun(parseSchedule('0 9 1 * *', NOW), NOW)).toBe(at('2026-12-01T09:00:00'))
  })
  it('treats restricted day-of-month and day-of-week as either-or', () => {
    // Friday the 20th matches the day of month before Monday the 23rd matches the weekday
    expect(nextRun(parseSchedule('0 9 20 * mon', NOW), NOW)).toBe(at('2026-11-20T09:00:00'))
  })
})

describe('catch-up (Hermes grace window)', () => {
  it('uses half the period clamped to 2 minutes – 2 hours', () => {
    expect(graceMs(parseSchedule('every 10m', NOW))).toBe(5 * MIN)
    expect(graceMs(parseSchedule('every 1m', NOW))).toBe(2 * MIN)
    expect(graceMs(parseSchedule('0 9 * * *', NOW), NOW)).toBe(120 * MIN)
  })
  it('runs on time without a note and schedules the next slot', () => {
    const s = parseSchedule('every 2h', NOW)
    expect(planDue(s, NOW, NOW + MIN)).toEqual({ next: NOW + MIN + 120 * MIN, note: null })
  })
  it('collapses a long downtime into one run and says so', () => {
    const s = parseSchedule('0 */3 * * *', NOW)
    const plan = planDue(s, at('2026-11-17T09:00:00'), at('2026-11-17T21:30:00'))
    expect(plan.next).toBe(at('2026-11-18T00:00:00'))
    expect(plan.note).toMatch(/gộp 5 lần/)
    expect(countRuns(s, at('2026-11-17T09:00:00'), at('2026-11-17T21:30:00'))).toBe(4)
  })
  it('finishes one-shots', () => {
    expect(planDue(parseSchedule('in 5m', NOW), NOW + 5 * MIN, NOW + 5 * MIN).next).toBeNull()
  })
})
