import { t } from './i18n'
import { EN } from './i18n-en'
import type { Recipe } from './recipes'

/**
 * Cron job templates, in the shape of Hermes Agent's automation blueprints: a plain instruction the user reads and
 * edits, fields the form asks for (which service, which post…) instead of values written into the instruction,
 * notes for the agent kept out of the form, and a default schedule. Built-in ones ship here; the user saves
 * their own (stored by main). No Node imports: the renderer uses this file too.
 */
export interface CronTemplate {
  id: string
  name: string
  description: string
  /** The instruction the form shows: plain words with example values the user edits */
  prompt: string
  /** What the agent is told besides the instruction; not shown in the form */
  notes?: string
  /** What the form asks for; the job's task starts with the values given */
  fields?: TemplateField[]
  schedule: string
  duration?: string
  /** Shipped with the app; cannot be deleted */
  builtIn?: boolean
  /** Where the picker lists it; the user's own templates go under `general` */
  group?: TemplateGroup
}

/** One thing the form asks for, like Hermes' blueprint slots. Labels are Vietnamese, shown through t(). */
export interface TemplateField {
  key: string
  /** `service`: one of the user's services (of `category`, when set); `url`: an https link; `count`: at most how many results, 1 to MAX_COUNT */
  kind: 'service' | 'text' | 'url' | 'count'
  label: string
  category?: Recipe['category']
  placeholder?: string
  optional?: boolean
}

/** The most results a `count` field allows: more means long runs and reports nobody reads */
export const MAX_COUNT = 50

const service = (category: Recipe['category']): TemplateField => ({ key: 'service', kind: 'service', label: 'Nền tảng', category })

export type TemplateGroup = 'social' | 'messaging' | 'email' | 'general'
/** The picker's groups, in order, with their labels (Vietnamese, shown through t()) */
export const GROUPS: [TemplateGroup, string][] = [
  ['social', 'Mạng xã hội'],
  ['messaging', 'Ứng dụng nhắn tin'],
  ['email', 'Email'],
  ['general', 'Chung']
]

export const BUILTIN_TEMPLATES: CronTemplate[] = [
  {
    id: 'topic-posts',
    group: 'social',
    name: 'Tìm kiếm các bài post theo chủ đề',
    description: 'Định kỳ tìm bài đăng mới về một chủ đề và chỉ báo những bài chưa báo.',
    prompt:
      'Tìm các bài đăng mới về chủ đề đã chọn, trên bảng tin và bằng ô tìm kiếm của nền tảng; nếu có group hoặc trang cụ thể thì chỉ đọc ở đó. ' +
      'Chỉ báo những bài chưa báo ở các lần trước, mỗi bài một dòng: người đăng, tóm tắt 1–2 câu và link bài.',
    fields: [
      service('social'),
      { key: 'topic', kind: 'text', label: 'Chủ đề', placeholder: 'Vd. học bổng thạc sĩ ngành Khoa học máy tính' },
      { key: 'scope', kind: 'url', label: 'Chỉ tìm trong group hoặc trang', placeholder: 'https://…', optional: true },
      { key: 'count', kind: 'count', label: 'Số bài tối đa mỗi lần' }
    ],
    notes:
      'Ghi rõ group hoặc trang nơi bài được đăng nếu có. Bỏ qua quảng cáo và bài được tài trợ. ' +
      'Đủ số bài tối đa thì dừng tìm ngay và báo cáo, không đọc thêm. Cuộn 3 lần liền mà không có thêm bài đúng chủ đề thì cũng dừng, báo số bài đã có.',
    schedule: 'every 3h',
    builtIn: true
  },
  {
    id: 'watch-post',
    group: 'social',
    name: 'Theo dõi tương tác 1 bài post',
    description: 'Theo dõi cảm xúc, bình luận và lượt chia sẻ của một bài trong vài giờ.',
    prompt:
      'Theo dõi tương tác của bài đăng: mỗi lần kiểm tra, cho tôi biết số cảm xúc, số bình luận, số lượt chia sẻ và tóm tắt các bình luận mới ' +
      'kể từ lần trước. Nêu riêng những bình luận đặt câu hỏi hoặc cần tôi trả lời. Không có gì thay đổi đáng kể thì không cần báo.',
    fields: [service('social'), { key: 'url', kind: 'url', label: 'Link bài post', placeholder: 'https://…' }],
    notes:
      'Lấy số liệu lần trước bằng search_memory và ghi mức thay đổi (vd. +12 cảm xúc). Chỉ báo khi có bình luận mới hoặc số liệu tăng rõ. ' +
      'Chỉ đọc, không thả cảm xúc hay bình luận.',
    schedule: 'every 30m',
    duration: '6h',
    builtIn: true
  },
  {
    id: 'notifications',
    group: 'social',
    name: 'Tổng hợp thông báo',
    description: 'Mỗi sáng tóm tắt các thông báo chưa đọc, việc cần phản hồi lên đầu.',
    prompt:
      'Mở trang thông báo và tóm tắt các thông báo chưa đọc, nhóm theo loại: bình luận, lượt nhắc đến tôi, lời mời và loại khác. ' +
      'Đưa những thông báo cần tôi phản hồi lên đầu.',
    fields: [service('social')],
    notes: 'Chỉ đọc, không bấm vào từng thông báo hay thao tác gì với chúng.',
    schedule: 'every day at 8am',
    builtIn: true
  },
  {
    id: 'important-chats',
    group: 'messaging',
    name: 'Theo dõi tin nhắn quan trọng',
    description: 'Kiểm tra tin nhắn định kỳ và CHỈ báo những tin thật sự cần chú ý.',
    prompt:
      'Kiểm tra tin nhắn mới kể từ lần kiểm tra trước. Chỉ báo những tin thật sự quan trọng: cần trả lời trong hôm nay, ' +
      'đến từ gia đình hoặc sếp, hoặc nhắc tới hạn chót, cuộc hẹn hay tiền bạc. Với mỗi tin: người gửi, tóm tắt 1 câu và vì sao quan trọng. ' +
      'Không có tin nào như vậy thì không cần báo.',
    fields: [service('message')],
    notes: 'Chỉ đọc, không trả lời tin nhắn. Bỏ qua các tin đã báo ở lần trước.',
    schedule: 'every 30m',
    builtIn: true
  },
  {
    id: 'unread-chats',
    group: 'messaging',
    name: 'Tổng hợp tin nhắn chưa đọc',
    description: 'Cuối ngày tóm tắt các cuộc trò chuyện chưa đọc và việc cần trả lời.',
    prompt:
      'Tóm tắt các cuộc trò chuyện có tin nhắn chưa đọc, gom theo người gửi hoặc nhóm: ý chính và việc cần tôi trả lời nếu có. ' +
      'Đưa các cuộc trò chuyện cần trả lời lên đầu.',
    fields: [service('message')],
    notes: 'Chỉ đọc, không trả lời tin nhắn.',
    schedule: 'every day at 18:00',
    builtIn: true
  },
  {
    id: 'important-mail',
    group: 'email',
    name: 'Theo dõi email quan trọng',
    description: 'Kiểm tra hộp thư định kỳ và CHỈ báo những email thật sự cần chú ý.',
    prompt:
      'Kiểm tra hộp thư đến để tìm email mới kể từ lần kiểm tra trước. Chỉ báo những email cần chú ý: cần trả lời trong hôm nay, ' +
      'đến từ thầy cô, sếp hoặc gia đình, hoặc nhắc tới hạn chót. Với mỗi email: người gửi, tiêu đề, ý chính và việc cần làm. ' +
      'Bỏ qua quảng cáo, bản tin và thông báo tự động.',
    fields: [service('email')],
    notes: 'Chỉ đọc, không trả lời, không lưu trữ hay xoá email. Bỏ qua các email đã báo ở lần trước.',
    schedule: 'every 30m',
    builtIn: true
  },
  {
    id: 'reminder',
    group: 'general',
    name: 'Nhắc việc',
    description: 'Gửi lời nhắc theo lịch.',
    prompt: 'Nhắc tôi: nộp báo cáo tuần cho nhóm trước 17h.',
    notes: 'Chỉ gửi lời nhắc ngắn gọn, không cần dùng tool.',
    schedule: 'weekdays at 9am',
    builtIn: true
  }
]

/** Heads what the user chose in the form, at the top of a job's task */
const CONTEXT_HEADING = 'Thông tin người dùng đã chọn cho việc này (dùng đúng dịch vụ và link dưới đây):'
/** Heads the agent's part of a job's task; the job's page shows only what comes before it */
const NOTES_HEADING = '--- Hướng dẫn cho agent ---'

/**
 * The task a job runs: what the user chose in the form (label and value, e.g. ['Link bài post', 'https://…']),
 * the user's instruction, then the template's notes for the agent.
 */
export function jobPrompt(instruction: string, notes?: string, context: [string, string][] = []): string {
  const given = context.filter(([, v]) => v.trim())
  return [
    given.length ? `${CONTEXT_HEADING}\n${given.map(([k, v]) => `- ${k}: ${v.trim()}`).join('\n')}` : '',
    instruction.trim(),
    notes?.trim() ? `${NOTES_HEADING}\n${notes.trim()}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Whether a field's value can be used: filled unless optional, an https link for `url`, a whole number for `count`. */
export const fieldOk = (f: TemplateField, value = ''): boolean => {
  const v = value.trim()
  if (!v) return !!f.optional
  if (f.kind === 'url') return /^https:\/\/\S+\.\S+$/.test(v)
  if (f.kind === 'count') return /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_COUNT
  return true
}

/** A job's task taken apart again, the reverse of jobPrompt: the job's page shows it as the form did. */
export function readJobPrompt(prompt: string): { instruction: string; notes: string; context: [string, string][] } {
  const [task, notes = ''] = prompt.split(`\n\n${NOTES_HEADING}\n`)
  if (!task.startsWith(`${CONTEXT_HEADING}\n`)) return { instruction: task, notes, context: [] }
  const [given, ...rest] = task.split('\n\n')
  const context = given
    .split('\n')
    .slice(1)
    .map((l): [string, string] => {
      const at = l.indexOf(': ')
      return [l.slice(2, at), l.slice(at + 2)]
    })
  return { instruction: rest.join('\n\n'), notes, context }
}

const SERVICE_VALUE = /^dịch vụ "(.*)"(?: \([^)]*\))?$/
/** A context value as the user knows it: a service by its name alone. */
export const shownValue = (value: string): string => value.replace(SERVICE_VALUE, '$1')

/**
 * The form fields a saved job was made with, to edit it: those of the smallest built-in template having every label of
 * its context (stored in either language), else one per label, its kind read from the value. Services are offered
 * without a category: the template is a guess, and the job's own service must be in the list.
 */
export function jobFields(context: [string, string][]): { field: TemplateField; value: string | undefined }[] {
  const named = (f: TemplateField, label: string): boolean => f.label === label || EN[f.label] === label
  const fields = BUILTIN_TEMPLATES.map((x) => x.fields ?? [])
    .filter((fs) => context.length > 0 && context.every(([label]) => fs.some((f) => named(f, label))))
    .sort((a, b) => a.length - b.length)[0]
  const kindOf = (v: string): TemplateField['kind'] => (SERVICE_VALUE.test(v) ? 'service' : v.startsWith('https://') ? 'url' : 'text')
  return fields
    ? fields.map((f) => ({ field: { ...f, category: undefined }, value: context.find(([label]) => named(f, label))?.[1] }))
    : context.map(([label, value], i) => ({ field: { key: `field${i}`, kind: kindOf(value), label }, value }))
}

const KINDS: TemplateField['kind'][] = ['service', 'text', 'url', 'count']
const CATEGORIES: Recipe['category'][] = ['social', 'email', 'message', 'custom']

/** A saved template's field as main stores it: only known kinds and categories, short strings. */
function checkField(f: Partial<TemplateField>, i: number): TemplateField {
  const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  return {
    key: str(f.key, 40) || `field${i}`,
    kind: KINDS.includes(f.kind!) ? f.kind! : 'text',
    label: str(f.label, 80) || `#${i + 1}`,
    ...(CATEGORIES.includes(f.category!) && { category: f.category }),
    ...(str(f.placeholder, 120) && { placeholder: str(f.placeholder, 120) }),
    ...(f.optional === true && { optional: true })
  }
}

/** A template the user saves, trimmed and given a new id; throws a message for the form when it is not usable. */
export function checkTemplate(input: Partial<CronTemplate>): CronTemplate {
  const name = (input.name ?? '').trim()
  const prompt = (input.prompt ?? '').trim()
  const schedule = (input.schedule ?? '').trim()
  if (!name || name.length > 80) throw new Error(t('Template cần tên, tối đa 80 ký tự'))
  if (!prompt || prompt.length > 4000) throw new Error(t('Template cần nhiệm vụ, tối đa 4000 ký tự'))
  if (!schedule) throw new Error(t('Template cần lịch chạy'))
  return {
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    description: (input.description ?? '').trim().slice(0, 200),
    prompt,
    schedule,
    ...(input.notes?.trim() && { notes: input.notes.trim().slice(0, 2000) }),
    ...(Array.isArray(input.fields) && input.fields.length && { fields: input.fields.slice(0, 10).map(checkField) }),
    ...(input.duration?.trim() && { duration: input.duration.trim() })
  }
}
