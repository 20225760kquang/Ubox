import { t } from '../../../../shared/i18n'
import { useState } from 'react'
import { Layers, Search } from 'lucide-react'
import { serviceUrl, type Service, type Workspace } from '../../../../shared/recipes'
import { ServiceIcon } from '../../ui'
import { Card, Page, StatusPill } from '../../ui/form'
import { AddServicePanel } from './AddService'
import { ServiceDetail } from './ServiceDetail'

const host = (s: Service): string => {
  try {
    return new URL(serviceUrl(s)).host
  } catch {
    return ''
  }
}

/** The services already added as a grid of cards (a click opens its details), then a way to add more. */
export default function Services({
  services,
  asleep,
  onAwake,
  workspaces,
  onChanged
}: {
  services: Service[]
  /** Hibernated services, by hand or after idle time; shown grey in the rail */
  asleep: ReadonlySet<string>
  onAwake: (id: string, awake: boolean) => void
  workspaces: Workspace[]
  onChanged: () => Promise<void>
}): React.ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const detail = services.find((s) => s.id === open)
  const query = q.trim().toLowerCase()
  const shown = query ? services.filter((s) => `${s.name} ${host(s)}`.toLowerCase().includes(query)) : services

  return (
    <Page
      title={t('Dịch vụ')}
      wide
      actions={
        services.length > 3 && (
          <label className="flex w-64 max-w-full items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 focus-within:border-indigo-500">
            <Search className="size-4 text-slate-400" aria-hidden />
            <input
              id="services-search"
              aria-label={t('Tìm dịch vụ')}
              className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
              placeholder={t('Tìm dịch vụ')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        )
      }
    >
      {services.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
          {shown.map((s) => {
            const ws = workspaces.find((w) => w.id === s.workspaceId)
            return (
              <li key={s.id}>
                <button
                  onClick={() => setOpen(s.id)}
                  className="flex h-full w-full flex-col gap-3 rounded-xl bg-white p-4 text-left ring-1 ring-slate-200 transition-shadow hover:ring-indigo-300 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none"
                >
                  <span className="flex items-center gap-3">
                    <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-10" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{s.name}</span>
                      <span className="block truncate text-sm text-slate-500">{host(s)}</span>
                    </span>
                  </span>
                  <span className="mt-auto flex flex-wrap gap-1.5">
                    {ws && (
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">
                        <Layers className="size-3" aria-hidden />
                        {ws.name}
                      </span>
                    )}
                    {asleep.has(s.id) ? <StatusPill>{t('Ngủ đông')}</StatusPill> : <StatusPill tone="ok">{t('Đang bật')}</StatusPill>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {query && !shown.length && <p className="text-sm text-slate-500">{t('Không có dịch vụ nào khớp "{q}".', { q })}</p>}

      <Card title={t('Danh sách')}>
        <AddServicePanel services={services} onAdded={() => void onChanged()} />
      </Card>
      {detail && <ServiceDetail key={detail.id} service={detail} workspaces={workspaces} awake={!asleep.has(detail.id)} onAwake={(on) => onAwake(detail.id, on)} onChanged={onChanged} onClose={() => setOpen(null)} />}
    </Page>
  )
}
