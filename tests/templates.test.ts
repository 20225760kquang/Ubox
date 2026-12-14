import { describe, expect, it } from 'vitest'
import { BLANKS, blanksOf, BUILTIN_TEMPLATES, checkTemplate, fillTemplate, GROUPS } from '../src/shared/cron-templates'
import { parseSchedule } from '../src/shared/schedule'

describe('cron templates', () => {
  it('built-in templates only use known blanks and schedules the scheduler accepts', () => {
    for (const tpl of BUILTIN_TEMPLATES) {
      for (const b of blanksOf(tpl.prompt)) expect(BLANKS, `${tpl.id}: {${b}}`).toHaveProperty(b)
      expect(() => parseSchedule(tpl.schedule), tpl.id).not.toThrow()
      expect(GROUPS.map(([g]) => g), tpl.id).toContain(tpl.group)
    }
  })

  it('lists blanks once, in order, and fills them; an empty one is reported missing', () => {
    expect(blanksOf('Mở {url} trên "{service}", tối đa {count} bài từ {url}')).toEqual(['url', 'service', 'count'])
    const done = fillTemplate('Mở {url} trên "{service}"', { url: ' https://x.com/g ', service: 'Facebook 2' })
    expect(done).toEqual({ prompt: 'Mở https://x.com/g trên "Facebook 2"', missing: [] })
    expect(fillTemplate('Mở {url} trên "{service}"', { url: 'https://x' }).missing).toEqual(['service'])
    expect(fillTemplate('Không có chỗ trống', {})).toEqual({ prompt: 'Không có chỗ trống', missing: [] })
  })

  it('a saved template is trimmed, gets its own id, and needs a name, a task and a schedule', () => {
    const tpl = checkTemplate({ id: 'watch-page', name: '  Group CLB ', prompt: ' Mở {url} ', schedule: 'every 2h', duration: ' ' })
    expect(tpl).toMatchObject({ name: 'Group CLB', prompt: 'Mở {url}', schedule: 'every 2h' })
    expect(tpl.id).toMatch(/^user-/)
    expect(tpl).not.toHaveProperty('duration')
    expect(() => checkTemplate({ name: '', prompt: 'x', schedule: 'every 1h' })).toThrow(/tên/)
    expect(() => checkTemplate({ name: 'x', prompt: '', schedule: 'every 1h' })).toThrow(/nhiệm vụ/)
    expect(() => checkTemplate({ name: 'x', prompt: 'x', schedule: '' })).toThrow(/lịch/)
  })
})
