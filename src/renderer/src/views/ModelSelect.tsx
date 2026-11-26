import { t } from '../../../main/desktop/i18n'
import { useEffect, useId, useRef, useState } from 'react'
import { inputClass } from '../ui'

/**
 * A searchable dropdown over every model the provider's API lists, that still accepts a typed model id
 * (a new model, or when the list cannot load). Arrow keys move, Enter picks, Escape closes.
 */
export function ModelSelect({ value, models, onChange }: { value: string; models: string[]; onChange: (model: string) => void }): React.ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const list = useRef<HTMLUListElement>(null)

  const q = query.trim().toLowerCase()
  const shown = q ? models.filter((m) => m.toLowerCase().includes(q)) : models

  // The list may arrive after the field was focused: then start on the current model
  useEffect(() => {
    if (!query) setActive(Math.max(0, models.indexOf(value)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models])

  useEffect(() => {
    // keep the highlighted option in view while moving with the arrow keys
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, open, models])

  const pick = (m: string): void => {
    onChange(m)
    setOpen(false)
  }

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        className={inputClass}
        value={value}
        placeholder={t('Tìm hoặc gõ tên model')}
        onFocus={() => {
          // Opening shows the whole list with the current model highlighted; typing narrows it
          setQuery('')
          setActive(Math.max(0, models.indexOf(value)))
          setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value)
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            setActive((i) => Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), Math.max(shown.length - 1, 0)))
          } else if (e.key === 'Enter' && open && shown[active]) {
            e.preventDefault()
            pick(shown[active])
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1 rounded-lg bg-white shadow-lg ring-1 ring-slate-200">
          <ul ref={list} id={listId} role="listbox" className="max-h-72 overflow-y-auto p-1">
            {shown.map((m, i) => (
              <li
                key={m}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={m === value}
                // mousedown, not click: the input's blur would close the list before a click lands
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(m)
                }}
                onMouseMove={() => setActive(i)}
                className={`cursor-pointer truncate rounded px-2 py-1 text-sm ${i === active ? 'bg-slate-100' : ''} ${m === value ? 'font-semibold text-indigo-700' : ''}`}
              >
                {m}
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-400">
            {models.length
              ? `${shown.length}/${models.length} model${shown.length ? '' : ` · ${t('Enter để dùng tên đã gõ')}`}`
              : t('Chưa tải được danh sách model · vẫn có thể gõ tên model')}
          </div>
        </div>
      )}
    </div>
  )
}
