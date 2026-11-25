import { z } from 'zod'
import { tool } from './define'

export const MEMORY_TOOLS = {
  // Hermes' memory tool: add / replace / remove entries of MEMORY.md or USER.md, loaded into every later session
  memory: tool({
    description:
      'Ghi nhớ lâu dài, nạp vào mọi phiên sau. target "user" = USER.md (người dùng: vai trò, sở thích, cách muốn được trả lời); ' +
      'target "memory" = MEMORY.md (môi trường: dịch vụ, tài khoản dùng làm gì, quy ước). action: add (content) | ' +
      'replace (old_text = một đoạn của mục cũ, content = mục mới) | remove (old_text). Mỗi mục ngắn, một sự thật; kho đầy thì gộp hoặc thay mục cũ.',
    schema: z.object({
      action: z.enum(['add', 'replace', 'remove']),
      target: z.enum(['memory', 'user']),
      content: z.string().optional(),
      old_text: z.string().optional()
    }),
    run: (a, { memory }) =>
      a.action === 'add'
        ? memory.add(a.target, a.content ?? '')
        : a.action === 'replace'
          ? memory.replace(a.target, a.old_text ?? '', a.content ?? '')
          : memory.remove(a.target, a.old_text ?? '')
  }),

  search_memory: tool({
    description:
      'Tìm trong lịch sử: các báo cáo của cronjob và các cuộc trò chuyện trước với người dùng (khớp từ, không phân biệt dấu).',
    schema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).optional() }),
    run: (a, { db }) => {
      const hits = db.searchMemory(a.query, a.limit ?? 8)
      if (!hits.length) return 'Không có kết quả.'
      return hits
        .map((h) => `[${h.kind === 'report' ? 'báo cáo' : 'chat'}] ${new Date(h.ts).toLocaleString('vi-VN')} · ${h.title}: ${h.text.replace(/\s+/g, ' ').slice(0, 400)}`)
        .join('\n')
    }
  })
}
