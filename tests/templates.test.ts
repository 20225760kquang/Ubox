import { describe, expect, it } from 'vitest'
import { BUILTIN_TEMPLATES, checkTemplate, fieldOk, GROUPS, jobFields, jobPrompt, readJobPrompt } from '../src/shared/cron-templates'
import { EN } from '../src/shared/i18n-en'
import { parseSchedule } from '../src/shared/schedule'

describe('cron templates', () => {
  it('built-in templates are plain words in a group, with English, notes and a schedule the scheduler accepts', () => {
    for (const tpl of BUILTIN_TEMPLATES) {
      expect(tpl.prompt, tpl.id).not.toMatch(/[{}[\]]|Facebook|Messenger|Gmail/)
      for (const f of tpl.fields ?? []) for (const text of [f.label, f.placeholder ?? ''].filter((x) => /[à-ỹđ]/i.test(x))) expect(EN, `${tpl.id}.${f.key}`).toHaveProperty([text])
      // Every template but the reminder works on a service the user picks
      if (tpl.id !== 'reminder') expect(tpl.fields?.[0], tpl.id).toMatchObject({ kind: 'service' })
      expect(GROUPS.map(([g]) => g), tpl.id).toContain(tpl.group)
      for (const text of [tpl.name, tpl.description, tpl.prompt]) expect(EN, tpl.id).toHaveProperty([text])
      expect(tpl.notes, tpl.id).toBeTruthy()
      expect(() => parseSchedule(tpl.schedule), tpl.id).not.toThrow()
    }
    expect(new Set(BUILTIN_TEMPLATES.map((x) => x.group))).toEqual(new Set(GROUPS.map(([g]) => g)))
  })

  it("a job's task is what the user chose, the instruction, then the agent's notes; and it reads back into the same parts", () => {
    const task = jobPrompt('  Theo dõi tương tác của bài đăng.  ', 'Chỉ đọc.', [
      ['Nền tảng', 'dịch vụ "Facebook 2" (Facebook)'],
      ['Chỉ tìm trong group hoặc trang', ' '],
      ['Link bài post', ' https://facebook.com/p/1 ']
    ])
    expect(task).toBe(
      'Thông tin người dùng đã chọn cho việc này (dùng đúng dịch vụ và link dưới đây):\n- Nền tảng: dịch vụ "Facebook 2" (Facebook)\n- Link bài post: https://facebook.com/p/1' +
        '\n\nTheo dõi tương tác của bài đăng.\n\n--- Hướng dẫn cho agent ---\nChỉ đọc.'
    )
    expect(readJobPrompt(task)).toEqual({
      context: [
        ['Nền tảng', 'dịch vụ "Facebook 2" (Facebook)'],
        ['Link bài post', 'https://facebook.com/p/1']
      ],
      instruction: 'Theo dõi tương tác của bài đăng.',
      notes: 'Chỉ đọc.'
    })
    expect(jobPrompt(' Tự viết ')).toBe('Tự viết')
    expect(readJobPrompt('Tự viết\n\nhai đoạn')).toEqual({ context: [], instruction: 'Tự viết\n\nhai đoạn', notes: '' })
  })

  it("a saved job's form comes back: its template's fields from labels in either language, with what it lacked left open", () => {
    const back = (context: [string, string][]) => jobFields(context).map(({ field, value }) => [field.key, field.kind, value])
    // Made in English before the count field existed, without the optional link
    expect(back([['Platform', 'dịch vụ "FPT Chat"'], ['Topic', 'Kí túc xá']])).toEqual([
      ['service', 'service', 'dịch vụ "FPT Chat"'],
      ['topic', 'text', 'Kí túc xá'],
      ['scope', 'url', undefined],
      ['count', 'count', undefined]
    ])
    expect(back([['Nền tảng', 'dịch vụ "Gmail 2" (Gmail)']])).toEqual([['service', 'service', 'dịch vụ "Gmail 2" (Gmail)']])
    expect(back([['Nguồn', 'dịch vụ "X"'], ['Trang', 'https://a.vn']])).toEqual([
      ['field0', 'service', 'dịch vụ "X"'],
      ['field1', 'url', 'https://a.vn']
    ])
    expect(jobFields([])).toEqual([])
  })

  it('a field is usable when filled, or empty and optional; a link must be https, a count a whole number in range', () => {
    const url = { key: 'url', kind: 'url', label: 'Link' } as const
    expect(fieldOk(url, 'https://facebook.com/p/1')).toBe(true)
    expect([fieldOk(url, 'facebook.com/p/1'), fieldOk(url, 'http://x.com'), fieldOk(url, ' ')]).toEqual([false, false, false])
    expect(fieldOk({ ...url, optional: true }, '')).toBe(true)
    expect(fieldOk({ key: 'service', kind: 'service', label: 'Nền tảng' }, '')).toBe(false)
    const count = { key: 'count', kind: 'count', label: 'Số bài' } as const
    expect(['1', '10', '50'].every((v) => fieldOk(count, v))).toBe(true)
    expect(['', '0', '51', '-5', '2.5', '1e1'].some((v) => fieldOk(count, v))).toBe(false)
  })

  it('a saved template is trimmed, gets its own id, keeps its notes, and needs a name, a task and a schedule', () => {
    const tpl = checkTemplate({ id: 'watch-post', name: '  Group CLB ', prompt: ' Mở group ', notes: ' Chỉ đọc. ', schedule: 'every 2h', duration: ' ' })
    expect(tpl).toMatchObject({ name: 'Group CLB', prompt: 'Mở group', notes: 'Chỉ đọc.', schedule: 'every 2h' })
    expect(tpl.id).toMatch(/^user-/)
    expect(tpl).not.toHaveProperty('duration')
    expect(checkTemplate({ name: 'x', prompt: 'x', schedule: 'every 1h' })).not.toHaveProperty('notes')
    const fields = checkTemplate({ name: 'x', prompt: 'x', schedule: 'every 1h', fields: [{ key: 'service', kind: 'evil', label: 'Nền tảng', category: 'nope', optional: 'yes' } as never] }).fields
    expect(fields).toEqual([{ key: 'service', kind: 'text', label: 'Nền tảng' }])
    expect(() => checkTemplate({ name: '', prompt: 'x', schedule: 'every 1h' })).toThrow(/tên/)
    expect(() => checkTemplate({ name: 'x', prompt: '', schedule: 'every 1h' })).toThrow(/nhiệm vụ/)
    expect(() => checkTemplate({ name: 'x', prompt: 'x', schedule: '' })).toThrow(/lịch/)
  })
})
