import { t } from './i18n'
import type { AgentStep } from '../main/agent/core/agent_loop'

/** How a tool call reads to the user, in the chat UI and in Telegram. No Node imports: the renderer uses it too. */
const STEP_LABEL: Record<string, string> = {
  manage_jobs: '⏰ Quản lý việc tự động',
  search_memory: '🧠 Tìm trong trí nhớ',
  browser_list_services: '🗂 Xem danh sách dịch vụ',
  browser_snapshot: '👀 Xem trang',
  browser_click: '🖱 Click',
  browser_type: '⌨️ Gõ',
  browser_press: '⌨️ Nhấn phím',
  browser_scroll: '↕️ Cuộn',
  browser_screenshot: '📸 Chụp ảnh bằng chứng',
  browser_navigate: '🌐 Mở địa chỉ',
  browser_back: '↩️ Quay lại',
  browser_read_text: '📖 Đọc nội dung trang',
  skill_run: '⚡ Chạy skill',
  guardrail: '🛡 Chặn theo chính sách sử dụng'
}

/** Text the model wrote before calling tools, shown inside the activity list instead of the answer */
export const NOTE = 'note'

export const describeStep = (s: AgentStep): string => {
  const a = s.args
  if (s.tool === NOTE) return `💭 ${String(a.text).replace(/\s+/g, ' ').slice(0, 120)}`
  // The user's answer to a write the agent asked to make
  if (s.tool === 'approval') return `${a.allow ? t('✅ Đã duyệt') : t('⛔ Bị từ chối')}: ${String(a.label)}${a.service ? ` · ${String(a.service)}` : ''}`
  const detail = [a.ref && `[${String(a.ref)}]`, a.text && `"${String(a.text).slice(0, 40)}"`, a.key, a.direction, a.url, a.query, a.skill && `${String(a.skill)}/${String(a.action)}`]
    .filter(Boolean)
    .join(' ')
  return `${STEP_LABEL[s.tool] ? t(STEP_LABEL[s.tool]) : s.tool}${detail ? ' ' + detail : ''}`
}
