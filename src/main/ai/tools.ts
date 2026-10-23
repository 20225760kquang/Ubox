import { z } from 'zod'
import type OpenAI from 'openai'
import type { Db } from '../db'
import type { Registry } from '../connectors/registry'
import type { Item } from '../connectors/types'
import type { PendingStore } from './pending'
import type { Llm } from './client'
import { draftReply } from './draft'
import { itemLine } from './format'

export interface ToolContext {
  db: Db
  registry: Registry
  pending: PendingStore
  llm: Llm
}

const SOURCES = ['telegram', 'facebook', 'instagram', 'threads', 'linkedin'] as const
const PRIORITY = ['urgent', 'needs_reply', 'fyi', 'noise'] as const

interface ToolDef<S extends z.ZodType> {
  description: string
  schema: S
  run(args: z.infer<S>, ctx: ToolContext): Promise<string> | string
}

const tool = <S extends z.ZodType>(d: ToolDef<S>): ToolDef<S> => d

const lines = (items: Item[]): string =>
  items.length ? items.map((it) => itemLine(it)).join('\n') : 'Không có kết quả.'

/**
 * Tools only see the local inbox and are capped at 100 rows per call (see MAX_ROWS),
 * so the assistant cannot be used to crawl a platform. The only write is `send_message`,
 * which creates a pending action for the user to approve.
 */
export const TOOLS = {
  list_unread: tool({
    description: 'Liệt kê các mục chưa đọc mới nhất, có thể lọc theo nguồn hoặc mức ưu tiên.',
    schema: z.object({
      source: z.enum(SOURCES).optional(),
      priority: z.enum(PRIORITY).optional(),
      limit: z.number().int().min(1).max(100).optional()
    }),
    run: (a, { db }) => lines(db.listItems({ ...a, unreadOnly: true, limit: a.limit ?? 30 }))
  }),

  search_items: tool({
    description:
      'Tìm tin nhắn/thông báo theo từ khoá (khớp từ, không phân biệt dấu). Dùng từ đơn người dùng hay gõ, ví dụ "họp", "hợp đồng".',
    schema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(100).optional() }),
    run: (a, { db }) => lines(db.search(a.query, a.limit ?? 20))
  }),

  get_thread: tool({
    description: 'Đọc các tin gần nhất của cuộc trò chuyện chứa một mục (theo id mục).',
    schema: z.object({ item_id: z.string(), limit: z.number().int().min(1).max(50).optional() }),
    run: (a, { db }) => {
      const it = db.getItem(a.item_id)
      if (!it) return 'Không tìm thấy mục.'
      return `Cuộc trò chuyện "${it.threadTitle}" (${it.source}, thread_id=${it.threadId}):\n${lines(
        db.getThread(it.source, it.threadId, a.limit ?? 20)
      )}`
    }
  }),

  draft_reply: tool({
    description: 'Soạn nháp câu trả lời cho cuộc trò chuyện chứa mục này. Chỉ trả về bản nháp, không gửi.',
    schema: z.object({ item_id: z.string(), instruction: z.string().optional() }),
    run: async (a, { db, llm }) => draftReply(db, llm, a.item_id, a.instruction)
  }),

  send_message: tool({
    description:
      'Đề xuất gửi tin nhắn vào cuộc trò chuyện chứa mục này. Tin KHÔNG được gửi ngay: người dùng phải bấm Duyệt. Chỉ hỗ trợ Telegram.',
    schema: z.object({ item_id: z.string(), text: z.string().min(1) }),
    run: (a, { db, registry, pending }) => {
      const it = db.getItem(a.item_id)
      if (!it) return 'Không tìm thấy mục.'
      if (!registry.canSend(it.source))
        return `Không thể gửi tự động qua ${it.source}. Hãy đưa bản nháp cho người dùng tự gửi trong ứng dụng.`
      const action = pending.add({ source: it.source, threadId: it.threadId, threadTitle: it.threadTitle, text: a.text })
      return `Đã tạo yêu cầu gửi (id ${action.id}) tới "${it.threadTitle}". Đang chờ người dùng duyệt; chưa gửi.`
    }
  })
}

export type ToolName = keyof typeof TOOLS

export function toolSpecs(): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return Object.entries(TOOLS).map(([name, t]) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>
    return { type: 'function', function: { name, description: t.description, parameters } }
  })
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<string> {
  const t = TOOLS[name as ToolName] as ToolDef<z.ZodType> | undefined
  if (!t) return `Tool không tồn tại: ${name}`
  let parsed: unknown
  try {
    parsed = JSON.parse(rawArgs || '{}')
  } catch {
    return 'Tham số không phải JSON hợp lệ.'
  }
  const args = t.schema.safeParse(parsed)
  if (!args.success) return `Tham số không hợp lệ: ${args.error.message}`
  try {
    return await t.run(args.data, ctx)
  } catch (err) {
    return `Lỗi: ${err instanceof Error ? err.message : String(err)}`
  }
}
