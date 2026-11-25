import { t } from '../../../main/desktop/i18n'
import { useState } from 'react'
import { MAX_ICON_CHARS, recipeOf, type Service, type ServiceOptions, type Workspace } from '../../../main/desktop/recipes'
import { Button, Dialog, inputClass, ServiceIcon, Switch } from '../ui'
import { errorText } from './form'

const SWITCHES = [
  ['notifications', 'Thông báo'],
  ['sound', 'Âm thanh'],
  ['autoHibernate', 'Tự ngủ đông'],
  ['spellcheck', 'Kiểm tra chính tả']
] as const

/** Everything about one service, edited together and saved with one button. */
export function ServiceDetail({
  service: s,
  workspaces,
  onChanged,
  onClose
}: {
  service: Service
  workspaces: Workspace[]
  onChanged: () => Promise<void>
  onClose: () => void
}): React.ReactNode {
  const [name, setName] = useState(s.name)
  const [url, setUrl] = useState(s.url ?? '')
  const [workspaceId, setWorkspaceId] = useState(s.workspaceId)
  const [enabled, setEnabled] = useState(s.enabled)
  const [options, setOptions] = useState<ServiceOptions>(s.options)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ServiceOptions>(k: K, v: ServiceOptions[K]): void => setOptions((o) => ({ ...o, [k]: v }))

  const chooseIcon = (file: File | undefined): void => {
    if (!file) return
    if (file.size * 1.4 > MAX_ICON_CHARS) return setError(t('Icon phải nhỏ hơn 200 KB'))
    const reader = new FileReader()
    reader.onload = () => set('icon', String(reader.result))
    reader.readAsDataURL(file)
  }

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
      await onChanged()
      onClose()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const save = (): Promise<void> =>
    run(() => {
      // Only what changed: the page (e.g. its account picture) may have updated other options meanwhile
      const changed = Object.fromEntries(Object.entries(options).filter(([k, v]) => s.options[k as keyof ServiceOptions] !== v))
      return window.api.services.update(s.id, {
        ...(name.trim() && name.trim() !== s.name && { name: name.trim() }),
        ...(url.trim() !== (s.url ?? '') && { url: url.trim() || null }),
        ...(workspaceId !== s.workspaceId && { workspaceId }),
        ...(enabled !== s.enabled && { enabled }),
        ...(Object.keys(changed).length > 0 && { options: changed })
      })
    })

  const remove = (): void => {
    if (confirm(t('Xoá "{name}"? Phiên đăng nhập của dịch vụ này cũng bị xoá.', { name: s.name }))) void run(() => window.api.services.remove(s.id))
  }

  return (
    <Dialog
      title={
        <span className="flex items-center gap-2">
          <ServiceIcon source={s.recipe} name={name} icon={options.icon} size="size-6" />
          {s.name}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={remove}>
            {t('Xoá dịch vụ')}
          </Button>
          <Button className="ml-auto" onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">
          {t('Tên')}
          <input data-autofocus className={`${inputClass} mt-1`} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          URL
          <input className={`${inputClass} mt-1`} placeholder={recipeOf(s.recipe).url} value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Workspace
          <select className={`${inputClass} mt-1`} value={workspaceId ?? ''} onChange={(e) => setWorkspaceId(e.target.value || null)}>
            <option value="">{t('Không thuộc workspace')}</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <div className="-mx-2">
          <Switch icon="power" label={t('Đang bật')} on={enabled} onChange={setEnabled} />
          {SWITCHES.map(([key, label]) => (
            <Switch key={key} label={<span className="pl-6.5">{t(label)}</span>} on={options[key]} onChange={(v) => set(key, v)} />
          ))}
        </div>
        <div>
          <div className="text-sm font-medium text-slate-700">Icon</div>
          <div className="mt-1 flex items-center gap-3">
            <ServiceIcon source={s.recipe} name={name} icon={options.icon} size="size-10" />
            <label className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-indigo-500 hover:bg-slate-50">
              {t('Đổi icon')}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => chooseIcon(e.target.files?.[0])} />
            </label>
            {options.icon && (
              <button className="text-sm text-slate-500 hover:text-slate-800" onClick={() => set('icon', '')}>
                {t('Bỏ icon')}
              </button>
            )}
          </div>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Proxy
          <input className={`${inputClass} mt-1`} placeholder={t('Proxy: socks5://host:port (trống = hệ thống)')} value={options.proxy} onChange={(e) => set('proxy', e.target.value.trim())} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          User agent
          <input className={`${inputClass} mt-1`} placeholder={t('User agent (trống = mặc định)')} value={options.userAgent} onChange={(e) => set('userAgent', e.target.value)} />
        </label>
        {error && <div className="text-sm text-red-600">{error}</div>}
      </div>
    </Dialog>
  )
}
