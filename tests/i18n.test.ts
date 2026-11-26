import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EN } from '../src/main/desktop/i18n-en'
import { locale, outputLanguage, setLang, t } from '../src/main/desktop/i18n'

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i
const unescape = (s: string): string => s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c))

afterEach(() => setLang('vi'))

describe('i18n', () => {
  it('has English for every t() string in the code', () => {
    const missing: string[] = []
    for (const f of files('src')) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\bt\('((?:[^'\\\n]|\\.)*)'/g)) if (VI.test(m[1]) && !(unescape(m[1]) in EN)) missing.push(`${f}: ${m[1]}`)
      for (const m of src.matchAll(/\bt\(`([^`$]*)`/g)) if (VI.test(m[1]) && !(m[1] in EN)) missing.push(`${f}: ${m[1]}`)
    }
    expect(missing).toEqual([])
  })

  it('has English for the Vietnamese literals of the renderer (labels translated where they are shown)', () => {
    const missing: string[] = []
    for (const f of [...files('src/renderer'), 'src/main/agent/core/steps.ts']) {
      for (const line of readFileSync(f, 'utf8').split('\n')) {
        if (/replace\(\/|^\s*(\/\/|\*)/.test(line)) continue
        for (const m of line.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (VI.test(m[1]) && !(unescape(m[1]) in EN)) missing.push(`${f}: ${m[1]}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('keeps the same placeholders in both languages', () => {
    const vars = (s: string): string => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
    expect(Object.entries(EN).filter(([vi, en]) => vars(vi) !== vars(en))).toEqual([])
  })

  it('translates, fills placeholders and falls back to Vietnamese', () => {
    setLang('en')
    expect(t('Đã gửi tới {name}', { name: 'Lan' })).toBe('Sent to Lan')
    expect(t('Câu chưa có bản dịch')).toBe('Câu chưa có bản dịch')
    expect([locale(), outputLanguage()]).toEqual(['en-US', 'English'])
    setLang('vi')
    expect(t('Đã gửi tới {name}', { name: 'Lan' })).toBe('Đã gửi tới Lan')
    expect([locale(), outputLanguage()]).toEqual(['vi-VN', 'tiếng Việt'])
    setLang('fr')
    expect(t('Huỷ')).toBe('Cancel')
  })
})
