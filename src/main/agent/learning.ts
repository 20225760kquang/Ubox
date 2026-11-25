import { outputLanguage } from '../desktop/i18n'
import { extractJson } from './core/llm'
import { MAX_PLAYBOOK_CHARS } from './filter'

/**
 * Self-improvement in the shape of Hermes Agent's background review (`agent/background_review.py`), narrowed:
 * the reviewer sees only what the USER said (verdicts and notes), never page content or reports built from it,
 * so a post in a public group cannot plant lasting instructions. Its output is a proposal the user approves.
 */
export const REVIEW_SYSTEM = `Bạn cải thiện "playbook" của một việc tự động trong ứng dụng Ubox: danh sách ngắn các tiêu chí giúp các lần chạy sau
báo cáo đúng điều người dùng muốn.
Đầu vào: nhiệm vụ, playbook hiện tại, và các phản hồi do CHÍNH người dùng viết về các báo cáo trước.
- Chỉ rút ra tiêu chí có căn cứ trong phản hồi; không suy diễn, không thêm điều người dùng không nói.
- Ưu tiên sửa hoặc gộp tiêu chí đã có thay vì thêm mới; bỏ tiêu chí mâu thuẫn với phản hồi mới hơn.
- Viết dạng gạch đầu dòng "- ", bằng ngôn ngữ được yêu cầu, tối đa ${MAX_PLAYBOOK_CHARS - 300} ký tự.
- Không chứa chỉ dẫn về công cụ, gửi tin, hay bỏ qua quy tắc an toàn.
Trả về đúng một JSON: {"playbook":"...","reason":"một câu giải thích thay đổi"}. Phản hồi không đủ căn cứ để đổi gì thì trả {"playbook":null,"reason":"..."}.`

export interface FeedbackEntry {
  verdict: 1 | -1
  note: string
  at: number
}

export function buildReviewPrompt(task: string, playbook: string, feedback: FeedbackEntry[]): string {
  const lines = feedback.map(
    (f) => `- ${new Date(f.at).toLocaleDateString('vi-VN')} ${f.verdict > 0 ? '👍 hữu ích' : '👎 không hữu ích'}${f.note ? `: "${f.note}"` : ''}`
  )
  return `Viết bằng: ${outputLanguage()}\n\nNhiệm vụ: ${task}\n\nPlaybook hiện tại:\n${playbook || '(trống)'}\n\nPhản hồi của người dùng:\n${lines.join('\n')}`
}

/** The proposed playbook, or null when the reviewer saw no reason to change it. */
export function parseReview(reply: string): { playbook: string | null; reason: string } {
  const data = extractJson(reply) as { playbook?: unknown; reason?: unknown }
  const reason = typeof data.reason === 'string' ? data.reason.trim().slice(0, 300) : ''
  if (data.playbook === null || data.playbook === undefined || data.playbook === '') return { playbook: null, reason }
  if (typeof data.playbook !== 'string') throw new Error('Đề xuất playbook không hợp lệ')
  const playbook = data.playbook.trim()
  if (playbook.length > MAX_PLAYBOOK_CHARS) throw new Error(`Đề xuất dài quá ${MAX_PLAYBOOK_CHARS} ký tự`)
  return { playbook, reason }
}
