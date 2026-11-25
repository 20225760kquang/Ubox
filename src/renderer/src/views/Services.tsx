import { t } from '../../../main/desktop/i18n'
import { useState } from 'react'
import { serviceUrl, type Service, type Workspace } from '../../../main/desktop/recipes'
import { Icon, ServiceIcon } from '../ui'
import { AddServicePanel } from './AddService'
import { ServiceDetail } from './ServiceDetail'

const host = (s: Service): string => {
  try {
    return new URL(serviceUrl(s)).host
  } catch {
    return ''
  }
}

/** Add a service, and the services already added as one line each; a click opens its details. */
export default function Services({
  services,
  workspaces,
  onChanged
}: {
  services: Service[]
  workspaces: Workspace[]
  onChanged: () => Promise<void>
}): React.ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  const detail = services.find((s) => s.id === open)

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-xl font-semibold">{t('Dịch vụ')}</h1>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Thêm dịch vụ')}</h2>
          <AddServicePanel services={services} onAdded={() => void onChanged()} />
        </section>

        <section className="rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Dịch vụ của bạn')}</h2>
          {services.length === 0 && <p className="mt-3 text-sm text-slate-500">{t('Chưa có dịch vụ nào.')}</p>}
          <ul className="mt-2 divide-y divide-slate-100">
            {services.map((s) => {
              const ws = workspaces.find((w) => w.id === s.workspaceId)
              return (
                <li key={s.id}>
                  <button onClick={() => setOpen(s.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-slate-50">
                    <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{s.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {host(s)}
                        {ws && ` · ${ws.name}`}
                      </span>
                    </span>
                    {!s.enabled && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{t('Đang tắt')}</span>}
                    <Icon name="forward" className="size-4 text-slate-400" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
      {detail && <ServiceDetail key={detail.id} service={detail} workspaces={workspaces} onChanged={onChanged} onClose={() => setOpen(null)} />}
    </div>
  )
}
