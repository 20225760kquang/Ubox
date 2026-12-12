import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { RECIPES } from '../../../shared/recipes'
import { scanContent } from '../memory/store'
import type { BrowserControl, SkillStep } from '../browser/control'

/**
 * Skills: per-site workflows as SKILL.md (what the model reads) plus `actions/*.json` step lists that run without
 * the model in the loop. Bundled skills ship with the app (their `actions/*.js` read scripts are written by us);
 * user skills live in `<userData>/skills/<name>/`, are written by the agent (Hermes' skill_manage) and override a
 * bundled skill of the same name. The agent can only write step lists, never code.
 */
const BUNDLED = import.meta.glob<string>('./bundled/*/**/*.{md,json,js}', { query: '?raw', import: 'default', eager: true })

/** `key: value` lines of a SKILL.md front matter */
const frontMatter = (text: string): Record<string, string | undefined> =>
  Object.fromEntries(text.split('\n').map((l) => l.split(/:\s*/, 2).map((x) => x.trim()))) as Record<string, string | undefined>

export interface Skill {
  name: string
  /** The recipe (platform) whose services this skill drives */
  recipe: string
  description: string
  /** SKILL.md without its front matter: the actions and their params, shown to the model */
  body: string
  files: Record<string, string>
  origin: 'bundled' | 'user'
}

const MD = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/

/** Groups `./<dir>/<file>` (or `./bundled/<dir>/<file>`) paths into skills; a SKILL.md whose name is not its folder is an error. */
export function parseSkills(files: Record<string, string>, origin: Skill['origin'] = 'bundled'): Skill[] {
  const byDir = new Map<string, Record<string, string>>()
  for (const [path, text] of Object.entries(files)) {
    const [, dir, rest] = path.match(/^\.\/(?:bundled\/)?([^/]+)\/(.+)$/) ?? []
    if (!dir) continue
    byDir.set(dir, { ...byDir.get(dir), [rest]: text })
  }
  return [...byDir.entries()].flatMap(([dir, files]) => {
    const md = files['SKILL.md']?.match(MD)
    if (!md) return []
    const meta = frontMatter(md[1])
    if (meta.name !== dir || !meta.recipe) throw new Error(`Skill ${dir}: thiếu name/recipe hoặc name khác tên thư mục`)
    return [{ name: dir, recipe: meta.recipe, description: meta.description ?? '', body: md[2].trim(), files, origin }]
  })
}

const locator = {
  role: z.string().optional(),
  name: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  optional: z.boolean().optional()
}
/** What the agent may write as an action: the step kinds of `SkillStep` except `read`, which runs code. */
const STEPS = z
  .array(
    z.union([
      z.strictObject({ navigate: z.string().regex(/^https:\/\//, 'navigate phải là địa chỉ https://') }),
      z.strictObject({ click: z.strictObject({ ...locator, until: z.strictObject(locator).optional() }) }),
      z.strictObject({ type: z.strictObject({ ...locator, text: z.string(), submit: z.boolean().optional() }) }),
      z.strictObject({ press: z.string().min(1) }),
      z.strictObject({ wait: z.strictObject(locator) }),
      z.strictObject({ waitGone: z.strictObject(locator) })
    ])
  )
  .min(1)
  .max(30)

/** The exact shape of an action, shown to the model in the tool description and in every rejection */
export const STEP_EXAMPLE =
  '[{"navigate":"https://mail.google.com/"},{"click":{"role":"button","name":["Soạn thư","Compose"],"until":{"role":"textbox","name":"Tiêu đề*"}}},' +
  '{"type":{"role":"textbox","name":["Tiêu đề*","Subject*"],"text":"$subject"}},{"press":"Escape"},{"wait":{"role":"dialog","name":"*"}}]'

const NAME = /^[a-z0-9-]{3,40}$/
const MAX_BODY = 6000

export class SkillLibrary {
  private bundled: Skill[]

  /** `userDir` null = bundled skills only (tests, benchmark). */
  constructor(
    private userDir: string | null,
    bundled: Record<string, string> = BUNDLED
  ) {
    this.bundled = parseSkills(bundled)
    if (userDir) mkdirSync(userDir, { recursive: true })
  }

  /** Read from disk on every call: the review may have just written a skill, and the set is small. */
  private userSkills(): Skill[] {
    if (!this.userDir) return []
    return readdirSync(this.userDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .flatMap((d) => {
        const dir = join(this.userDir!, d.name)
        const files: Record<string, string> = {}
        if (existsSync(join(dir, 'SKILL.md'))) files[`./${d.name}/SKILL.md`] = readFileSync(join(dir, 'SKILL.md'), 'utf8')
        const actions = join(dir, 'actions')
        if (existsSync(actions))
          for (const f of readdirSync(actions)) if (/\.(json|js)$/.test(f)) files[`./${d.name}/actions/${f}`] = readFileSync(join(actions, f), 'utf8')
        try {
          return parseSkills(files, 'user')
        } catch {
          return [] // a hand-broken skill folder must not hide the others
        }
      })
  }

  list(): Skill[] {
    const user = this.userSkills()
    return [...this.bundled.filter((b) => !user.some((u) => u.name === b.name)), ...user].sort((a, b) => a.name.localeCompare(b.name))
  }

  get(name: string): Skill | undefined {
    return this.list().find((s) => s.name === name)
  }

  /** One line per skill for the system prompt; the body is fetched with skill_view when needed. */
  index(): string {
    return this.list()
      .map((s) => `- ${s.name} (dịch vụ ${s.recipe}): ${s.description}`)
      .join('\n')
  }

  view(name: string): string {
    const s = this.need(name)
    const actions = Object.entries(s.files).flatMap(([f, text]) => {
      const a = f.match(/^actions\/(.+)\.json$/)?.[1]
      return a ? [`- ${a}: ${JSON.stringify(JSON.parse(text))}`] : []
    })
    return [
      `# ${s.name} (dịch vụ ${s.recipe}, ${s.origin === 'bundled' ? 'đóng gói sẵn' : 'do agent tạo'})`,
      s.description,
      s.body,
      `## Action (danh sách bước của skill_run; bước "read" gọi script đóng gói, không sửa được)`,
      actions.join('\n') || '(chưa có)'
    ].join('\n\n')
  }

  create(name: string, recipe: string, description: string, body: string): string {
    if (!this.userDir) throw new Error('Không ghi được skill trong lần chạy này.')
    if (!NAME.test(name)) throw new Error('Tên skill: 3–40 ký tự a-z, 0-9, dấu gạch ngang, ở cấp loại việc (vd. gmail-use).')
    if (this.get(name)) throw new Error(`Đã có skill "${name}": dùng patch thay vì create.`)
    if (!RECIPES.some((r) => r.id === recipe)) throw new Error(`Dịch vụ "${recipe}" không có; dùng một trong: ${RECIPES.map((r) => r.id).join(', ')}.`)
    this.writeMd(name, this.md(name, recipe, description, body))
    return `Đã tạo skill "${name}". Thêm action bằng skill_manage action=write_action.`
  }

  /** Replaces one exact span of SKILL.md (front matter included, so the description can change too). */
  patch(name: string, oldText: string, newText: string): string {
    const s = this.need(name)
    const md = this.md(s.name, s.recipe, s.description, s.body)
    const count = oldText ? md.split(oldText).length - 1 : 0
    if (count !== 1) throw new Error(count ? `old_text khớp ${count} chỗ; trích dài hơn.` : 'old_text không có trong SKILL.md hiện tại; xem lại bằng skill_view.')
    const next = md.replace(oldText, newText)
    const m = next.match(MD)
    const meta = m && frontMatter(m[1])
    if (!m || meta?.name !== name || meta.recipe !== s.recipe) throw new Error('Không được đổi name/recipe hay phá front matter của SKILL.md.')
    this.own(s)
    this.writeMd(name, this.md(name, s.recipe, meta.description ?? '', m[2]))
    return `Đã sửa SKILL.md của "${name}".`
  }

  writeAction(name: string, action: string, steps: unknown): string {
    const s = this.need(name)
    if (!/^[a-z0-9_]{2,40}$/.test(action)) throw new Error('Tên action: 2–40 ký tự a-z, 0-9, gạch dưới (vd. read_inbox).')
    const parsed = STEPS.safeParse(steps)
    // The schema has no `read` step, so an agent-written action can never run code
    if (!parsed.success)
      throw new Error(`Bước không hợp lệ (chỉ navigate, click, type, press, wait, waitGone): ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}. Mỗi bước là một object có đúng một khoá là tên bước, vd. ${STEP_EXAMPLE}`)
    const bad = scanContent(JSON.stringify(parsed.data))
    if (bad) throw new Error(`Không lưu: nội dung ${bad}.`)
    this.own(s)
    const dir = join(this.userDir!, name, 'actions')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${action}.json`), JSON.stringify(parsed.data, null, 2) + '\n')
    return `Đã lưu action "${action}" của "${name}" (${parsed.data.length} bước).`
  }

  /** Never deletes: the folder moves to `.archive/` (Hermes' curator rule), so a wrong call can be undone by hand. */
  remove(name: string): string {
    const s = this.need(name)
    if (s.origin === 'bundled') throw new Error('Skill đóng gói sẵn không xoá được.')
    const archive = join(this.userDir!, '.archive')
    mkdirSync(archive, { recursive: true })
    renameSync(join(this.userDir!, name), join(archive, `${name}-${Date.now()}`))
    return `Đã chuyển skill "${name}" vào lưu trữ.`
  }

  private need(name: string): Skill {
    const s = this.get(name)
    if (!s) throw new Error(`Không có skill "${name}". Có: ${this.list().map((x) => x.name).join(', ') || '(không có)'}`)
    return s
  }

  private md(name: string, recipe: string, description: string, body: string): string {
    const d = description.replace(/\s+/g, ' ').trim()
    if (!d || d.length > 200) throw new Error('Cần description một dòng, tối đa 200 ký tự.')
    if (body.trim().length > MAX_BODY) throw new Error(`Thân SKILL.md tối đa ${MAX_BODY} ký tự; gộp bớt quy tắc.`)
    const bad = scanContent(`${d}\n${body}`)
    if (bad) throw new Error(`Không lưu: nội dung ${bad}.`)
    return `---\nname: ${name}\nrecipe: ${recipe}\ndescription: ${d}\n---\n${body.trim()}\n`
  }

  private writeMd(name: string, text: string): void {
    if (!this.userDir) throw new Error('Không ghi được skill trong lần chạy này.')
    mkdirSync(join(this.userDir, name), { recursive: true })
    writeFileSync(join(this.userDir, name, 'SKILL.md'), text)
  }

  /** Copy-on-write: changing a bundled skill first copies it into the user folder, where the change then lives. */
  private own(s: Skill): void {
    if (!this.userDir) throw new Error('Không ghi được skill trong lần chạy này.')
    if (s.origin === 'user') return
    for (const [f, text] of Object.entries(s.files)) {
      mkdirSync(join(this.userDir, s.name, f, '..'), { recursive: true })
      writeFileSync(join(this.userDir, s.name, f), text)
    }
  }
}

export async function runSkill(
  lib: SkillLibrary,
  browser: BrowserControl,
  service: string,
  name: string,
  action: string,
  args: Record<string, string | number>
): Promise<string> {
  const skill = lib.get(name)
  if (!skill) return `Không có skill "${name}". Có: ${lib.list().map((s) => s.name).join(', ') || '(không có)'}`
  const src = skill.files[`actions/${action}.json`]
  if (!src) {
    const actions = Object.keys(skill.files).flatMap((f) => f.match(/^actions\/(.+)\.json$/)?.[1] ?? [])
    return `Skill ${name} không có action "${action}". Có: ${actions.join(', ')}`
  }
  const steps = JSON.parse(src) as SkillStep[]
  const strArgs = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]))
  return browser.runSteps(service, skill.recipe, steps, strArgs, (file) => skill.files[`actions/${file}`])
}
