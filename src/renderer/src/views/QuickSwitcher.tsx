import { t } from '../../../main/desktop/i18n'
import { useState } from 'react'
import type { Service } from '../../../main/desktop/recipes'
import { inputClass, ServiceIcon } from '../ui'

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()

export default function QuickSwitcher({
  services,
  onPick,
  onClose
}: {
  services: Service[]
  onPick: (id: string) => void
  onClose: () => void
}): React.ReactNode {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const hits = services.filter((s) => fold(s.name).includes(fold(query)))
  const at = Math.min(index, Math.max(hits.length - 1, 0))

  return (
    <div className="fixed inset-0 z-30 flex justify-center bg-black/40 pt-24" onClick={onClose}>
      <div className="h-fit w-96 space-y-2 rounded-lg bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          aria-label={t('Chuyển nhanh dịch vụ')}
          className={inputClass}
          placeholder={t('Nhập tên dịch vụ…')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') setIndex((at + 1) % Math.max(hits.length, 1))
            if (e.key === 'ArrowUp') setIndex((at - 1 + hits.length) % Math.max(hits.length, 1))
            if (e.key === 'Enter' && hits[at]) onPick(hits[at].id)
          }}
        />
        <div className="max-h-80 overflow-y-auto">
          {hits.map((s, i) => (
            <button
              key={s.id}
              onClick={() => onPick(s.id)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${i === at ? 'bg-indigo-50' : 'hover:bg-slate-100'}`}
            >
              <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} />
              {s.name}
            </button>
          ))}
          {hits.length === 0 && <p className="p-2 text-sm text-slate-400">{t('Không có dịch vụ phù hợp.')}</p>}
        </div>
      </div>
    </div>
  )
}
