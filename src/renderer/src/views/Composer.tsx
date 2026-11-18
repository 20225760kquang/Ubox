import { useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../../main/settings'

const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif)$/

type Effort = AppSettings['llmEffort']
const EFFORTS: { value: Effort; label: string }[] = [
  { value: '', label: 'Mặc định' },
  { value: 'low', label: 'Thấp' },
  { value: 'medium', label: 'Trung bình' },
  { value: 'high', label: 'Cao' }
]

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })

/** A small menu that opens above its button and closes on Escape or a click elsewhere. */
function Popover({ label, title, children }: { label: string; title: string; children: (close: () => void) => React.ReactNode }): React.ReactNode {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        title={title}
        aria-expanded={open}
        className="max-w-48 truncate rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      {open && (
        <div className="absolute right-0 bottom-full z-20 mb-1 w-72 rounded-lg bg-white p-1 text-sm shadow-lg ring-1 ring-slate-200">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

function ModelPicker({ provider, model, onPick }: { provider: string; model: string; onPick: (m: string) => void }): React.ReactNode {
  const [models, setModels] = useState<string[] | null>(null)
  const [query, setQuery] = useState('')
  const load = (): void => {
    if (models === null) void window.api.ai.models(provider).then(setModels, () => setModels([]))
  }
  const q = query.trim().toLowerCase()
  const shown = (models ?? []).filter((m) => m.toLowerCase().includes(q)).slice(0, 60)
  return (
    <div onMouseEnter={load} onFocus={load}>
      <Popover label={model.split('/').pop() || 'Chọn model'} title={`Model: ${model}`}>
        {(close) => (
          <>
            <input
              autoFocus
              className="mb-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-indigo-500"
              placeholder="Lọc hoặc gõ tên model, Enter để chọn"
              value={query}
              onFocus={load}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && query.trim()) {
                  e.preventDefault()
                  onPick(shown.length === 1 ? shown[0] : query.trim())
                  close()
                }
              }}
            />
            <ul className="max-h-64 overflow-y-auto">
              {models === null && <li className="px-2 py-1 text-xs text-slate-400">Đang tải danh sách…</li>}
              {models !== null && !shown.length && <li className="px-2 py-1 text-xs text-slate-400">Không có model khớp; Enter để dùng tên đã gõ</li>}
              {shown.map((m) => (
                <li key={m}>
                  <button
                    type="button"
                    className={`w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-slate-100 ${m === model ? 'font-semibold text-indigo-700' : ''}`}
                    onClick={() => {
                      onPick(m)
                      close()
                    }}
                  >
                    {m}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Popover>
    </div>
  )
}

/**
 * The message box, laid out like Claude's: pasted images, the text, then one row with the model, the reasoning
 * effort and the send/stop button. Model and effort are app settings, so a change applies from the next message.
 */
export function Composer({
  busy,
  onSend,
  onStop,
  onError
}: {
  busy: boolean
  onSend: (text: string, images: string[]) => void
  onStop: () => void
  onError: (message: string) => void
}): React.ReactNode {
  const [input, setInput] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [s, setS] = useState<AppSettings | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useEffect(() => void window.api.settings.get().then((r) => setS(r.settings)), [])

  const save = (patch: Partial<AppSettings>): void => {
    void window.api.settings.update(patch).then(setS, (e) => onError(String(e)))
  }

  const resize = (): void => {
    const el = textarea.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden'
  }

  const submit = (): void => {
    if (busy || (!input.trim() && !images.length)) return
    onSend(input.trim(), images)
    setInput('')
    setImages([])
    requestAnimationFrame(resize)
  }

  const paste = async (e: React.ClipboardEvent): Promise<void> => {
    const files = [...e.clipboardData.items].filter((i) => i.kind === 'file' && IMAGE_TYPES.test(i.type)).map((i) => i.getAsFile())
    if (!files.length) return
    e.preventDefault()
    const room = MAX_IMAGES - images.length
    if (files.length > room) onError(`Tối đa ${MAX_IMAGES} ảnh mỗi tin`)
    const ok = files.slice(0, Math.max(room, 0)).filter((f): f is File => {
      if (f && f.size <= MAX_IMAGE_BYTES) return true
      onError('Mỗi ảnh tối đa 5 MB')
      return false
    })
    const urls = await Promise.all(ok.map(readAsDataUrl))
    setImages((prev) => [...prev, ...urls].slice(0, MAX_IMAGES))
  }

  return (
    <form
      className="px-4 pt-2 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500">
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {images.map((src, i) => (
              <div key={i} className="group relative">
                <img src={src} alt={`Ảnh ${i + 1}`} className="h-14 w-14 rounded-md object-cover ring-1 ring-slate-200" />
                <button
                  type="button"
                  aria-label={`Bỏ ảnh ${i + 1}`}
                  className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-slate-700 text-xs leading-5 text-white"
                  onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={textarea}
          rows={1}
          aria-label="Tin nhắn cho trợ lý"
          className="block w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3 pb-1 text-sm leading-5 outline-none"
          placeholder="Hỏi trợ lý…"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            resize()
          }}
          onPaste={(e) => void paste(e)}
          onKeyDown={(e) => {
            // isComposing: Enter that confirms a word in a Vietnamese input method must not send the message
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <span className="flex-1 px-2 text-xs text-slate-400">Enter để gửi · Shift+Enter xuống dòng · Ctrl+V dán ảnh</span>
          {s && (
            <>
              <ModelPicker provider={s.llmProvider} model={s.llmModel} onPick={(m) => save({ llmModel: m })} />
              <Popover label={EFFORTS.find((x) => x.value === s.llmEffort)?.label ?? 'Mặc định'} title="Mức suy luận (reasoning effort)">
                {(close) => (
                  <>
                    <div className="px-2 py-1 text-xs text-slate-400">Mức suy luận</div>
                    {EFFORTS.map((x) => (
                      <button
                        key={x.value}
                        type="button"
                        className={`w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-100 ${x.value === s.llmEffort ? 'font-semibold text-indigo-700' : ''}`}
                        onClick={() => {
                          save({ llmEffort: x.value })
                          close()
                        }}
                      >
                        {x.label}
                      </button>
                    ))}
                  </>
                )}
              </Popover>
            </>
          )}
          {busy ? (
            <button type="button" className="rounded-lg px-3 py-1.5 text-sm font-medium text-red-600 ring-1 ring-red-200 hover:bg-red-50" onClick={onStop}>
              Dừng
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Gửi"
              disabled={!input.trim() && !images.length}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Gửi
            </button>
          )}
        </div>
      </div>
    </form>
  )
}
