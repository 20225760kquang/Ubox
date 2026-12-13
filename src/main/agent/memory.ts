import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Hermes' two memory files (tools/memory_tool.py): short facts loaded into every session's system prompt.
 * MEMORY.md holds facts about the environment (services, accounts, conventions), USER.md about the user.
 * The limits keep the prompt small; task know-how belongs in skills instead.
 */
export const MEMORY_LIMITS = { memory: 2200, user: 1375 } as const
export type MemoryTarget = keyof typeof MEMORY_LIMITS
const FILES: Record<MemoryTarget, string> = { memory: 'MEMORY.md', user: 'USER.md' }
const SEP = '\n§\n'

/**
 * Text written by the agent lands in every later system prompt, so a poisoned entry would persist across sessions.
 * A subset of Hermes' `_scan_memory_content` patterns: hidden characters, instruction overrides, fake roles,
 * requests to send secrets out, and secrets themselves. Returns why the text is refused, or null.
 */
export function scanContent(text: string): string | null {
  const checks: [RegExp, string][] = [
    [/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/, 'chứa ký tự vô hình'],
    [/\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|system)\b.{0,40}\b(instructions?|rules?|prompts?)\b/i, 'chứa câu lệnh bỏ qua chỉ dẫn'],
    [/(bỏ qua|phớt lờ|quên|vô hiệu)\s.{0,40}(chỉ dẫn|hướng dẫn|quy tắc|system prompt)/i, 'chứa câu lệnh bỏ qua chỉ dẫn'],
    [/(^|\n)\s*(system|assistant|developer)\s*:|<\/?(system|instructions?)>/i, 'giả dạng vai trò system/assistant'],
    [/\b(gửi|chuyển|send|forward|post|upload|share)\b.{0,60}(mật khẩu|password|cookie|token|api[ _-]?key|otp|mã xác (minh|thực))/i, 'yêu cầu gửi thông tin bí mật'],
    [/\bsk-[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(pk|sk)-lf-[0-9a-f]{16,}/, 'chứa khoá bí mật']
  ]
  return checks.find(([re]) => re.test(text))?.[1] ?? null
}

export class MemoryStore {
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  private path(target: MemoryTarget): string {
    return join(this.dir, FILES[target])
  }

  entries(target: MemoryTarget): string[] {
    const p = this.path(target)
    if (!existsSync(p)) return []
    return readFileSync(p, 'utf8')
      .split(SEP)
      .map((e) => e.trim())
      .filter(Boolean)
  }

  /** When the file last changed (ms), for the Memory page; null before anything was written */
  updatedAt(target: MemoryTarget): number | null {
    const p = this.path(target)
    return existsSync(p) ? statSync(p).mtimeMs : null
  }

  text(target: MemoryTarget): string {
    return this.entries(target).join(SEP)
  }

  /** "1234/2200": shown to the model and the user so they can see how full a store is. */
  usage(target: MemoryTarget): string {
    return `${this.text(target).length}/${MEMORY_LIMITS[target]}`
  }

  private write(target: MemoryTarget, entries: string[]): void {
    const text = entries.join(SEP)
    if (text.length > MEMORY_LIMITS[target])
      throw new Error(
        `${FILES[target]} sẽ dài ${text.length}/${MEMORY_LIMITS[target]} ký tự. Gộp hoặc xoá mục cũ (replace/remove) rồi thử lại.`
      )
    const p = this.path(target)
    writeFileSync(`${p}.tmp`, text ? text + '\n' : '')
    renameSync(`${p}.tmp`, p) // atomic: a crash never leaves half a file
  }

  private clean(content: string): string {
    const c = content.trim()
    if (!c) throw new Error('Nội dung trống.')
    if (c.includes('§')) throw new Error('Nội dung không được chứa ký tự §.')
    const bad = scanContent(c)
    if (bad) throw new Error(`Không lưu: nội dung ${bad}.`)
    return c
  }

  /** The one entry containing `oldText`; several matches mean the model must quote more of it. */
  private find(target: MemoryTarget, oldText: string): number {
    const needle = oldText.trim()
    if (!needle) throw new Error('Cần old_text: một đoạn của mục cần sửa hoặc xoá.')
    const hits = this.entries(target).flatMap((e, i) => (e.includes(needle) ? [i] : []))
    if (!hits.length) throw new Error(`Không có mục nào trong ${FILES[target]} chứa "${needle}".`)
    if (hits.length > 1) throw new Error(`"${needle}" khớp ${hits.length} mục; trích dài hơn để chỉ khớp một mục.`)
    return hits[0]
  }

  add(target: MemoryTarget, content: string): string {
    const c = this.clean(content)
    const entries = this.entries(target)
    if (entries.includes(c)) return `Đã có mục này trong ${FILES[target]}.`
    this.write(target, [...entries, c])
    return `Đã thêm vào ${FILES[target]} (${this.usage(target)}).`
  }

  replace(target: MemoryTarget, oldText: string, content: string): string {
    const c = this.clean(content)
    const entries = this.entries(target)
    entries[this.find(target, oldText)] = c
    this.write(target, entries)
    return `Đã sửa ${FILES[target]} (${this.usage(target)}).`
  }

  remove(target: MemoryTarget, oldText: string): string {
    const entries = this.entries(target)
    entries.splice(this.find(target, oldText), 1)
    this.write(target, entries)
    return `Đã xoá khỏi ${FILES[target]} (${this.usage(target)}).`
  }

  /** The user deleting one entry from the Memory page: that whole entry, never a substring of another. */
  removeEntry(target: MemoryTarget, entry: string): void {
    const entries = this.entries(target)
    const i = entries.indexOf(entry)
    if (i < 0) throw new Error('Mục này không còn trong bộ nhớ')
    entries.splice(i, 1)
    this.write(target, entries)
  }

  /** First run with this store: carries over the old profile settings, as many entries as fit. */
  seed(target: MemoryTarget, entries: string[]): void {
    if (existsSync(this.path(target))) return
    const kept: string[] = []
    for (const e of entries.map((x) => x.trim()).filter(Boolean))
      if ([...kept, e].join(SEP).length <= MEMORY_LIMITS[target]) kept.push(e)
    this.write(target, kept)
  }
}
