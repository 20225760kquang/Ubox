import { t } from './i18n'

/**
 * Cron job templates, in the shape of Hermes Agent's automation blueprints: a plain instruction the user reads and
 * edits, notes for the agent kept out of the form, and a default schedule. Built-in ones ship here; the user saves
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

export const BUILTIN_TEMPLATES: CronTemplate[] = [
  {
    id: 'topic-posts',
    group: 'social',
    name: 'Tìm kiếm các bài post theo chủ đề',
    description: 'Định kỳ tìm bài đăng mới về một chủ đề và chỉ báo những bài chưa báo.',
    prompt:
      'Trên Facebook, tìm các bài đăng mới về chủ đề: học bổng thạc sĩ ngành Khoa học máy tính. Tìm trên bảng tin và bằng ô tìm kiếm của Facebook; ' +
      'nếu tôi ghi rõ group hay trang nào thì chỉ đọc ở đó. Chỉ báo những bài chưa báo ở các lần trước, mỗi bài một dòng: người đăng, tóm tắt 1–2 câu và link bài.',
    notes: 'Ghi rõ group hoặc trang nơi bài được đăng nếu có. Bỏ qua quảng cáo và bài được tài trợ.',
    schedule: 'every 3h',
    builtIn: true
  },
  {
    id: 'watch-post',
    group: 'social',
    name: 'Theo dõi tương tác 1 bài post',
    description: 'Theo dõi cảm xúc, bình luận và lượt chia sẻ của một bài trong vài giờ.',
    prompt:
      'Theo dõi bài đăng này của tôi trên Facebook: [dán link bài đăng]. Mỗi lần kiểm tra, cho tôi biết số cảm xúc, số bình luận, số lượt chia sẻ ' +
      'và tóm tắt các bình luận mới kể từ lần trước. Nêu riêng những bình luận đặt câu hỏi hoặc cần tôi trả lời. Không có gì thay đổi đáng kể thì không cần báo.',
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
      'Mở trang thông báo của Facebook và tóm tắt các thông báo chưa đọc, nhóm theo loại: bình luận, lượt nhắc đến tôi, lời mời và loại khác. ' +
      'Đưa những thông báo cần tôi phản hồi lên đầu.',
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
      'Kiểm tra tin nhắn mới trên Messenger kể từ lần kiểm tra trước. Chỉ báo những tin thật sự quan trọng: cần trả lời trong hôm nay, ' +
      'đến từ gia đình hoặc sếp, hoặc nhắc tới hạn chót, cuộc hẹn hay tiền bạc. Với mỗi tin: người gửi, tóm tắt 1 câu và vì sao quan trọng. ' +
      'Không có tin nào như vậy thì không cần báo.',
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
      'Mở Messenger và tóm tắt các cuộc trò chuyện có tin nhắn chưa đọc, gom theo người gửi hoặc nhóm: ý chính và việc cần tôi trả lời nếu có. ' +
      'Đưa các cuộc trò chuyện cần trả lời lên đầu.',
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
      'Kiểm tra hộp thư đến Gmail để tìm email mới kể từ lần kiểm tra trước. Chỉ báo những email cần chú ý: cần trả lời trong hôm nay, ' +
      'đến từ thầy cô, sếp hoặc gia đình, hoặc nhắc tới hạn chót. Với mỗi email: người gửi, tiêu đề, ý chính và việc cần làm. ' +
      'Bỏ qua quảng cáo, bản tin và thông báo tự động.',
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

/** Heads the agent's part of a job's task; the job's page shows only what comes before it */
const NOTES_HEADING = '--- Hướng dẫn cho agent ---'
/** Added to every template's notes: a placeholder the user left in the instruction is never guessed */
const UNFILLED = 'Nếu phần trên còn chỗ trong ngoặc vuông chưa điền (vd. [dán link bài đăng]) thì không đoán; báo người dùng cần sửa job và dừng.'

/** The task a job runs: the user's instruction, then the template's notes for the agent. */
export const jobPrompt = (instruction: string, notes?: string): string =>
  notes?.trim() ? `${instruction.trim()}\n\n${NOTES_HEADING}\n${notes.trim()}\n${UNFILLED}` : instruction.trim()

/** The user's instruction of a job's task, without the notes for the agent. */
export const instructionOf = (prompt: string): string => prompt.split(`\n\n${NOTES_HEADING}`)[0]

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
    ...(input.duration?.trim() && { duration: input.duration.trim() })
  }
}
