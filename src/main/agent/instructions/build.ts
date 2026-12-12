import { locale, outputLanguage } from '../../../shared/i18n'
import { RECIPES } from '../../../shared/recipes'
import SYSTEM from './templates/system.md?raw'
import CRON from './templates/cron.md?raw'
import REVIEW from './templates/review.md?raw'
import TITLE from './templates/title.md?raw'
import LIMIT from './templates/limit.md?raw'
import GUARD from './templates/guard.md?raw'

/**
 * The agent's prompts, kept as Markdown templates in `templates/` so they can be read and edited as text:
 * system (every chat, and the base of cron and review runs), cron (appended for scheduled runs), review (the
 * background learning pass), title (a separate call naming a conversation) and limit (the wrap-up of a run out of
 * steps). `{{name}}` marks a value filled here.
 */
export function render(template: string, vars: Record<string, string>): string {
  const out = template.replace(/\{\{(\w+)\}\}/g, (m, k: string) => {
    if (!(k in vars)) throw new Error(`Prompt thiếu giá trị cho {{${k}}}`)
    return vars[k]
  })
  return out.trim()
}

export interface SystemInput {
  /** The skill index (one line per skill); null leaves the Skill section out (benchmark without skills) */
  skills: string | null
  memory: { text: string; usage: string }
  user: { text: string; usage: string }
  now?: Date
}

export function systemPrompt(o: SystemInput): string {
  const template = o.skills === null ? SYSTEM.replace(/<!-- skills -->[\s\S]*?<!-- \/skills -->\n?/, '') : SYSTEM.replace(/<!-- \/?skills -->\n?/g, '')
  return render(template, {
    services: RECIPES.map((r) => r.name).join(', '),
    skills: o.skills || '(chưa có skill nào)',
    memory: o.memory.text || '(trống)',
    memory_usage: o.memory.usage,
    user: o.user.text || '(trống)',
    user_usage: o.user.usage,
    language: outputLanguage(),
    // Last in the prompt: what changes every run stays after the part shared with earlier runs (prefix cache)
    now: (o.now ?? new Date()).toLocaleString(locale())
  })
}

export const cronPrompt = (): string => render(CRON, { language: outputLanguage() })

export const reviewPrompt = (): string => render(REVIEW, { language: outputLanguage() })

export const TITLE_PROMPT = TITLE.trim()

export const guardPrompt = (): string => render(GUARD, { language: outputLanguage() })

/** The last request of a run that used up its steps: answer from what it gathered, with tools turned off. */
export const limitPrompt = (max: number): string => render(LIMIT, { max: String(max) })
