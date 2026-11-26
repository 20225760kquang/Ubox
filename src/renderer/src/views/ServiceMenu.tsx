import { useEffect, useRef } from 'react'
import { t } from '../../../main/desktop/i18n'
import { MAX_ICON_CHARS, serviceUrl, type Service } from '../../../main/desktop/recipes'
import { Icon, Switch } from '../ui'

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
  const avatar = service.options.avatar || service.options.avatarAuto
  const chooseAvatar = (file: File | undefined): void => {
    if (!file) return
    if (file.size * 1.4 > MAX_ICON_CHARS) return alert(t('Icon phải nhỏ hơn 200 KB'))
    const reader = new FileReader()
    reader.onload = () => setOption({ avatar: String(reader.result) })
    reader.readAsDataURL(file)
  }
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
      style={{ left: at.x, top: Math.min(at.y, window.innerHeight - 280) }}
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
      {/* Tells several accounts of one platform apart; read from the page when it can be, or chosen here */}
      <div className="flex items-center gap-2.5 border-t border-slate-100 px-2 py-2 text-sm text-slate-700">
        {avatar ? <img src={avatar} alt="" className="size-5 rounded-full object-cover" /> : <Icon name="user" className="size-4 text-slate-500" />}
        <span className="min-w-0 flex-1 truncate whitespace-nowrap">{t('Ảnh tài khoản')}</span>
        <label className="cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-indigo-600 focus-within:ring-2 focus-within:ring-indigo-500 hover:bg-indigo-50">
          {t('Đổi')}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => chooseAvatar(e.target.files?.[0])} />
        </label>
        {service.options.avatar && (
          <button onClick={() => setOption({ avatar: '' })} className="rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-100">
            {t('Bỏ ảnh')}
          </button>
        )}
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
