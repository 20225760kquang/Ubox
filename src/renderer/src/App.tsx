import { getLang, setLang, t } from '../../shared/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WebviewTag } from 'electron'
import { moveTo, recipeOf, serviceUrl, type Service, type Workspace } from '../../shared/recipes'
import Assistant, { type AgentTarget } from './views/agent/Assistant'
import { ServiceMenu } from './views/services/ServiceMenu'
import Settings from './views/Settings'
import Services from './views/services/Services'
import Workspaces from './views/services/Workspaces'
import { ServiceDetail } from './views/services/ServiceDetail'
import SocialView from './views/services/SocialView'
import FindBar from './views/FindBar'
import { DownloadToasts } from './views/DownloadToasts'
import { AddServiceDialog } from './views/services/AddService'
import { WorkspaceDialog } from './views/services/WorkspaceDialog'
import QuickSwitcher from './views/QuickSwitcher'
import { Icon, ServiceIcon, WorkspaceMark } from './ui'
import googleMark from './assets/google.svg'
import uboxLogo from './assets/ubox.svg'
import { api, onEvent } from './api'

type View = 'assistant' | 'settings' | 'services' | 'workspaces' | `service:${string}`

const ALL = ''
/**
 * Workspaces every install has, like Rambox's: the suite's services together, even before the user makes any.
 * They are filters over recipes, not stored workspaces.
 */
const PRESETS: { id: string; name: string; recipes: string[] }[] = [
  { id: '@google', name: 'Google Workspace', recipes: ['gmail'] },
  { id: '@microsoft', name: 'Microsoft 365', recipes: ['outlook', 'teams'] }
]

const MicrosoftMark = (): React.ReactNode => (
  <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
    <rect x="2" y="2" width="9.5" height="9.5" fill="#f25022" />
    <rect x="12.5" y="2" width="9.5" height="9.5" fill="#7fba00" />
    <rect x="2" y="12.5" width="9.5" height="9.5" fill="#00a4ef" />
    <rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#ffb900" />
  </svg>
)
const loadWorkspace = (): string => {
  try {
    return localStorage.getItem('workspace') ?? ALL
  } catch {
    return ALL
  }
}

/** Icon button for the top bar; the label doubles as tooltip and accessible name. */
function BarButton({
  icon,
  label,
  onClick,
  active,
  disabled
}: {
  icon: Parameters<typeof Icon>[0]['name']
  label: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
}): React.ReactNode {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md p-1.5 disabled:opacity-40 ${active ? 'bg-white/25' : 'hover:bg-white/15'}`}
    >
      <Icon name={icon} />
    </button>
  )
}

export default function App(): React.ReactNode {
  const [, setLangState] = useState(getLang()) // re-renders the app when the language changes
  // Switching language re-renders the whole tree; webviews keep running since their props do not change
  useEffect(
    () =>
      onEvent('settings:changed', (s) => {
        setLang(s.language)
        document.documentElement.lang = s.language
        setLangState(getLang())
      }),
    []
  )
  const [view, setView] = useState<View>('assistant')
  const [agentTarget, setAgentTarget] = useState<AgentTarget | null>(null)
  /** Opens a section of the assistant's area (Cron, Model…) */
  const openAgent = (section: AgentTarget['section'], jobId?: string): void => {
    setAgentTarget({ section, jobId })
    setView('assistant')
  }
  const [services, setServices] = useState<Service[]>([])
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [savedWorkspace, setWorkspace] = useState(loadWorkspace)
  const [badges, setBadges] = useState<Record<string, number>>({})
  // Last browser step of a running agent turn, shown over the webview it is driving
  // Hibernated services have no webview at all, which is what frees their memory; the session stays on disk
  const [sleeping, setSleeping] = useState<ReadonlySet<string>>(new Set())
  /** Right-click panel of a service in the rail */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  /** Details of one service, opened from its right-click menu */
  const [detail, setDetail] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'workspaces'; edit?: string } | { kind: 'addService' } | null>(null)
  const lastUsed = useRef(new Map<string, number>())
  const startedAt = useRef(Date.now())
  const [finding, setFinding] = useState(false)
  const [switching, setSwitching] = useState(false)
  const dragged = useRef<string | null>(null)
  const webviews = useRef(new Map<string, WebviewTag>())

  const reloadServices = useCallback(async () => {
    const [s, w] = await Promise.all([api.services.list.query(), api.workspaces.list.query()])
    setServices(s)
    setWorkspaces(w)
  }, [])

  useEffect(() => {
    void reloadServices()
  }, [reloadServices])

  // Covers every way of arriving at a service, including the agent navigating there
  useEffect(() => {
    if (!view.startsWith('service:')) return
    const id = view.slice('service:'.length)
    const used = lastUsed.current
    used.set(id, Date.now())
    setSleeping((s) => {
      if (!s.has(id)) return s
      const next = new Set(s)
      next.delete(id)
      return next
    })
    return () => void used.set(id, Date.now())
  }, [view])

  // Opening a service switched off by hand (also when the agent opens it) turns it back on
  useEffect(() => {
    const id = view.startsWith('service:') ? view.slice('service:'.length) : ''
    if (services.find((s) => s.id === id)?.enabled === false) void api.services.update.mutate({ id, patch: { enabled: true } }).then(reloadServices)
  }, [view, services, reloadServices])

  /** The one on/off switch of a service, wherever it is flipped: off = hibernated (grey in the rail), saved so it lasts */
  const setAwake = async (id: string, awake: boolean): Promise<void> => {
    if (!awake && view === `service:${id}`) setView('assistant')
    setSleeping((s) => {
      const next = new Set(s)
      next.delete(id)
      return next
    })
    await api.services.update.mutate({ id, patch: { enabled: awake } })
    await reloadServices()
  }

  useEffect(() => {
    const tick = async (): Promise<void> => {
      const minutes = (await api.settings.get.query()).settings.hibernateMinutes
      if (minutes <= 0) return
      const cutoff = Date.now() - minutes * 60_000
      const idle = services.filter(
        (s) => s.options.autoHibernate && view !== `service:${s.id}` && (lastUsed.current.get(s.id) ?? startedAt.current) < cutoff
      )
      if (idle.length) setSleeping((s) => new Set([...s, ...idle.map((x) => x.id)]))
    }
    const timer = setInterval(() => void tick(), 30_000)
    return () => clearInterval(timer)
  }, [services, view])

  useEffect(() => {
    const offs = [
      onEvent('services:changed', () => void reloadServices()),
      onEvent('navigate', (t) => {
        // Cron now lives in the assistant's area
        if (t.view === 'automation') return openAgent('cron', t.itemId)
        setView(t.view as View)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [reloadServices])

  const chooseWorkspace = (id: string): void => {
    setWorkspace(id)
    try {
      localStorage.setItem('workspace', id)
    } catch {
      // per-viewer convenience only
    }
  }

  const openService = (id: string): void => setView(`service:${id}`)

  // A workspace deleted in the meantime falls back to showing everything
  const workspace = PRESETS.some((p) => p.id === savedWorkspace) || workspaces.some((w) => w.id === savedWorkspace) ? savedWorkspace : ALL
  // Off by hand or put to sleep after idle time: no webview, grey icon
  const asleep = new Set([...sleeping, ...services.filter((s) => !s.enabled).map((s) => s.id)])
  const preset = PRESETS.find((p) => p.id === workspace)
  // Like Ferdium: a workspace shows only the services put in it; "All services" shows every one
  const shown = services.filter((s) => (preset ? preset.recipes.includes(s.recipe) : !workspace || s.workspaceId === workspace))
  /** Accounts of the same platform (or the same web app); the account picture only shows when there are several */
  const accountsOf = (s: Service): number => services.filter((x) => x.recipe === s.recipe && (s.recipe !== 'custom' || x.url === s.url)).length
  const current = view.startsWith('service:') ? services.find((s) => `service:${s.id}` === view) : undefined
  const currentView = current ? webviews.current.get(current.id) : undefined

  const runCommand = (name: string): void => {
    if (name === 'next' || name === 'prev') {
      if (!shown.length) return
      const at = shown.findIndex((s) => s.id === current?.id)
      const by = name === 'next' ? 1 : at < 0 ? 0 : -1
      return openService(shown[(at + by + shown.length) % shown.length].id)
    }
    if (name.startsWith('service:')) {
      const target = shown[Number(name.slice('service:'.length)) - 1]
      return target && openService(target.id)
    }
    if (name === 'quickSwitch') return setSwitching(true)
    if (!currentView) return
    if (name === 'find') setFinding(true)
    if (name === 'reload') currentView.reload()
    if (name === 'zoomIn') currentView.setZoomLevel(currentView.getZoomLevel() + 0.5)
    if (name === 'zoomOut') currentView.setZoomLevel(currentView.getZoomLevel() - 0.5)
    if (name === 'zoomReset') currentView.setZoomLevel(0)
  }
  const dropOn = (target: string): void => {
    if (!dragged.current || dragged.current === target) return
    void api.services.reorder.mutate(moveTo(services.map((s) => s.id), dragged.current, target)).then(reloadServices)
  }

  const commandRef = useRef(runCommand)
  commandRef.current = runCommand
  useEffect(() => onEvent('command', (name) => commandRef.current(name)), [])
  useEffect(() => setFinding(false), [view])

  return (
    <>
    <DownloadToasts />
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 bg-[#0F3B3C] px-3 text-white">
        <div className="flex items-center gap-2 font-semibold">
          <img src={uboxLogo} alt="" className="size-6" />
          Ubox
        </div>
        <div className="flex items-center gap-1">
        <BarButton icon="back" label={t('Quay lại')} disabled={!currentView} onClick={() => currentView?.goBack()} />
        <BarButton icon="forward" label={t('Tiến tới')} disabled={!currentView} onClick={() => currentView?.goForward()} />
        <BarButton icon="reload" label={t('Tải lại')} disabled={!currentView} onClick={() => currentView?.reload()} />
        <BarButton
          icon="home"
          label={t('Trang chủ của dịch vụ')}
          disabled={!current}
          onClick={() => current && void currentView?.loadURL(serviceUrl(current))}
        />
        </div>
        <div className="ml-auto flex items-center gap-1">
        <BarButton icon="blocks" label={t('Dịch vụ')} active={view === 'services'} onClick={() => setView('services')} />
        <BarButton icon="layers" label="Workspace" active={view === 'workspaces'} onClick={() => setView('workspaces')} />
        <BarButton icon="settings" label={t('Cài đặt')} active={view === 'settings'} onClick={() => setView('settings')} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav aria-label={t('Dịch vụ')} className="flex w-16 shrink-0 flex-col items-center gap-2 overflow-y-auto border-r border-slate-200 bg-white py-3">
          {/* The built-in assistant is always the first "service": present from install, cannot be removed */}
          <button
            title={t('Trợ lý Ubox')}
            aria-label={t('Trợ lý Ubox')}
            aria-current={view === 'assistant' ? 'page' : undefined}
            onClick={() => setView('assistant')}
            className={`relative flex size-11 shrink-0 items-center justify-center rounded-xl ${
              view === 'assistant' ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'hover:bg-slate-100'
            }`}
          >
            <img src={uboxLogo} alt="" className="size-8 rounded-lg" />
          </button>
          <div className="h-px w-8 shrink-0 bg-slate-200" />
          {[
            { id: ALL, name: t('Tất cả dịch vụ'), mark: <Icon name="home" className="size-5 text-slate-600" /> },
            { id: '@google', name: 'Google Workspace', mark: <img src={googleMark} alt="" className="size-6" /> },
            { id: '@microsoft', name: 'Microsoft 365', mark: <MicrosoftMark /> },
            ...workspaces.map((w) => ({
              id: w.id,
              name: w.name,
              mark: <WorkspaceMark name={w.name} icon={w.icon} size="size-6" />
            }))
          ].map((w) => (
            <button
              key={w.id || 'all'}
              title={w.name}
              aria-label={w.name}
              aria-pressed={workspace === w.id}
              onClick={() => chooseWorkspace(w.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                if (workspaces.some((x) => x.id === w.id)) setDialog({ kind: 'workspaces', edit: w.id })
              }}
              className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
                workspace === w.id ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'bg-slate-50 hover:bg-slate-100'
              }`}
            >
              {w.mark}
            </button>
          ))}
          <button
            title={t('Tạo workspace')}
            aria-label={t('Tạo workspace')}
            onClick={() => setDialog({ kind: 'workspaces' })}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <Icon name="plus" className="size-4" />
          </button>
          <div className="h-px w-8 shrink-0 bg-slate-200" />
          {shown.map((s) => {
            const active = view === `service:${s.id}`
            return (
              <button
                key={s.id}
                title={`${s.name} (${recipeOf(s.recipe).name})${asleep.has(s.id) ? ` · ${t('đang ngủ đông')}` : ''}`}
                aria-label={s.name}
                aria-current={active ? 'page' : undefined}
                onClick={() => openService(s.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  const r = e.currentTarget.getBoundingClientRect()
                  setMenu({ id: s.id, x: r.right + 8, y: r.top })
                }}
                draggable
                onDragStart={() => (dragged.current = s.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropOn(s.id)}
                className={`relative flex size-11 shrink-0 items-center justify-center rounded-xl ${
                  active ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'hover:bg-slate-100'
                } ${asleep.has(s.id) ? 'opacity-40 grayscale' : ''}`}
              >
                <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
                {(s.options.avatar || s.options.avatarAuto) && accountsOf(s) > 1 && (
                  <img src={s.options.avatar || s.options.avatarAuto} alt="" className="absolute right-0.5 bottom-0.5 size-4 rounded-full object-cover ring-2 ring-white" />
                )}
                {badges[s.id] ? (
                  <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-red-500 px-1 text-[10px] leading-4 text-white">
                    {badges[s.id] > 99 ? '99+' : badges[s.id]}
                  </span>
                ) : null}
              </button>
            )
          })}
          <button
            title={t('Thêm dịch vụ')}
            aria-label={t('Thêm dịch vụ')}
            onClick={() => setDialog({ kind: 'addService' })}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-slate-400 hover:border-indigo-400 hover:text-indigo-500"
          >
            <Icon name="plus" />
          </button>
        </nav>
        {detail && services.some((s) => s.id === detail) && (
          <ServiceDetail key={detail} service={services.find((s) => s.id === detail)!} workspaces={workspaces} awake={!asleep.has(detail)} onAwake={(on) => void setAwake(detail, on)} onChanged={reloadServices} onClose={() => setDetail(null)} />
        )}
        {dialog?.kind === 'workspaces' && (
          <WorkspaceDialog
            workspaces={workspaces}
            services={services}
            initial={dialog.edit}
            onChanged={reloadServices}
            onCreated={chooseWorkspace}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog?.kind === 'addService' && (
          <AddServiceDialog
            services={services}
            workspace={workspaces.find((w) => w.id === workspace) ?? null}
            onAdded={(svc) => {
              setDialog(null)
              void reloadServices().then(() => openService(svc.id))
            }}
            onClose={() => setDialog(null)}
          />
        )}
        {menu && services.some((s) => s.id === menu.id) && (
          <ServiceMenu
            service={services.find((s) => s.id === menu.id)!}
            at={menu}
            awake={!asleep.has(menu.id)}
            onAwake={(awake) => void setAwake(menu.id, awake)}
            onSettings={() => {
              setDetail(menu.id)
              setMenu(null)
            }}
            onChanged={() => void reloadServices()}
            onClose={() => setMenu(null)}
          />
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            {/* Stays mounted so a running agent turn survives the agent switching to a service's webview */}
            <div className={view === 'assistant' ? 'h-full' : 'hidden'}>
              <Assistant target={agentTarget} />
            </div>
            {view === 'settings' && <Settings />}
            {view === 'services' && <Services services={services} asleep={asleep} onAwake={(id, on) => void setAwake(id, on)} workspaces={workspaces} onChanged={reloadServices} />}
            {view === 'workspaces' && <Workspaces services={services} workspaces={workspaces} onChanged={reloadServices} />}
            {/* Webviews of every awake service stay mounted, even outside the current workspace,
                so pages keep running and raising notifications in the background */}
            {services.filter((s) => !asleep.has(s.id)).map((s) => (
              <SocialView
                key={s.id}
                service={s}
                visible={view === `service:${s.id}`}
                onBadge={(n) => setBadges((b) => ({ ...b, [s.id]: n }))}
                onRef={(el) => (el ? webviews.current.set(s.id, el) : webviews.current.delete(s.id))}
              />
            ))}
            {finding && currentView && <FindBar view={currentView} onClose={() => setFinding(false)} />}
          </div>
        </main>
      </div>
      {switching && (
        <QuickSwitcher
          services={services}
          onClose={() => setSwitching(false)}
          onPick={(id) => {
            setSwitching(false)
            openService(id)
          }}
        />
      )}
    </div>
    </>)
}
