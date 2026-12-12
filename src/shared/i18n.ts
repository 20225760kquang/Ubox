import { EN } from './i18n-en'

/**
 * UI text is written in Vietnamese in the code (the app's original language) and looked up in the English
 * catalogue at run time, so the source stays readable and a missing entry shows Vietnamese instead of a key.
 * No Node imports: the renderer uses this module too. Prompts sent to the model are not translated; they ask
 * for output in `outputLanguage()` instead.
 */
export type Lang = 'en' | 'vi'

export const LANGUAGES: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'vi', name: 'Tiếng Việt' }
]

let lang: Lang = 'en'

export const setLang = (l: string | undefined): void => {
  lang = l === 'vi' ? 'vi' : 'en'
}

export const getLang = (): Lang => lang

/** `t('Đã ghi {n} lượt', { n: 3 })` → "Recorded 3 visits" in English, the Vietnamese with 3 filled in otherwise */
export function t(vi: string, vars?: Record<string, string | number>): string {
  const s = lang === 'vi' ? vi : (EN[vi] ?? vi)
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

/** For dates and numbers shown to the user */
export const locale = (): string => (lang === 'vi' ? 'vi-VN' : 'en-US')

/** The language the agent writes reports, titles and learned interests in */
export const outputLanguage = (): string => (lang === 'vi' ? 'tiếng Việt' : 'English')
