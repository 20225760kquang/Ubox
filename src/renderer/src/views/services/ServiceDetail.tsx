import { t } from '../../../../shared/i18n'
import { useState } from 'react'
import { recipeOf, type Service, type ServiceOptions, type Workspace } from '../../../../shared/recipes'
import { Button, Dialog, ICON_ACCEPT, inputClass, readIcon, ServiceIcon, Switch } from '../../ui'
import { errorText } from '../../ui/form'
import { api } from '../../api'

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
  awake,
  onAwake,
  onChanged,
  onClose
}: {
  service: Service
  workspaces: Workspace[]
  /** Same switch as the rail's menu: takes effect at once, off = hibernated */
  awake: boolean
  onAwake: (awake: boolean) => void
  onChanged: () => Promise<void>
  onClose: () => void
}): React.ReactNode {
  const [name, setName] = useState(s.name)
  const [url, setUrl] = useState(s.url ?? '')
  const [workspaceId, setWorkspaceId] = useState(s.workspaceId)
  const [options, setOptions] = useState<ServiceOptions>(s.options)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ServiceOptions>(k: K, v: ServiceOptions[K]): void => setOptions((o) => ({ ...o, [k]: v }))

  const chooseIcon = (file: File | undefined): void => {
    if (!file) return
    setError(null)
    readIcon(file).then((icon) => set('icon', icon), (e) => setError(errorText(e)))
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
      return api.services.update.mutate({ id: s.id, patch: {
        ...(name.trim() && name.trim() !== s.name && { name: name.trim() }),
        ...(url.trim() !== (s.url ?? '') && { url: url.trim() || null }),
        ...(workspaceId !== s.workspaceId && { workspaceId }),
        ...(Object.keys(changed).length > 0 && { options: changed })
      } })
    })

  const remove = (): void => {
    if (confirm(t('Xoá "{name}"? Phiên đăng nhập của dịch vụ này cũng bị xoá.', { name: s.name }))) void run(() => api.services.remove.mutate(s.id))
  }

  const section = 'mb-2 text-xs font-medium text-slate-500'
  return (
    <Dialog
      side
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
      <div className="space-y-6">
        <section>
          <h3 className={section}>{t('Chung')}</h3>
          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              {t('Tên')}
              <input id="service-name" data-autofocus className={`${inputClass} mt-1`} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Workspace
              <select id="service-workspace" className={`${inputClass} mt-1`} value={workspaceId ?? ''} onChange={(e) => setWorkspaceId(e.target.value || null)}>
                <option value="">{t('Không thuộc workspace')}</option>
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-3">
              <ServiceIcon source={s.recipe} name={name} icon={options.icon} size="size-10" />
              <label className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-indigo-500 hover:bg-slate-50">
                {t('Đổi icon')}
                <input type="file" accept={ICON_ACCEPT} className="sr-only" onChange={(e) => chooseIcon(e.target.files?.[0])} />
              </label>
              {options.icon && (
                <button className="text-sm text-slate-500 hover:text-slate-800" onClick={() => set('icon', '')}>
                  {t('Bỏ icon')}
                </button>
              )}
            </div>
          </div>
        </section>
        <section>
          <h3 className={section}>{t('Hành vi')}</h3>
          <div className="rounded-xl p-1 ring-1 ring-slate-200">
            <Switch icon="power" label={t('Đang bật')} on={awake} onChange={onAwake} />
            {SWITCHES.map(([key, label]) => (
              <Switch key={key} label={<span className="pl-6.5">{t(label)}</span>} on={options[key]} onChange={(v) => set(key, v)} />
            ))}
          </div>
        </section>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-600">{t('Nâng cao: URL, proxy, user agent')}</summary>
          <div className="mt-3 space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              URL
              <input id="service-url" className={`${inputClass} mt-1`} placeholder={recipeOf(s.recipe).url} value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Proxy
              <input id="service-proxy" className={`${inputClass} mt-1`} placeholder={t('Proxy: socks5://host:port (trống = hệ thống)')} value={options.proxy} onChange={(e) => set('proxy', e.target.value.trim())} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              User agent
              <input id="service-ua" className={`${inputClass} mt-1`} placeholder={t('User agent (trống = mặc định)')} value={options.userAgent} onChange={(e) => set('userAgent', e.target.value)} />
            </label>
          </div>
        </details>
        {error && <div className="text-sm text-red-600">{error}</div>}
      </div>
    </Dialog>
  )
}
