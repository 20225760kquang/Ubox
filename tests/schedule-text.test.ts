import { describe, expect, it } from 'vitest'
import { BUILTIN_TEMPLATES } from '../src/shared/cron-templates'
import { parseSchedule } from '../src/shared/schedule'
import { fromFrequency, toFrequency, type Frequency } from '../src/renderer/src/views/schedule-text'

const base: Frequency = { kind: 'custom', time: '07:30', day: 3, text: '' }

describe('schedule frequency', () => {
  it('turns every preset into a schedule the scheduler accepts, and reads it back', () => {
    for (const kind of ['hourly', 'daily', 'weekdays', 'weekly'] as const) {
      const s = fromFrequency({ ...base, kind })
      expect(() => parseSchedule(s), s).not.toThrow()
      expect(toFrequency(s)).toMatchObject(kind === 'hourly' ? { kind } : { kind, time: '07:30', ...(kind === 'weekly' && { day: 3 }) })
    }
  })

  it('opens the built-in templates on their preset, and anything else as custom text', () => {
    expect(toFrequency('every day at 8am')).toMatchObject({ kind: 'daily', time: '08:00' })
    expect(toFrequency('weekdays at 9am')).toMatchObject({ kind: 'weekdays', time: '09:00' })
    expect(toFrequency('0 9 * * 1')).toMatchObject({ kind: 'weekly', time: '09:00', day: 1 })
    expect(toFrequency('*/30 * * * *')).toMatchObject({ kind: 'custom', text: '*/30 * * * *' })
    expect(toFrequency('every 3h')).toMatchObject({ kind: 'custom', text: 'every 3h' })
    expect(toFrequency('nonsense')).toMatchObject({ kind: 'custom', text: 'nonsense' })
    for (const tpl of BUILTIN_TEMPLATES) {
      const f = toFrequency(tpl.schedule)
      expect(parseSchedule(fromFrequency(f)).kind, tpl.id).toBe(parseSchedule(tpl.schedule).kind)
    }
  })
})
