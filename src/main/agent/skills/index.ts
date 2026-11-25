import type { BrowserControl, SkillStep } from '../browser/control'

/**
 * Skills: per-site workflows packaged as SKILL.md (what the model reads) plus `actions/*.json` step lists and
 * read-only `actions/*.js` scripts that run without the model in the loop. Bundled with the app, read-only.
 * shortcut: no learned updates yet; a failed step hands the page back to the model, see .docs/implement/feat-skills.md.
 */
const FILES = import.meta.glob('./bundled/*/**/*.{md,json,js}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export interface Skill {
  name: string
  /** The recipe (platform) whose services this skill drives */
  recipe: string
  description: string
  /** SKILL.md without its front matter: the actions and their params, shown to the model */
  body: string
  files: Record<string, string>
}

export function parseSkills(files: Record<string, string>): Skill[] {
  const byDir = new Map<string, Record<string, string>>()
  for (const [path, text] of Object.entries(files)) {
    const [, dir, rest] = path.match(/^\.\/bundled\/([^/]+)\/(.+)$/) ?? []
    if (!dir) continue
    byDir.set(dir, { ...byDir.get(dir), [rest]: text })
  }
  return [...byDir.entries()].flatMap(([dir, files]) => {
    const md = files['SKILL.md']?.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
    if (!md) return []
    const meta = Object.fromEntries(md[1].split('\n').map((l) => l.split(/:\s*/, 2).map((x) => x.trim())))
    if (meta.name !== dir || !meta.recipe) throw new Error(`Skill ${dir}: thiếu name/recipe hoặc name khác tên thư mục`)
    return [{ name: dir, recipe: meta.recipe, description: meta.description ?? '', body: md[2].trim(), files }]
  })
}

export const SKILLS = parseSkills(FILES)

/** The skills section of the chat instructions. */
export function skillsPrompt(): string {
  return SKILLS.map((s) => `### Skill ${s.name} (dịch vụ ${s.recipe})\n${s.description}\n${s.body}`).join('\n\n')
}

export async function runSkill(
  browser: BrowserControl,
  service: string,
  name: string,
  action: string,
  args: Record<string, string | number>
): Promise<string> {
  const skill = SKILLS.find((s) => s.name === name)
  if (!skill) return `Không có skill "${name}". Có: ${SKILLS.map((s) => s.name).join(', ') || '(không có)'}`
  const src = skill.files[`actions/${action}.json`]
  if (!src) {
    const actions = Object.keys(skill.files).flatMap((f) => f.match(/^actions\/(.+)\.json$/)?.[1] ?? [])
    return `Skill ${name} không có action "${action}". Có: ${actions.join(', ')}`
  }
  const steps = JSON.parse(src) as SkillStep[]
  const strArgs = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]))
  return browser.runSteps(service, skill.recipe, steps, strArgs, (file) => skill.files[`actions/${file}`])
}
