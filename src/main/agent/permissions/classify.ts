import type { SkillStep } from '../browser/control'
import type { ToolContext } from '../tools/define'

/** A tool call that would change something on the user's account, waiting for their approval. */
export interface WriteRequest {
  /** The service's name as the user sees it, e.g. "Gmail 2" */
  service: string
  kind: 'click' | 'send' | 'skill'
  /** What is about to happen, e.g. `button "Gửi"` or `facebook-use/create_post` */
  label: string
  /** What will be sent or posted, when known */
  detail: string
  /** Same key = same kind of action on the same service: what "Allow for this session" covers */
  key: string
}

/**
 * Words of buttons that send, publish or change something (Vietnamese and English). Matched anywhere in the label:
 * asking once too often costs a click, missing a send costs a message the user never approved.
 */
const WRITE_WORDS =
  /gửi|send|đăng(?! nhập)|post|publish|chia sẻ|share|trả lời|reply|bình luận|comment|thích|like|bày tỏ cảm xúc|react|xoá|xóa|delete|remove|gỡ|xác nhận|confirm|đồng ý|accept|chấp nhận|kết bạn|add friend|theo dõi|follow|chặn|block|chuyển tiếp|forward|lưu|save|thanh toán|pay|mua|buy|đặt hàng|order|mời|invite|tham gia|join|rời|leave|báo cáo|report|lưu trữ|archive|repost|retweet/i

export const isWriteLabel = (label: string): boolean => WRITE_WORDS.test(label)

const isEnter = (key: unknown): boolean => /^(ctrl\+|control\+|meta\+)?enter$/i.test(String(key ?? '').trim())

/** Whether a skill action's steps send something: a click on a write button, a type with submit, or an Enter. */
export function stepsWrite(steps: SkillStep[], args: Record<string, unknown> = {}): boolean {
  const fill = (s: string): string => s.replace(/\$(\w+)/g, (m, k: string) => String(args[k] ?? m))
  return steps.some((st) => {
    if ('click' in st) return [st.click.name].flat().some((n) => isWriteLabel(fill(n)))
    if ('type' in st) return st.type.submit === true
    if ('press' in st) return isEnter(st.press)
    return false
  })
}

/**
 * READ (null: runs without asking) or WRITE (needs the user's approval) for one tool call. Only actions on the
 * user's web accounts are writes; reading pages, memory, skills and cron jobs stay inside Ubox.
 */
export async function classify(tool: string, args: Record<string, unknown>, ctx: ToolContext): Promise<WriteRequest | null> {
  const service = String(args.service ?? '')
  const svc = ctx.db.listServices().find((s) => s.id === service || s.name.toLowerCase() === service.trim().toLowerCase())
  const name = svc?.name ?? service
  const req = (kind: WriteRequest['kind'], label: string, detail: string): WriteRequest => ({
    service: name,
    kind,
    label,
    detail,
    key: `${svc?.id ?? service}|${kind}|${label}`
  })

  if (tool === 'browser_click') {
    const label = await ctx.browser.describeRef(service, Number(args.ref)).catch(() => null)
    // A ref that is gone fails in the tool itself, without doing anything
    return label && isWriteLabel(label) ? req('click', `Bấm ${label}`, '') : null
  }
  if (tool === 'browser_type') {
    if (args.submit !== true) return null
    const label = await ctx.browser.describeRef(service, Number(args.ref)).catch(() => null)
    return req('send', `Gõ vào ${label ?? `[${String(args.ref)}]`} rồi nhấn Enter`, String(args.text ?? ''))
  }
  if (tool === 'browser_press') {
    if (!isEnter(args.key)) return null
    const field = await ctx.browser.focusInfo(service).catch(() => null)
    return field && !field.search ? req('send', `Nhấn ${String(args.key)} trong ${field.label}`, field.text) : null
  }
  if (tool === 'skill_run') {
    const skill = ctx.skills.get(String(args.skill))
    const src = skill?.files[`actions/${String(args.action)}.json`]
    if (!src) return null // unknown skill or action: the tool reports it without running anything
    const params = (args.args ?? {}) as Record<string, unknown>
    if (!stepsWrite(JSON.parse(src) as SkillStep[], params)) return null
    const detail = Object.entries(params).map(([k, v]) => `${k}: ${String(v)}`).join('\n')
    return req('skill', `Chạy ${skill!.name}/${String(args.action)}`, detail)
  }
  return null
}
