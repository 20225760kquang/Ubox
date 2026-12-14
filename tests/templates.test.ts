import { describe, expect, it } from 'vitest'
import { BUILTIN_TEMPLATES, checkTemplate, GROUPS, instructionOf, jobPrompt } from '../src/shared/cron-templates'
import { EN } from '../src/shared/i18n-en'
import { parseSchedule } from '../src/shared/schedule'

describe('cron templates', () => {
  it('built-in templates are plain words in a group, with English, notes and a schedule the scheduler accepts', () => {
    for (const tpl of BUILTIN_TEMPLATES) {
      expect(tpl.prompt, tpl.id).not.toMatch(/[{}]/)
      expect(GROUPS.map(([g]) => g), tpl.id).toContain(tpl.group)
      for (const text of [tpl.name, tpl.description, tpl.prompt]) expect(EN, tpl.id).toHaveProperty([text])
      expect(tpl.notes, tpl.id).toBeTruthy()
      expect(() => parseSchedule(tpl.schedule), tpl.id).not.toThrow()
    }
    expect(new Set(BUILTIN_TEMPLATES.map((x) => x.group))).toEqual(new Set(GROUPS.map(([g]) => g)))
  })

  it("a job's task is the instruction plus the agent's notes; the job page gets the instruction back", () => {
    const task = jobPrompt('  Theo dõi bài [dán link bài đăng]  ', 'Chỉ đọc.')
    expect(task).toMatch(/^Theo dõi bài \[dán link bài đăng\]\n\n.*\nChỉ đọc\.\n.*ngoặc vuông/s)
    expect(instructionOf(task)).toBe('Theo dõi bài [dán link bài đăng]')
    expect(jobPrompt(' Tự viết ')).toBe('Tự viết')
    expect(instructionOf('Tự viết')).toBe('Tự viết')
  })

  it('a saved template is trimmed, gets its own id, keeps its notes, and needs a name, a task and a schedule', () => {
    const tpl = checkTemplate({ id: 'watch-post', name: '  Group CLB ', prompt: ' Mở group ', notes: ' Chỉ đọc. ', schedule: 'every 2h', duration: ' ' })
    expect(tpl).toMatchObject({ name: 'Group CLB', prompt: 'Mở group', notes: 'Chỉ đọc.', schedule: 'every 2h' })
    expect(tpl.id).toMatch(/^user-/)
    expect(tpl).not.toHaveProperty('duration')
    expect(checkTemplate({ name: 'x', prompt: 'x', schedule: 'every 1h' })).not.toHaveProperty('notes')
    expect(() => checkTemplate({ name: '', prompt: 'x', schedule: 'every 1h' })).toThrow(/tên/)
    expect(() => checkTemplate({ name: 'x', prompt: '', schedule: 'every 1h' })).toThrow(/nhiệm vụ/)
    expect(() => checkTemplate({ name: 'x', prompt: 'x', schedule: '' })).toThrow(/lịch/)
  })
})
