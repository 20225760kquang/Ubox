import { useEffect, useRef } from 'react'
import { t } from '../../../main/i18n'
import { serviceUrl, type Service } from '../../../main/recipes'
import { Icon } from '../ui'

function Switch({ icon, label, on, onChange }: { icon: 'power' | 'volume' | 'bell'; label: string; on: boolean; onChange: (on: boolean) => void }): React.ReactNode {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
    >
      <Icon name={icon} className="size-4 text-slate-500" />
      <span className="flex-1 text-left">{label}</span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-indigo-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left] ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

/**
 * Right-click menu of a service in the rail (Rambox's quick panel): wake or hibernate it, sound, notifications,
 * open its settings, or remove it without going to the Services page.
 */
export function ServiceMenu({
  service,
  at,
  awake,
  onAwake,
  onSettings,
  onChanged,
  onClose
}: {
  service: Service
  at: { x: number; y: number }
  awake: boolean
  onAwake: (awake: boolean) => void
  onSettings: () => void
  /** Reload the services after a change made here */
  onChanged: () => void
  onClose: () => void
}): React.ReactNode {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    box.current?.focus()
    const onDown = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const setOption = (patch: Partial<Service['options']>): void => void window.api.services.update(service.id, { options: patch }).then(onChanged)
  let host = ''
  try {
    host = new URL(serviceUrl(service)).host
  } catch {
    // a custom service always has a URL; keep the menu working if it does not
  }

  return (
    <div
      ref={box}
      role="menu"
      tabIndex={-1}
      aria-label={service.name}
      style={{ left: at.x, top: Math.min(at.y, window.innerHeight - 240) }}
      className="fixed z-50 w-64 rounded-xl bg-white p-2 shadow-lg ring-1 ring-slate-200 outline-none"
    >
      <div className="flex items-start gap-2 border-b border-slate-100 px-2 pt-1 pb-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{service.name}</div>
          <div className="truncate text-xs text-slate-500">{host}</div>
        </div>
        <button title={t('Cài đặt')} aria-label={t('Cài đặt')} onClick={onSettings} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
          <Icon name="settings" className="size-4" />
        </button>
      </div>
      <div className="space-y-0.5 py-1.5">
        <Switch icon="power" label={t('Đang bật')} on={awake} onChange={onAwake} />
        <Switch icon="volume" label={t('Âm thanh')} on={service.options.sound} onChange={(sound) => setOption({ sound })} />
        <Switch icon="bell" label={t('Thông báo')} on={service.options.notifications} onChange={(notifications) => setOption({ notifications })} />
      </div>
      <button
        onClick={() => {
          if (!confirm(t('Xoá "{name}"? Phiên đăng nhập của dịch vụ này cũng bị xoá.', { name: service.name }))) return
          void window.api.services.remove(service.id).then(() => {
            onChanged()
            onClose()
          })
        }}
        className="flex w-full items-center gap-2.5 rounded-md border-t border-slate-100 px-2 py-1.5 text-sm text-red-600 hover:bg-red-50"
      >
        <Icon name="trash" className="size-4" />
        {t('Xoá dịch vụ')}
      </button>
    </div>
  )
}
