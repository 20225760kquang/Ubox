import { t } from './i18n'

/**
 * Cron job templates: a task with `{blanks}` the form turns into fields, plus a default schedule. Built-in ones ship
 * here; the user saves their own (stored by main). No Node imports: the renderer uses this file too.
 */
export interface CronTemplate {
  id: string
  name: string
  description: string
  /** The task, with `{service}`, `{url}`, `{topic}`, `{count}` or any other `{blank}` to fill in */
  prompt: string
  schedule: string
  duration?: string
  /** Shipped with the app; cannot be deleted */
  builtIn?: boolean
  /** Where the picker lists it; the user's own templates go under `general` */
  group?: TemplateGroup
}

export type TemplateGroup = 'social' | 'messaging' | 'email' | 'general'
/** The picker's groups, in order, with their labels (Vietnamese, shown through t()) */
export const GROUPS: [TemplateGroup, string][] = [
  ['social', 'Mạng xã hội'],
  ['messaging', 'Ứng dụng nhắn tin'],
  ['email', 'Email'],
  ['general', 'Chung']
]

/** How each known blank is asked for; any other `{blank}` becomes a plain text field named after it. */
export const BLANKS: Record<string, { label: string; kind: 'service' | 'text'; placeholder: string; value?: string }> = {
  service: { label: 'Dịch vụ', kind: 'service', placeholder: '' },
  url: { label: 'Địa chỉ', kind: 'text', placeholder: 'https://…' },
  topic: { label: 'Chủ đề', kind: 'text', placeholder: 'Vd. học bổng thạc sĩ' },
  count: { label: 'Số mục tối đa mỗi lần', kind: 'text', placeholder: '10', value: '10' }
}

export const BUILTIN_TEMPLATES: CronTemplate[] = [
  {
    id: 'watch-page',
    group: 'social',
    name: 'Theo dõi trang web',
    description: 'Định kỳ đọc một group, trang hay kênh và báo bài mới đúng chủ đề.',
    prompt:
      'Mở {url} trên dịch vụ "{service}" và đọc tối đa {count} bài mới nhất. Dùng search_memory xem báo cáo lần trước của việc này; ' +
      'chỉ báo các bài về chủ đề "{topic}" chưa báo lần trước, mỗi bài một dòng: tác giả, tóm tắt 1–2 câu, link. Không có bài mới thì trả [SILENT].',
    schedule: 'every 3h',
    builtIn: true
  },
  {
    id: 'notifications',
    group: 'social',
    name: 'Tổng hợp thông báo',
    description: 'Tóm tắt các thông báo chưa đọc của một dịch vụ.',
    prompt:
      'Mở trang thông báo của dịch vụ "{service}", đọc tối đa {count} thông báo mới nhất và tóm tắt những thông báo chưa đọc, ' +
      'nhóm theo loại (tin nhắn, bình luận, nhắc đến bạn, khác). Không có thông báo chưa đọc thì trả [SILENT].',
    schedule: 'every day at 8am',
    builtIn: true
  },
  {
    id: 'watch-post',
    group: 'social',
    name: 'Theo dõi bài post',
    description: 'Theo dõi bình luận và cảm xúc của một bài viết trong vài giờ.',
    prompt:
      'Mở bài viết {url} trên dịch vụ "{service}", đọc số cảm xúc, số bình luận và tối đa {count} bình luận mới nhất. ' +
      'Dùng search_memory xem báo cáo lần trước của việc này; chỉ báo bình luận mới hoặc cảm xúc tăng rõ, tóm tắt 1–4 câu. Không có gì mới thì trả [SILENT].',
    schedule: 'every 30m',
    duration: '6h',
    builtIn: true
  },
  {
    id: 'unread-mail',
    group: 'email',
    name: 'Tóm tắt email chưa đọc',
    description: 'Mỗi sáng tóm tắt email chưa đọc trong hộp thư đến.',
    prompt:
      'Mở hộp thư đến của dịch vụ "{service}", đọc tối đa {count} email chưa đọc mới nhất và tóm tắt từng email: người gửi, chủ đề, ý chính, ' +
      'việc cần làm nếu có. Không có email chưa đọc thì trả [SILENT].',
    schedule: 'every day at 8am',
    builtIn: true
  },
  {
    id: 'unread-chats',
    group: 'messaging',
    name: 'Tóm tắt tin nhắn chưa đọc',
    description: 'Định kỳ tóm tắt các cuộc trò chuyện có tin nhắn chưa đọc và việc cần trả lời.',
    prompt:
      'Mở dịch vụ "{service}", đọc tối đa {count} cuộc trò chuyện có tin nhắn chưa đọc và tóm tắt theo người gửi: ý chính, ' +
      'việc cần trả lời nếu có. Không có tin nhắn chưa đọc thì trả [SILENT].',
    schedule: 'every 2h',
    builtIn: true
  },
  {
    id: 'reminder',
    group: 'general',
    name: 'Nhắc việc',
    description: 'Gửi lời nhắc theo lịch.',
    prompt: 'Nhắc tôi: {topic}.',
    schedule: 'weekdays at 9am',
    builtIn: true
  }
]

/** The `{blanks}` of a task, in order of first appearance. */
export const blanksOf = (prompt: string): string[] => [...new Set([...prompt.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]

/** The task with its blanks filled; a blank left empty is listed in `missing` and the task is not usable yet. */
export function fillTemplate(prompt: string, values: Record<string, string>): { prompt: string; missing: string[] } {
  const missing = blanksOf(prompt).filter((b) => !values[b]?.trim())
  return { prompt: prompt.replace(/\{(\w+)\}/g, (m, b: string) => values[b]?.trim() || m), missing }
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
    ...(input.duration?.trim() && { duration: input.duration.trim() })
  }
}
