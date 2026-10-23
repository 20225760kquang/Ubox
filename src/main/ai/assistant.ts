import type OpenAI from 'openai'
import { runTool, toolSpecs, type ToolContext } from './tools'

const MAX_STEPS = 6

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

const system = (): string => `Bạn là trợ lý quản lý tin nhắn và thông báo của người dùng (Telegram, Facebook, Instagram, Threads, LinkedIn).
Thời điểm hiện tại: ${new Date().toLocaleString('vi-VN')}.
- Dùng tool để tra cứu hộp thư; đừng đoán nội dung tin nhắn.
- Khi trích dẫn mục, nêu người gửi, cuộc trò chuyện và thời gian.
- Gửi tin chỉ qua tool send_message, và luôn nói rõ tin đang chờ người dùng duyệt.
- Không xuất hàng loạt dữ liệu; trả lời ngắn gọn bằng tiếng Việt.`

/** Runs one user turn with tool calling and returns the assistant's final reply. */
export async function runAssistant(history: ChatTurn[], ctx: ToolContext): Promise<string> {
  const { client, model } = ctx.llm
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: system() },
    ...history.slice(-20)
  ]
  const tools = toolSpecs()

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await client.chat.completions.create({ model, messages, tools, temperature: 0.2 })
    const msg = res.choices[0]?.message
    if (!msg) return 'Model không trả về phản hồi.'
    const calls = msg.tool_calls?.filter((c) => c.type === 'function') ?? []
    if (!calls.length) return msg.content ?? ''

    messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls })
    for (const call of calls) {
      const result = await runTool(call.function.name, call.function.arguments, ctx)
      messages.push({ role: 'tool', tool_call_id: call.id, content: result })
    }
  }
  return 'Đã dừng sau quá nhiều bước gọi tool. Hãy thử hỏi cụ thể hơn.'
}
