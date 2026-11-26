import { t } from '../../../main/desktop/i18n'
import { useCallback, useEffect, useState } from 'react'
import { CATEGORY_LABEL, MAX_ICON_CHARS, RECIPES, type CustomApp, type Recipe, type Service } from '../../../main/desktop/recipes'
import { Button, Dialog, Icon, inputClass, ServiceIcon } from '../ui'
import { errorText } from './form'

const CATEGORIES = (Object.keys(CATEGORY_LABEL) as Recipe['category'][]).filter((c) => c !== 'custom')

const tile = 'flex w-full flex-col items-center gap-1 rounded-md p-2 text-xs ring-1 ring-slate-200 hover:bg-slate-50'

/** "Name", "Name 2", "Name 3"… so several accounts of one app stay apart. */
const nextName = (services: Service[], name: string, same: (s: Service) => boolean): string => {
  const n = services.filter(same).length
  return n ? `${name} ${n + 1}` : name
}

/**
 * The platforms to pick from, then "Others": web apps the user added by URL, kept so another account of one is a
 * click away. New services go into `workspaceId` when given.
 */
export function AddServicePanel({
  services,
  workspaceId = null,
  onAdded
}: {
  services: Service[]
  workspaceId?: string | null
  onAdded: (s: Service) => void
}): React.ReactNode {
  const [error, setError] = useState<string | null>(null)
  const [apps, setApps] = useState<CustomApp[]>([])
  const [creating, setCreating] = useState(false)
  const reloadApps = useCallback(() => void window.api.customApps.list().then(setApps), [])
  useEffect(reloadApps, [reloadApps])

  const add = async (recipe: Recipe['id'], name: string, url?: string, icon?: string): Promise<void> => {
    setError(null)
    try {
      onAdded(await window.api.services.add(recipe, name, workspaceId, url, icon))
    } catch (e) {
      setError(errorText(e))
    }
  }
  const addApp = (a: CustomApp): Promise<void> =>
    add('custom', nextName(services, a.name, (s) => s.recipe === 'custom' && s.url === a.url), a.url, a.icon || undefined)

  return (
    <div className="space-y-4">
      {error && <div className="text-sm text-red-600">{error}</div>}
      {CATEGORIES.map((c) => (
        <div key={c}>
          <div className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">{t(CATEGORY_LABEL[c])}</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {RECIPES.filter((r) => r.category === c).map((r) => (
              <button key={r.id} onClick={() => void add(r.id, nextName(services, r.name, (s) => s.recipe === r.id))} className={tile}>
                <ServiceIcon source={r.id} size="size-8" />
                {r.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div>
        <div className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">{t(CATEGORY_LABEL.custom)}</div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {apps.map((a) => (
            <div key={a.id} className="group relative">
              <button onClick={() => void addApp(a)} title={a.url} className={tile}>
                <ServiceIcon source="custom" name={a.name} icon={a.icon} size="size-8" />
                <span className="w-full truncate text-center">{a.name}</span>
              </button>
              <button
                aria-label={t('Bỏ "{name}" khỏi danh sách', { name: a.name })}
                title={t('Bỏ khỏi danh sách')}
                onClick={() => {
                  if (confirm(t('Bỏ "{name}" khỏi mục Khác? Các dịch vụ đã thêm từ nó vẫn giữ nguyên.', { name: a.name })))
                    void window.api.customApps.remove(a.id).then(reloadApps)
                }}
                className="absolute -top-1.5 -right-1.5 hidden rounded-full bg-white p-0.5 text-slate-500 shadow ring-1 ring-slate-200 group-focus-within:block group-hover:block hover:text-red-600"
              >
                <Icon name="close" className="size-3" />
              </button>
            </div>
          ))}
        </div>
        <button
          onClick={() => setCreating(true)}
          className={`${apps.length ? 'mt-2' : ''} flex w-full items-center justify-center gap-2 rounded-md border-2 border-dashed border-slate-300 py-2 text-sm text-slate-600 hover:border-indigo-400 hover:text-indigo-600`}
        >
          <Icon name="plus" className="size-4" />
          {t('Thêm app tuỳ chỉnh')}
        </button>
      </div>
      {creating && (
        <CustomAppDialog
          onCreated={(a) => {
            setCreating(false)
            reloadApps()
            void addApp(a)
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  )
}

/** Name, logo and address of a web app not in the list; it is saved under "Others" and added right away. */
function CustomAppDialog({ onCreated, onClose }: { onCreated: (a: CustomApp) => void; onClose: () => void }): React.ReactNode {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [icon, setIcon] = useState('')
  const [error, setError] = useState<string | null>(null)

  const chooseLogo = (file: File | undefined): void => {
    if (!file) return
    if (file.size * 1.4 > MAX_ICON_CHARS) return setError(t('Icon phải nhỏ hơn 200 KB'))
    setError(null)
    const reader = new FileReader()
    reader.onload = () => setIcon(String(reader.result))
    reader.readAsDataURL(file)
  }

  const submit = async (): Promise<void> => {
    setError(null)
    try {
      onCreated(await window.api.customApps.add(name, url.trim(), icon))
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <Dialog
      title={t('Thêm app tuỳ chỉnh')}
      onClose={onClose}
      footer={
        <Button className="ml-auto" disabled={!name.trim() || !url.trim()} onClick={() => void submit()}>
          {t('Thêm')}
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && url.trim()) void submit()
        }}
      >
        <label className="block text-sm font-medium text-slate-700">
          {t('Tên')}
          <input data-autofocus className={`${inputClass} mt-1`} maxLength={40} placeholder="Notion" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          URL
          <input className={`${inputClass} mt-1`} placeholder="https://..." value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <div>
          <div className="text-sm font-medium text-slate-700">Logo</div>
          <div className="mt-1 flex items-center gap-3">
            <ServiceIcon source="custom" name={name || '?'} icon={icon} size="size-10" />
            <label className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-indigo-500 hover:bg-slate-50">
              {t('Chọn ảnh')}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => chooseLogo(e.target.files?.[0])} />
            </label>
            {icon && (
              <button type="button" className="text-sm text-slate-500 hover:text-slate-800" onClick={() => setIcon('')}>
                {t('Bỏ icon')}
              </button>
            )}
          </div>
        </div>
        {error && <div className="text-sm text-red-600">{error}</div>}
        <button type="submit" className="sr-only" tabIndex={-1} />
      </form>
    </Dialog>
  )
}

export function AddServiceDialog({
  services,
  workspace,
  onAdded,
  onClose
}: {
  services: Service[]
  /** The workspace the new service joins; null = none */
  workspace: { id: string; name: string } | null
  onAdded: (s: Service) => void
  onClose: () => void
}): React.ReactNode {
  return (
    <Dialog title={workspace ? t('Thêm dịch vụ vào {name}', { name: workspace.name }) : t('Thêm dịch vụ')} onClose={onClose}>
      <AddServicePanel services={services} workspaceId={workspace?.id ?? null} onAdded={onAdded} />
    </Dialog>
  )
}
