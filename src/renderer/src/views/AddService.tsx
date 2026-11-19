import { t } from '../../../main/i18n'
import { useState } from 'react'
import { CATEGORY_LABEL, RECIPES, type Recipe, type Service } from '../../../main/recipes'
import { Button, Dialog, inputClass, ServiceIcon } from '../ui'
import { errorText } from './form'

const CATEGORIES = (Object.keys(CATEGORY_LABEL) as Recipe['category'][]).filter((c) => c !== 'custom')

/** The platforms to pick from plus "any web app by URL"; new services go into `workspaceId` when given. */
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
  const [customName, setCustomName] = useState('')
  const [customUrl, setCustomUrl] = useState('')

  const add = async (recipe: Recipe['id'], name: string, url?: string): Promise<boolean> => {
    setError(null)
    try {
      onAdded(await window.api.services.add(recipe, name, workspaceId, url))
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }

  return (
    <div className="space-y-4">
      {error && <div className="text-sm text-red-600">{error}</div>}
      {CATEGORIES.map((c) => (
        <div key={c}>
          <div className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">{t(CATEGORY_LABEL[c])}</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {RECIPES.filter((r) => r.category === c).map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  const n = services.filter((s) => s.recipe === r.id).length
                  void add(r.id, n ? `${r.name} ${n + 1}` : r.name)
                }}
                className="flex flex-col items-center gap-1 rounded-md p-2 text-xs ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <ServiceIcon source={r.id} size="size-8" />
                {r.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void add('custom', customName, customUrl.trim()).then((ok) => {
            if (!ok) return
            setCustomName('')
            setCustomUrl('')
          })
        }}
      >
        <input aria-label={t('Tên web app')} className={`${inputClass} w-40 flex-1`} placeholder={t('Tên (tuỳ chọn)')} value={customName} onChange={(e) => setCustomName(e.target.value)} />
        <input aria-label="URL web app" className={`${inputClass} w-64 flex-[2]`} placeholder="https://..." value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} />
        <Button type="submit" disabled={!customUrl.trim()}>
          {t('Thêm web app')}
        </Button>
      </form>
    </div>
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
