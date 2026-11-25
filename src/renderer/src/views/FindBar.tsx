import { t } from '../../../main/desktop/i18n'
import { useEffect, useRef, useState } from 'react'
import type { FoundInPageEvent, WebviewTag } from 'electron'
import { inputClass } from '../ui'

export default function FindBar({ view, onClose }: { view: WebviewTag; onClose: () => void }): React.ReactNode {
  const [text, setText] = useState('')
  const [result, setResult] = useState<{ at: number; total: number } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onFound = (e: Event): void => {
      const r = (e as FoundInPageEvent).result
      if (!r.finalUpdate) return
      setResult({ at: r.activeMatchOrdinal, total: r.matches })
      input.current?.focus() // the search moves focus into the page
    }
    view.addEventListener('found-in-page', onFound)
    return () => {
      view.removeEventListener('found-in-page', onFound)
      view.stopFindInPage('clearSelection')
    }
  }, [view])

  const search = (value: string): void => {
    setText(value)
    setResult(null)
    if (value) view.findInPage(value, { findNext: true })
    else view.stopFindInPage('clearSelection')
  }

  return (
    <div className="absolute top-2 right-4 z-20 flex w-80 items-center gap-2 rounded-lg bg-white p-2 shadow-lg ring-1 ring-slate-200">
      <input
        ref={input}
        autoFocus
        aria-label={t('Tìm trong trang')}
        className={inputClass}
        placeholder={t('Tìm trong trang…')}
        value={text}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          if (e.key === 'Enter' && text) view.findInPage(text, { forward: !e.shiftKey })
        }}
      />
      <span className="shrink-0 text-xs text-slate-500">{result ? `${result.at}/${result.total}` : ''}</span>
      <button aria-label={t('Đóng tìm kiếm')} className="px-1 text-slate-500" onClick={onClose}>
        ✕
      </button>
    </div>
  )
}
