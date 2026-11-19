import { outputLanguage } from '../i18n'
import type { Db } from '../db'
import type { Item, Priority } from '../connectors/types'
import { extractJson, type Llm } from './client'
import { itemLine } from './format'

const PRIORITIES: Priority[] = ['urgent', 'needs_reply', 'fyi', 'noise']

const SYSTEM = `Bạn là trợ lý phân loại thông báo cho một người dùng.
Với mỗi mục (tin nhắn hoặc thông báo mạng xã hội), hãy chọn:
- priority: "urgent" (cần xử lý ngay: hạn chót gần, sự cố, người quan trọng hỏi gấp),
  "needs_reply" (có người đang chờ người dùng trả lời, nhưng không gấp),
  "fyi" (thông tin nên biết, không cần trả lời),
  "noise" (quảng cáo, tin tự động, lượt thích, gợi ý kết bạn).
- needs_reply: true nếu có người đang chờ phản hồi trực tiếp từ người dùng.
- reason: một câu ngắn giải thích, bằng ngôn ngữ được yêu cầu.
Chỉ trả về JSON dạng {"results":[{"ref":"1","priority":"...","needs_reply":true,"reason":"..."}]}.`

export interface Classification {
  id: string
  priority: Priority
  needsReply: boolean
  reason: string
}

export function buildClassifyPrompt(items: Item[]): string {
  return items.map((it, i) => itemLine(it, String(i + 1))).join('\n')
}

/** Maps the model's numbered refs back to item ids, dropping anything malformed. */
export function parseClassification(text: string, items: Item[]): Classification[] {
  const data = extractJson(text) as { results?: unknown }
  if (!Array.isArray(data.results)) return []
  const out: Classification[] = []
  for (const r of data.results as Record<string, unknown>[]) {
    const item = items[Number(r.ref) - 1]
    const priority = r.priority as Priority
    if (!item || !PRIORITIES.includes(priority)) continue
    out.push({
      id: item.id,
      priority,
      needsReply: r.needs_reply === true || priority === 'needs_reply',
      reason: typeof r.reason === 'string' ? r.reason.slice(0, 300) : ''
    })
  }
  return out
}

/** Classifies up to `batch` unclassified items. Returns how many were updated. */
export async function classifyPending(db: Db, llm: Llm, batch = 20, profile = ''): Promise<number> {
  const items = db.unclassified(batch)
  if (!items.length) return 0
  const res = await llm.client.chat.completions.create({
    model: llm.model,
    temperature: 0,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `Viết reason bằng: ${outputLanguage()}\n\n` + (profile ? `Hồ sơ người dùng (giúp đánh giá điều gì quan trọng với họ):\n${profile}\n\nCác mục cần phân loại:\n` : '') + buildClassifyPrompt(items)
      }
    ]
  })
  const results = parseClassification(res.choices[0]?.message?.content ?? '', items)
  for (const r of results) db.setClassification(r.id, r.priority, r.reason, r.needsReply)
  return results.length
}
