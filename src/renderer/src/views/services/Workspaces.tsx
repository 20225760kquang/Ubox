import { t } from '../../../../shared/i18n'
import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import type { Service, Workspace } from '../../../../shared/recipes'
import { Button, inputClass, ServiceIcon, WorkspaceMark } from '../../ui'
import { errorText, Page } from '../../ui/form'
import { api } from '../../api'
import { EditWorkspace } from './WorkspaceDialog'

/** Services shown on a card before "+n" */
const STACK = 5

/** The workspaces as cards with the services they hold, a card to make a new one, and each one's settings in a dialog. */
export default function Workspaces({
  services,
  workspaces,
  onChanged
}: {
  services: Service[]
  workspaces: Workspace[]
  onChanged: () => Promise<void>
}): React.ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const ws = workspaces.find((w) => w.id === open)

  const create = async (): Promise<void> => {
    setError(null)
    try {
      const w = await api.workspaces.add.mutate(name.trim())
      setName('')
      await onChanged()
      setOpen(w.id)
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <Page title="Workspaces" wide description={t('Gom dịch vụ theo ngữ cảnh. Chọn workspace ở thanh trái để chỉ thấy dịch vụ của nó.')}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
        <li>
          <form
            className="flex h-full flex-col gap-3 rounded-2xl p-5 ring-1 ring-slate-300 ring-dashed"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) void create()
            }}
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Plus className="size-5" aria-hidden />
            </span>
            <span className="font-semibold">{t('Workspace mới')}</span>
            <input
              id="workspace-new"
              aria-label={t('Tên workspace mới')}
              className={inputClass}
              placeholder={t('Tên')}
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {error && <span className="text-sm text-red-600">{error}</span>}
            <Button type="submit" disabled={!name.trim()} className="self-start">
              {t('Tạo')}
            </Button>
          </form>
        </li>
        {workspaces.map((w) => {
          const inside = services.filter((s) => s.workspaceId === w.id)
          return (
            <li key={w.id}>
              <article className="flex h-full flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
                <div className="flex items-center gap-3">
                  <WorkspaceMark name={w.name} icon={w.icon} size="size-11" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold">{w.name}</h2>
                    <p className="text-sm text-slate-500">{t('{n} dịch vụ', { n: inside.length })}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={t('Sửa "{name}"', { name: w.name })}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    onClick={() => setOpen(w.id)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                </div>
                {inside.length ? (
                  <div className="flex items-center">
                    {inside.slice(0, STACK).map((s) => (
                      <span key={s.id} className="-ml-2 rounded-lg bg-white p-0.5 first:ml-0" title={s.name}>
                        <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
                      </span>
                    ))}
                    {inside.length > STACK && (
                      <span className="-ml-2 flex size-8 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">
                        +{inside.length - STACK}
                      </span>
                    )}
                  </div>
                ) : (
                  <button type="button" className="self-start text-sm font-medium text-indigo-700 hover:underline" onClick={() => setOpen(w.id)}>
                    {t('Thêm dịch vụ vào workspace')}
                  </button>
                )}
              </article>
            </li>
          )
        })}
      </ul>
      {ws && <EditWorkspace key={ws.id} ws={ws} workspaces={workspaces} services={services} onChanged={onChanged} onClose={() => setOpen(null)} />}
    </Page>
  )
}
