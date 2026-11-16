import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage, Conversation } from '../../../main/db'
import type { PendingAction } from '../../../main/ai/pending'
import type { AgentStep } from '../../../main/ai/assistant'
import { Button, inputClass, SOURCE_LABEL, timeAgo } from '../ui'

const SUGGESTIONS = [
  'Tin nào cần tôi trả lời sớm?',
  'Tóm tắt các tin chưa đọc hôm nay',
  'Mở Facebook và cho tôi biết trên màn hình đang có gì'
]

const STEP_LABEL: Record<string, string> = {
  list_unread: '📥 Xem tin chưa đọc',
  search_items: '🔎 Tìm trong hộp thư',
  get_thread: '💬 Đọc cuộc trò chuyện',
  draft_reply: '✍️ Soạn nháp',
  send_message: '📤 Tạo yêu cầu gửi',
  manage_jobs: '⏰ Quản lý việc tự động',
  search_memory: '🧠 Tìm trong trí nhớ',
  browser_list_services: '🗂 Xem danh sách dịch vụ',
  browser_snapshot: '👀 Xem trang',
  browser_click: '🖱 Click',
  browser_type: '⌨️ Gõ',
  browser_press: '⌨️ Nhấn phím',
  browser_scroll: '↕️ Cuộn',
  browser_navigate: '🌐 Mở địa chỉ',
  browser_back: '↩️ Quay lại',
  browser_read_text: '📖 Đọc nội dung trang'
}

export const describeStep = (s: AgentStep): string => {
  const a = s.args
  const detail = [a.ref && `[${a.ref}]`, a.text && `"${String(a.text).slice(0, 40)}"`, a.key, a.direction, a.url, a.query]
    .filter(Boolean)
    .join(' ')
  return `${STEP_LABEL[s.tool] ?? s.tool}${detail ? ' ' + detail : ''}`
}

export default function Assistant({ onOpenSettings }: { onOpenSettings: () => void }): React.ReactNode {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<PendingAction[]>([])
  const [error, setError] = useState<string | null>(null)
  const [steps, setSteps] = useState<AgentStep[]>([])
  const bottom = useRef<HTMLDivElement>(null)

  const reloadList = useCallback(() => void window.api.chat.list().then(setConversations), [])

  useEffect(() => {
    reloadList()
    void window.api.actions.list().then(setActions)
    const offs = [
      window.api.actions.onChanged(setActions),
      window.api.chat.onStep((s) => setSteps((prev) => [...prev, s]))
    ]
    return () => offs.forEach((off) => off())
  }, [reloadList])

  useEffect(() => {
    // braces matter: Chromium's scrollIntoView now returns a Promise, which React would call as a cleanup
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy, steps])

  const open = async (id: string | null): Promise<void> => {
    setCurrent(id)
    setError(null)
    setMessages(id ? await window.api.chat.get(id) : [])
  }

  const ask = async (text: string): Promise<void> => {
    if (!text.trim() || busy) return
    setMessages((m) => [...m, { role: 'user', content: text.trim(), ts: Date.now() }])
    setInput('')
    setBusy(true)
    setSteps([])
    setError(null)
    try {
      const { conversationId } = await window.api.chat.send(current, text.trim())
      setCurrent(conversationId)
      setMessages(await window.api.chat.get(conversationId))
    } catch (e) {
      setError(/abort/i.test(String(e)) ? 'Đã dừng theo yêu cầu.' : String(e))
    } finally {
      setBusy(false)
      reloadList()
    }
  }

  const remove = async (id: string): Promise<void> => {
    await window.api.chat.remove(id)
    if (id === current) await open(null)
    reloadList()
  }

  const decide = async (a: PendingAction, approve: boolean): Promise<void> => {
    setError(null)
    try {
      await (approve ? window.api.actions.approve(a.id) : window.api.actions.reject(a.id))
    } catch (e) {
      setError(String(e))
    }
  }

  return (
    <div className="flex h-full">
      <nav className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="p-3">
          <Button className="w-full" onClick={() => void open(null)}>
            + Cuộc trò chuyện mới
          </Button>
        </div>
        <ul className="flex-1 overflow-y-auto px-2 pb-2">
          {conversations.map((c) => (
            <li key={c.id} className="group flex items-center">
              <button
                onClick={() => void open(c.id)}
                className={`min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-sm ${
                  c.id === current ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="truncate">{c.title}</div>
                <div className="text-xs text-slate-400">{timeAgo(c.updatedAt)}</div>
              </button>
              <button
                aria-label="Xoá cuộc trò chuyện"
                className="px-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-red-500 focus:opacity-100"
                onClick={() => void remove(c.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {messages.length === 0 && (
            <div className="mx-auto mt-16 max-w-md text-center">
              <h2 className="text-lg font-semibold">Trợ lý Ubox</h2>
              <p className="mt-1 text-sm text-slate-500">
                Hỏi về tin nhắn, mail, thông báo, hoặc nhờ trợ lý thao tác trực tiếp trên các dịch vụ bạn đã thêm. Bản demo
                chưa có lớp kiểm duyệt: trợ lý làm đúng những gì bạn yêu cầu, kể cả gửi tin trên trang.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <Button key={s} variant="secondary" onClick={() => void ask(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((t, i) => (
            <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : ''}`}>
              <div
                className={`max-w-[80%] rounded-lg px-4 py-2 text-sm whitespace-pre-wrap ${
                  t.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-white ring-1 ring-slate-200'
                }`}
              >
                {t.content}
              </div>
            </div>
          ))}
          {busy && (
            <div className="space-y-1 rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
              {steps.map((s, i) => (
                <div key={i} className="truncate text-slate-600">
                  {describeStep(s)}
                </div>
              ))}
              <div className="flex items-center gap-3 text-slate-400">
                <span className="flex-1">{steps.length ? 'Đang thực hiện…' : 'Đang suy nghĩ…'}</span>
                <Button variant="danger" onClick={() => void window.api.chat.stop()}>
                  Dừng
                </Button>
              </div>
            </div>
          )}
          <div ref={bottom} />
        </div>
        {error && (
          <div className="px-6 pb-2 text-sm text-red-600">
            {error}{' '}
            {/API key|model|nhà cung cấp/i.test(error) && (
              <button className="underline" onClick={onOpenSettings}>
                Mở Cài đặt
              </button>
            )}
          </div>
        )}
        <form
          className="flex gap-2 border-t border-slate-200 bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault()
            void ask(input)
          }}
        >
          <input
            className={inputClass}
            placeholder="Hỏi trợ lý…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <Button type="submit" disabled={busy || !input.trim()}>
            Gửi
          </Button>
        </form>
      </section>

      {actions.length > 0 && (
        <aside className="w-80 shrink-0 space-y-3 overflow-y-auto border-l border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold">Chờ bạn duyệt</h3>
          {actions.map((a) => (
            <div key={a.id} className="rounded-lg p-3 text-sm ring-1 ring-amber-300">
              <div className="text-xs text-slate-500">
                Gửi tới {a.threadTitle} · {SOURCE_LABEL[a.source]}
              </div>
              <p className="mt-1 whitespace-pre-wrap">{a.text}</p>
              <div className="mt-2 flex justify-end gap-2">
                <Button variant="danger" onClick={() => void decide(a, false)}>
                  Huỷ
                </Button>
                <Button onClick={() => void decide(a, true)}>Duyệt & gửi</Button>
              </div>
            </div>
          ))}
        </aside>
      )}
    </div>
  )
}
