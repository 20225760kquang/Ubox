import { t } from '../../../main/desktop/i18n'
import { useState } from 'react'
import type { Service, Workspace } from '../../../main/desktop/recipes'
import { EditWorkspace, WorkspaceList } from './WorkspaceDialog'

/** The workspaces, a create box, and each one's settings in a dialog. */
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
  const ws = workspaces.find((w) => w.id === open)

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-xl font-semibold">Workspace</h1>
        <section className="rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <WorkspaceList workspaces={workspaces} services={services} onChanged={onChanged} onOpen={setOpen} onCreated={setOpen} />
          {workspaces.length === 0 && <p className="mt-3 text-sm text-slate-500">{t('Chưa có workspace nào.')}</p>}
        </section>
      </div>
      {ws && (
        <EditWorkspace key={ws.id} ws={ws} workspaces={workspaces} services={services} onChanged={onChanged} onBack={() => setOpen(null)} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}
