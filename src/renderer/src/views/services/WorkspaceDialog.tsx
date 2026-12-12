import { t } from '../../../../shared/i18n'
import { useState } from 'react'
import type { Service, Workspace } from '../../../../shared/recipes'
import { Button, Dialog, ICON_ACCEPT, inputClass, readIcon, ServiceIcon, Switch, WorkspaceMark } from '../../ui'
import { AddServiceDialog } from './AddService'
import { errorText } from '../../ui/form'
import { api } from '../../api'

/**
 * Ferdium's "Your workspaces": a list with a create box, and per workspace its name and which services it holds.
 * A service belongs to at most one workspace, so switching one on here moves it out of the workspace it was in.
 */
export function WorkspaceDialog({
  workspaces,
  services,
  initial,
  onChanged,
  onCreated,
  onClose
}: {
  workspaces: Workspace[]
  services: Service[]
  /** Open straight on this workspace's settings */
  initial?: string
  onChanged: () => Promise<void>
  /** A new workspace was made; the rail selects it */
  onCreated: (id: string) => void
  onClose: () => void
}): React.ReactNode {
  const [editing, setEditing] = useState<string | null>(initial ?? null)
  const ws = workspaces.find((w) => w.id === editing)

  if (ws)
    return (
      <EditWorkspace key={ws.id} ws={ws} workspaces={workspaces} services={services} onChanged={onChanged} onBack={initial ? undefined : () => setEditing(null)} onClose={onClose} />
    )

  return (
    <Dialog title={t('Workspace của bạn')} onClose={onClose}>
      <WorkspaceList
        workspaces={workspaces}
        services={services}
        onChanged={onChanged}
        onOpen={setEditing}
        onCreated={(id) => {
          onCreated(id)
          setEditing(id)
        }}
      />
    </Dialog>
  )
}

/** Create box and the workspaces with their service counts; shared by the dialog and the Workspaces page. */
export function WorkspaceList({
  workspaces,
  services,
  onChanged,
  onOpen,
  onCreated
}: {
  workspaces: Workspace[]
  services: Service[]
  onChanged: () => Promise<void>
  onOpen: (id: string) => void
  onCreated: (id: string) => void
}): React.ReactNode {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const create = async (): Promise<void> => {
    setError(null)
    try {
      const w = await api.workspaces.add.mutate(name.trim())
      setName('')
      await onChanged()
      onCreated(w.id)
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void create()
        }}
      >
        <input data-autofocus aria-label={t('Tên workspace mới')} className={inputClass} placeholder={t('Tên')} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={!name.trim()} className="shrink-0">
          {t('Tạo workspace')}
        </Button>
      </form>
      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
      <ul className="mt-4 divide-y divide-slate-100">
        {workspaces.map((w) => (
          <li key={w.id}>
            <button onClick={() => onOpen(w.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-slate-50">
              <WorkspaceMark name={w.name} icon={w.icon} />
              <span className="flex-1">{w.name}</span>
              <span className="text-xs text-slate-500">{t('{n} dịch vụ', { n: services.filter((s) => s.workspaceId === w.id).length })}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function EditWorkspace({
  ws,
  workspaces,
  services,
  onChanged,
  onBack,
  onClose
}: {
  ws: Workspace
  workspaces: Workspace[]
  services: Service[]
  onChanged: () => Promise<void>
  /** Back to the workspace list it was opened from; none = opened directly, so saving closes the dialog */
  onBack?: () => void
  onClose: () => void
}): React.ReactNode {
  const [name, setName] = useState(ws.name)
  const [icon, setIcon] = useState(ws.icon)
  const chooseIcon = (file: File | undefined): void => {
    if (!file) return
    setError(null)
    readIcon(file).then(setIcon, (e) => setError(errorText(e)))
  }
  // Only the switches the user flipped; the rest follow the stored services, including ones added meanwhile
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inWs = (s: Service): boolean => flipped[s.id] ?? s.workspaceId === ws.id
  const workspaceName = (id: string | null): string | undefined => workspaces.find((w) => w.id === id)?.name

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
      await onChanged()
      ;(onBack ?? onClose)()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const save = (): Promise<void> =>
    run(async () => {
      if (name.trim() && name.trim() !== ws.name) await api.workspaces.rename.mutate({ id: ws.id, name: name.trim() })
      if (icon !== ws.icon) await api.workspaces.setIcon.mutate({ id: ws.id, icon })
      for (const s of services) {
        const want = inWs(s) ? ws.id : s.workspaceId === ws.id ? null : s.workspaceId
        if (want !== s.workspaceId) await api.services.update.mutate({ id: s.id, patch: { workspaceId: want } })
      }
    })

  const remove = (): void => {
    if (confirm(t('Xoá workspace "{name}"? Các dịch vụ trong đó vẫn giữ nguyên.', { name: ws.name }))) void run(() => api.workspaces.remove.mutate(ws.id))
  }

  return (
    <>
      <Dialog
        title={
          onBack ? (
            <button onClick={onBack} className="rounded text-slate-500 hover:text-slate-900">
              {t('Workspace của bạn')} <span className="text-slate-400">/</span> <span className="text-slate-900">{ws.name}</span>
            </button>
          ) : (
            ws.name
          )
        }
        onClose={onClose}
        footer={
          <>
            <Button variant="danger" onClick={remove}>
              {t('Xoá workspace')}
            </Button>
            <Button className="ml-auto" disabled={!name.trim()} onClick={() => void save()}>
              {t('Lưu workspace')}
            </Button>
          </>
        }
      >
        <label className="block text-sm font-medium text-slate-700">
          {t('Tên')}
          <input className={`${inputClass} mt-1`} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="mt-4">
          <div className="text-sm font-medium text-slate-700">Icon</div>
          <div className="mt-1 flex items-center gap-3">
            <WorkspaceMark name={name} icon={icon} size="size-10" />
            <label className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-indigo-500 hover:bg-slate-50">
              {t('Đổi icon')}
              <input type="file" accept={ICON_ACCEPT} className="sr-only" onChange={(e) => chooseIcon(e.target.files?.[0])} />
            </label>
            {icon && (
              <button className="text-sm text-slate-500 hover:text-slate-800" onClick={() => setIcon('')}>
                {t('Bỏ icon')}
              </button>
            )}
          </div>
        </div>
        <div className="mt-5 flex items-center">
          <h3 className="flex-1 text-sm font-medium text-slate-700">{t('Dịch vụ trong workspace này')}</h3>
          <Button variant="secondary" onClick={() => setAdding(true)}>
            {t('Thêm dịch vụ mới')}
          </Button>
        </div>
        {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
        {services.length === 0 && <p className="mt-3 text-sm text-slate-500">{t('Chưa có dịch vụ nào.')}</p>}
        <div className="mt-2 divide-y divide-slate-100">
          {services.map((s) => {
            const other = s.workspaceId !== ws.id ? workspaceName(s.workspaceId) : undefined
            return (
              <Switch
                key={s.id}
                on={inWs(s)}
                onChange={(on) => setFlipped((f) => ({ ...f, [s.id]: on }))}
                label={
                  <>
                    <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {other && <span className="shrink-0 text-xs text-slate-500">{t('đang ở {name}', { name: other })}</span>}
                  </>
                }
              />
            )
          })}
        </div>
      </Dialog>
      {adding && (
        <AddServiceDialog
          services={services}
          workspace={ws}
          onAdded={() => {
            setAdding(false)
            void onChanged()
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}
