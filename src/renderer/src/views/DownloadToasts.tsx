import { useEffect, useRef, useState } from 'react'
import type { Download } from '../../../main/desktop/downloads'
import { t } from '../../../main/desktop/i18n'
import { Icon } from '../ui'
import { api, onEvent } from '../api'

const SHOW_MS = 10_000

/**
 * "Download complete" cards like Rambox's, top right under the bar: the file a service just saved, with buttons to
 * open it or its folder. Replaces the old Downloads page; where files go is set in Settings.
 */
export function DownloadToasts(): React.ReactNode {
  const [toasts, setToasts] = useState<Download[]>([])
  const seen = useRef(new Map<string, Download['state']>())

  useEffect(
    () =>
      onEvent('downloads:changed', (list) => {
        const ended = list.filter((d) => (d.state === 'completed' || d.state === 'interrupted') && seen.current.get(d.id) !== d.state)
        for (const d of list) seen.current.set(d.id, d.state)
        if (!ended.length) return
        setToasts((cur) => [...cur.filter((x) => !ended.some((d) => d.id === x.id)), ...ended].slice(-3))
        for (const d of ended) setTimeout(() => setToasts((cur) => cur.filter((x) => x.id !== d.id)), SHOW_MS)
      }),
    []
  )

  const close = (id: string): void => setToasts((cur) => cur.filter((x) => x.id !== id))

  return (
    <div className="pointer-events-none fixed top-14 right-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((d) => {
        const ok = d.state === 'completed'
        return (
          <div key={d.id} role="status" className="pointer-events-auto rounded-xl bg-white p-3 shadow-lg ring-1 ring-slate-200">
            <div className="flex items-start gap-2.5">
              <Icon name={ok ? 'check' : 'close'} className={`mt-0.5 size-5 shrink-0 ${ok ? 'text-green-600' : 'text-red-600'}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{ok ? t('Tải xuống hoàn tất') : t('Tải xuống thất bại')}</div>
                <div className="truncate text-sm text-slate-600" title={d.filename}>
                  {d.filename}
                </div>
                {d.service && <div className="text-xs text-slate-500">{d.service}</div>}
              </div>
              <button aria-label={t('Đóng')} onClick={() => close(d.id)} className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <Icon name="close" className="size-4" />
              </button>
            </div>
            {ok && (
              <div className="mt-2.5 flex gap-2 pl-7">
                <button
                  onClick={() => void api.downloads.open.mutate(d.id).then(() => close(d.id))}
                  className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  {t('Mở tệp')}
                </button>
                <button
                  onClick={() => void api.downloads.show.mutate(d.id).then(() => close(d.id))}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  {t('Mở thư mục')}
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
