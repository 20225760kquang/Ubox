import { t } from '../../../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { Send, SquareStop } from 'lucide-react'
import type { AppSettings } from '../../../../main/desktop/settings'
import { api, onEvent } from '../../api'
import { errorText } from '../../ui/form'

const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif)$/

type Effort = AppSettings['llmEffort']
const EFFORTS: { value: Effort; label: string }[] = [
  { value: '', label: 'Default' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
]

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('FileReader'))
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

/**
 * The message box, laid out like Claude's: pasted images, the text and the send/stop button, with the model and
 * reasoning effort in a row under it. The model is chosen in Settings (the list is long); effort is a setting applied from the next message.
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

  useEffect(() => {
    void api.settings.get.query().then((r) => setS(r.settings))
    // the chat view stays mounted, so follow model changes made in Settings
    return onEvent('settings:changed', setS)
  }, [])

  const save = (patch: Partial<AppSettings>): void => {
    void api.settings.update.mutate({ patch }).then(setS, (e) => onError(errorText(e)))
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
    if (files.length > room) onError(t('Tối đa {n} ảnh mỗi tin', { n: MAX_IMAGES }))
    const ok = files.slice(0, Math.max(room, 0)).filter((f): f is File => {
      if (f && f.size <= MAX_IMAGE_BYTES) return true
      onError(t('Mỗi ảnh tối đa 5 MB'))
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
                <img src={src} alt={t('Ảnh {n}', { n: i + 1 })} className="h-14 w-14 rounded-md object-cover ring-1 ring-slate-200" />
                <button
                  type="button"
                  aria-label={t('Bỏ ảnh {n}', { n: i + 1 })}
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
          aria-label={t('Tin nhắn cho trợ lý')}
          className="block min-h-17 w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3 pb-1 text-sm leading-5 outline-none"
          placeholder={t('Hỏi trợ lý…')}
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
          <span className="flex-1" />
          {/* One spot for both: send while idle (Enter does too), stop while a reply runs */}
          {busy ? (
            <button
              type="button"
              aria-label={t('Dừng')}
              title={t('Dừng')}
              className="flex size-8 items-center justify-center rounded-full bg-slate-900 text-white hover:bg-slate-700"
              onClick={onStop}
            >
              <SquareStop className="size-4" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              aria-label={t('Gửi')}
              title={t('Gửi')}
              disabled={!input.trim() && !images.length}
              className="flex size-8 items-center justify-center rounded-full bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Send className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      {s && (
        <div className="mx-auto flex max-w-3xl items-center justify-end gap-1 px-2 pt-1.5">
          {/* Shown, not editable here: the provider's list is long, so the model is chosen in Settings */}
          <span className="max-w-48 truncate px-2 text-xs text-slate-500" title={t('Model: {model} · đổi trong trang Model của trợ lý', { model: s.llmModel })}>
            {s.llmModel.split('/').pop()}
          </span>
          <Popover label={`Effort: ${EFFORTS.find((x) => x.value === s.llmEffort)?.label ?? 'Default'}`} title="Reasoning effort">
            {(close) => (
              <>
                <div className="px-2 py-1 text-xs text-slate-400">Effort</div>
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
        </div>
      )}
    </form>
  )
}
