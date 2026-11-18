import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage, Conversation } from '../../../main/db'
import type { PendingAction } from '../../../main/ai/pending'
import type { AgentStep } from '../../../main/ai/assistant'
import { Button, inputClass, SOURCE_LABEL, timeAgo } from '../ui'
import { Markdown } from './Markdown'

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

/** Text the model wrote before calling tools, shown inside the activity list instead of the answer */
const NOTE = 'note'

export const describeStep = (s: AgentStep): string => {
  const a = s.args
  if (s.tool === NOTE) return `💭 ${String(a.text).replace(/\s+/g, ' ').slice(0, 120)}`
  const detail = [a.ref && `[${a.ref}]`, a.text && `"${String(a.text).slice(0, 40)}"`, a.key, a.direction, a.url, a.query]
    .filter(Boolean)
    .join(' ')
  return `${STEP_LABEL[s.tool] ?? s.tool}${detail ? ' ' + detail : ''}`
}

/**
 * The turn's tool calls as one quiet, collapsed row (Hermes WebUI's "Activity" disclosure): the answer stays the
 * main thing to read, and the steps are one click away.
 */
function Activity({ steps, live }: { steps: AgentStep[]; live: boolean }): React.ReactNode {
  const tools = steps.filter((s) => s.tool !== NOTE).length
  if (!steps.length && !live) return null
  if (!steps.length) return <div className="mb-2 animate-pulse text-xs text-slate-400">Đang suy nghĩ…</div>
  const last = steps[steps.length - 1]
  return (
    <details className="group/act mb-2 text-xs text-slate-500">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none hover:text-slate-700">
        <span className="transition-transform group-open/act:rotate-90">▸</span>
        <span className="truncate">
          Hoạt động: {tools} bước{live ? ` · ${describeStep(last)}` : ''}
        </span>
      </summary>
      <ul className="mt-1.5 space-y-0.5 border-l-2 border-slate-200 pl-3">
        {steps.map((s, i) => (
          <li key={i} className="truncate">
            {describeStep(s)}
          </li>
        ))}
      </ul>
    </details>
  )
}

function CopyButton({ text }: { text: string }): React.ReactNode {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="mt-1 text-xs text-slate-400 opacity-0 group-hover:opacity-100 hover:text-slate-700 focus:opacity-100"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }
    >
      {copied ? 'Đã sao chép' : 'Sao chép'}
    </button>
  )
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
  const [draft, setDraft] = useState('')
  const draftRef = useRef('')
  const scroller = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  /** Follow new text only while the user is at the bottom; reading further up while it streams stays put */
  const stick = useRef(true)

  const reloadList = useCallback(() => void window.api.chat.list().then(setConversations), [])

  useEffect(() => {
    reloadList()
    void window.api.actions.list().then(setActions)
    const offs = [
      window.api.actions.onChanged(setActions),
      window.api.chat.onStep((s) => setSteps((prev) => [...prev, s])),
      window.api.chat.onDelta(({ text, fresh }) => {
        if (fresh) {
          // A new model call: what it wrote before calling tools was a preamble, not the answer
          const note = draftRef.current.trim()
          if (note) setSteps((prev) => [...prev, { tool: NOTE, args: { text: note } }])
          draftRef.current = ''
        } else draftRef.current += text
        setDraft(draftRef.current)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [reloadList])

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, busy, steps, draft])

  const resetDraft = (): void => {
    draftRef.current = ''
    setDraft('')
    setSteps([])
  }

  const open = async (id: string | null): Promise<void> => {
    setCurrent(id)
    setError(null)
    stick.current = true
    setMessages(id ? await window.api.chat.get(id) : [])
  }

  const resize = (): void => {
    const el = textarea.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden'
  }

  const ask = async (text: string): Promise<void> => {
    if (!text.trim() || busy) return
    setMessages((m) => [...m, { role: 'user', content: text.trim(), ts: Date.now() }])
    setInput('')
    requestAnimationFrame(resize)
    setBusy(true)
    resetDraft()
    setError(null)
    stick.current = true
    try {
      const { conversationId } = await window.api.chat.send(current, text.trim())
      setCurrent(conversationId)
      setMessages(await window.api.chat.get(conversationId))
    } catch (e) {
      setError(/abort/i.test(String(e)) ? 'Đã dừng theo yêu cầu.' : String(e))
    } finally {
      resetDraft()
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
        <div
          ref={scroller}
          className="flex-1 overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
        >
          <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
          {messages.length === 0 && !busy && (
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
          {messages.map((t, i) =>
            t.role === 'user' ? (
              <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl bg-indigo-600 px-4 py-2 text-sm whitespace-pre-wrap text-white">
                {t.content}
              </div>
            ) : (
              <div key={i} className="group">
                <Activity steps={t.steps ?? []} live={false} />
                <Markdown text={t.content} done />
                <CopyButton text={t.content} />
              </div>
            )
          )}
          {busy && (
            <div>
              {(steps.length > 0 || !draft) && <Activity steps={steps} live />}
              {draft && <Markdown text={draft} done={false} className="md-live" />}
            </div>
          )}
          </div>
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
          className="border-t border-slate-200 bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault()
            void ask(input)
          }}
        >
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <textarea
              ref={textarea}
              rows={1}
              className={`${inputClass} resize-none overflow-y-hidden py-2 leading-5`}
              placeholder="Hỏi trợ lý… (Enter để gửi, Shift+Enter xuống dòng)"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                resize()
              }}
              onKeyDown={(e) => {
                // isComposing: Enter that confirms a word in a Vietnamese input method must not send the message
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void ask(input)
                }
              }}
            />
            {busy ? (
              <Button type="button" variant="danger" className="py-2" onClick={() => void window.api.chat.stop()}>
                Dừng
              </Button>
            ) : (
              <Button type="submit" className="py-2" disabled={!input.trim()}>
                Gửi
              </Button>
            )}
          </div>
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
