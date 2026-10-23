import { useEffect, useRef, useState } from 'react'
import type { ChatTurn } from '../../../main/ai/assistant'
import type { PendingAction } from '../../../main/ai/pending'
import { Button, inputClass, SOURCE_LABEL } from '../ui'

const SUGGESTIONS = ['Tin nào cần tôi trả lời sớm?', 'Tóm tắt các tin chưa đọc hôm nay', 'Tìm tin nhắn có chữ "họp"']

export default function Assistant(): React.ReactNode {
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<PendingAction[]>([])
  const [error, setError] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.api.actions.list().then(setActions)
    return window.api.actions.onChanged(setActions)
  }, [])

  useEffect(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), [turns, busy])

  const ask = async (text: string): Promise<void> => {
    if (!text.trim() || busy) return
    const history: ChatTurn[] = [...turns, { role: 'user', content: text.trim() }]
    setTurns(history)
    setInput('')
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.ai.chat(history)
      setTurns([...history, { role: 'assistant', content: reply }])
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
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
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {turns.length === 0 && (
            <div className="mx-auto mt-16 max-w-md text-center">
              <h2 className="text-lg font-semibold">Trợ lý hộp thư</h2>
              <p className="mt-1 text-sm text-slate-500">
                Hỏi về tin nhắn, thông báo của bạn. Trợ lý chỉ đọc dữ liệu trong app; mọi tin gửi đi đều cần bạn duyệt.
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
          {turns.map((t, i) => (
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
          {busy && <div className="text-sm text-slate-400">Đang suy nghĩ…</div>}
          <div ref={bottom} />
        </div>
        {error && <div className="px-6 pb-2 text-sm text-red-600">{error}</div>}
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
