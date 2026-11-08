import type { Db } from '../db'
import type { Llm } from './client'
import { itemLine } from './format'

const SYSTEM = `Bạn soạn nháp câu trả lời thay cho người dùng.
Viết đúng ngôn ngữ và giọng điệu của cuộc trò chuyện, ngắn gọn, tự nhiên như người thật nhắn.
Không bịa thông tin mà cuộc trò chuyện không có; nếu thiếu thông tin, để chỗ trống dạng [...].
Chỉ trả về nội dung tin nhắn, không giải thích.`

/** Drafts a reply to the thread an item belongs to. The draft is never sent from here. */
export async function draftReply(db: Db, llm: Llm, itemId: string, instruction = ''): Promise<string> {
  const item = db.getItem(itemId)
  if (!item) throw new Error('Không tìm thấy mục cần trả lời')
  const thread = db.getThread(item.source, item.threadId, 15)
  const context = (thread.length ? thread : [item]).map((it) => itemLine(it)).join('\n')
  const res = await llm.client.chat.completions.create({
    model: llm.model,
    temperature: 0.4,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `Cuộc trò chuyện "${item.threadTitle}" (${item.source}):\n${context}\n\nCần trả lời mục [${item.id}].${
          instruction ? `\nYêu cầu thêm của người dùng: ${instruction}` : ''
        }`
      }
    ]
  })
  return (res.choices[0]?.message?.content ?? '').trim()
}
