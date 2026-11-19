import { getLang, setLang, t } from '../../main/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WebviewTag } from 'electron'
import type { Item } from '../../main/connectors/types'
import { moveTo, recipeOf, serviceUrl, type Service, type Workspace } from '../../main/recipes'
import Inbox from './views/Inbox'
import Assistant, { type AgentTarget } from './views/Assistant'
import { describeStep } from '../../main/ai/steps'
import { ServiceMenu } from './views/ServiceMenu'
import type { AgentStep } from '../../main/ai/assistant'
import Accounts from './views/Accounts'
import Settings from './views/Settings'
import Services from './views/Services'
import SocialView from './views/SocialView'
import FindBar from './views/FindBar'
import { DownloadToasts } from './views/DownloadToasts'
import QuickSwitcher from './views/QuickSwitcher'
import LockScreen from './views/LockScreen'
import { Icon, ServiceIcon } from './ui'
import uboxLogo from './assets/ubox.svg'

type View = 'inbox' | 'assistant' | 'accounts' | 'settings' | 'services' | `service:${string}`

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
  badge,
  disabled
}: {
  icon: Parameters<typeof Icon>[0]['name']
  label: string
  onClick: () => void
  active?: boolean
  badge?: number
  disabled?: boolean
}): React.ReactNode {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative rounded-md p-1.5 disabled:opacity-40 ${active ? 'bg-white/25' : 'hover:bg-white/15'}`}
    >
      <Icon name={icon} />
      {badge ? (
        <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-red-500 px-1 text-[10px] leading-4 text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  )
}

export default function App(): React.ReactNode {
  const [lang, setLangState] = useState(getLang())
  // Switching language re-renders the whole tree; webviews keep running since their props do not change
  useEffect(
    () =>
      window.api.settings.onChanged((s) => {
        setLang(s.language)
        document.documentElement.lang = s.language
        setLangState(getLang())
      }),
    []
  )
  const [view, setView] = useState<View>('assistant')
  const [focusItem, setFocusItem] = useState<string | undefined>()
  const [agentTarget, setAgentTarget] = useState<AgentTarget | null>(null)
  /** Opens a section of the assistant's area (Cron, Model…) */
  const openAgent = (section: AgentTarget['section'], jobId?: string): void => {
    setAgentTarget({ section, jobId })
    setView('assistant')
  }
  const [search, setSearch] = useState('')
  const [inboxQuery, setInboxQuery] = useState('')
  const [services, setServices] = useState<Service[]>([])
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [savedWorkspace, setWorkspace] = useState(loadWorkspace)
  const [badges, setBadges] = useState<Record<string, number>>({})
  // Services that raised a notification since the user last opened them (for sites without a title count)
  const [fresh, setFresh] = useState<Record<string, boolean>>({})
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [aiError, setAiError] = useState<string | null>(null)
  // Last browser step of a running agent turn, shown over the webview it is driving
  const [agentStep, setAgentStep] = useState<AgentStep | null>(null)
  const [notificationsMuted, setNotificationsMuted] = useState(false)
  // Hibernated services have no webview at all, which is what frees their memory; the session stays on disk
  const [sleeping, setSleeping] = useState<ReadonlySet<string>>(new Set())
  /** Right-click panel of a service in the rail */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [naming, setNaming] = useState(false)
  const lastUsed = useRef(new Map<string, number>())
  const startedAt = useRef(Date.now())
  // null until the main process answers, so nothing flashes on screen before the lock appears
  const [locked, setLocked] = useState<boolean | null>(null)
  const [finding, setFinding] = useState(false)
  const [switching, setSwitching] = useState(false)
  const dragged = useRef<string | null>(null)
  const webviews = useRef(new Map<string, WebviewTag>())

  const reloadServices = useCallback(async () => {
    const [s, w] = await Promise.all([window.api.services.list(), window.api.workspaces.list()])
    setServices(s)
    setWorkspaces(w)
  }, [])

  useEffect(() => {
    void reloadServices()
    void window.api.lock.status().then((s) => setLocked(s.locked))
    void window.api.settings.get().then((r) => setNotificationsMuted(r.settings.notificationsMuted))
  }, [reloadServices])

  // Covers every way of arriving at a service, including the agent navigating there
  useEffect(() => {
    if (!view.startsWith('service:')) return
    const id = view.slice('service:'.length)
    lastUsed.current.set(id, Date.now())
    setSleeping((s) => {
      if (!s.has(id)) return s
      const next = new Set(s)
      next.delete(id)
      return next
    })
    return () => void lastUsed.current.set(id, Date.now())
  }, [view])

  const hibernate = (id: string): void => {
    setSleeping((s) => new Set(s).add(id))
    if (view === `service:${id}`) setView('assistant')
  }
  const wake = (id: string): void =>
    setSleeping((s) => {
      const next = new Set(s)
      next.delete(id)
      return next
    })

  useEffect(() => {
    const timer = setInterval(async () => {
      const minutes = (await window.api.settings.get()).settings.hibernateMinutes
      if (minutes <= 0) return
      const cutoff = Date.now() - minutes * 60_000
      const idle = services.filter(
        (s) => s.options.autoHibernate && view !== `service:${s.id}` && (lastUsed.current.get(s.id) ?? startedAt.current) < cutoff
      )
      if (idle.length) setSleeping((s) => new Set([...s, ...idle.map((x) => x.id)]))
    }, 30_000)
    return () => clearInterval(timer)
  }, [services, view])

  const toggleNotifications = (): void => {
    setNotificationsMuted(!notificationsMuted)
    void window.api.settings.update({ notificationsMuted: !notificationsMuted })
  }

  useEffect(() => {
    const refreshCounts = (): void => void window.api.items.counts().then(setCounts)
    refreshCounts()
    const offs = [
      window.api.items.onNew((items: Item[]) => {
        refreshCounts()
        setFresh((f) => ({ ...f, ...Object.fromEntries(items.filter((i) => i.kind === 'notification').map((i) => [i.accountId, true])) }))
      }),
      window.api.items.onUpdated(refreshCounts),
      window.api.ai.onError(setAiError),
      window.api.lock.onChanged(setLocked),
      window.api.onNavigate((t) => {
        // Cron now lives in the assistant's area
        if (t.view === 'automation') return openAgent('cron', t.itemId)
        setView(t.view as View)
        setFocusItem(t.itemId)
        if (t.view === 'assistant') setAgentStep(null)
      }),
      window.api.chat.onStep((s) => s.tool.startsWith('browser_') && setAgentStep(s))
    ]
    return () => offs.forEach((off) => off())
  }, [])

  const chooseWorkspace = (id: string): void => {
    setWorkspace(id)
    try {
      localStorage.setItem('workspace', id)
    } catch {
      // per-viewer convenience only
    }
  }

  const openService = (id: string): void => {
    setView(`service:${id}`)
    setFresh((f) => ({ ...f, [id]: false }))
  }

  const openItem = (item: Item): void => {
    const svc = services.find((s) => s.id === item.accountId) ?? services.find((s) => s.recipe === item.source)
    if (svc) openService(svc.id)
    else setView('services')
  }

  // A workspace deleted in the meantime falls back to showing everything
  const workspace = PRESETS.some((p) => p.id === savedWorkspace) || workspaces.some((w) => w.id === savedWorkspace) ? savedWorkspace : ALL
  const enabled = services.filter((s) => s.enabled)
  const preset = PRESETS.find((p) => p.id === workspace)
  const shown = enabled.filter((s) => (preset ? preset.recipes.includes(s.recipe) : !workspace || !s.workspaceId || s.workspaceId === workspace))
  const totalUnread = Object.values(counts).reduce((a, b) => a + b, 0)
  const current = view.startsWith('service:') ? services.find((s) => `service:${s.id}` === view) : undefined
  const currentView = current ? webviews.current.get(current.id) : undefined

  const runCommand = (name: string): void => {
    if (locked !== false) return
    if (name === 'lock') return void window.api.lock.now()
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
    void window.api.services.reorder(moveTo(services.map((s) => s.id), dragged.current, target)).then(reloadServices)
  }

  const commandRef = useRef(runCommand)
  commandRef.current = runCommand
  useEffect(() => window.api.onCommand((name) => commandRef.current(name)), [])
  useEffect(() => setFinding(false), [view])

  return (
    <>
    {locked && <LockScreen onUnlocked={() => setLocked(false)} />}
    {locked === false && <DownloadToasts />}
    {/* display:none rather than unmounting: webviews keep running and receive no keyboard input */}
    <div className={locked === false ? 'flex h-full flex-col' : 'hidden'}>
      {/* Three columns, as in Rambox: the navigation and search sit in the true centre whatever the side widths */}
      <header className="grid h-12 shrink-0 grid-cols-[1fr_minmax(0,40rem)_1fr] items-center gap-3 bg-indigo-600 px-3 text-white">
        <div className="flex items-center gap-2 font-semibold">
          <img src={uboxLogo} alt="" className="size-6 rounded-md ring-1 ring-white/40" />
          Ubox
        </div>
        <div className="flex min-w-0 items-center gap-1">
        <BarButton icon="back" label={t('Quay lại')} disabled={!currentView} onClick={() => currentView?.goBack()} />
        <BarButton icon="forward" label={t('Tiến tới')} disabled={!currentView} onClick={() => currentView?.goForward()} />
        <BarButton icon="reload" label={t('Tải lại')} disabled={!currentView} onClick={() => currentView?.reload()} />
        <BarButton
          icon="home"
          label={t('Trang chủ của dịch vụ')}
          disabled={!current}
          onClick={() => current && void currentView?.loadURL(serviceUrl(current))}
        />
        <form
          className="ml-2 flex min-w-0 flex-1 items-center gap-2 rounded-md bg-white/15 px-3 py-1.5 focus-within:bg-white/25"
          onSubmit={(e) => {
            e.preventDefault()
            setInboxQuery(search.trim())
            setView('inbox')
          }}
        >
          <Icon name="search" className="size-4 shrink-0 opacity-80" />
          <input
            aria-label={t('Tìm trong hộp thư')}
            className="w-full bg-transparent text-sm text-white placeholder:text-white/70 outline-none"
            placeholder={t('Tìm tin nhắn, thông báo…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        </div>
        <div className="flex items-center justify-end gap-1">
        <BarButton
          icon={notificationsMuted ? 'bellOff' : 'bell'}
          label={notificationsMuted ? t('Bật lại thông báo') : t('Tắt thông báo toàn app')}
          active={notificationsMuted}
          onClick={toggleNotifications}
        />
        <BarButton icon="inbox" label={t('Hộp thư hợp nhất')} active={view === 'inbox'} badge={totalUnread} onClick={() => setView('inbox')} />
        <BarButton icon="grid" label={t('Dịch vụ & Workspace')} active={view === 'services'} onClick={() => setView('services')} />
        <BarButton icon="user" label={t('Tài khoản')} active={view === 'accounts'} onClick={() => setView('accounts')} />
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
            {agentStep && (
              <span className="absolute top-0 right-0 size-2.5 animate-pulse rounded-full bg-amber-400 ring-2 ring-white" aria-label={t('Agent đang chạy')} />
            )}
          </button>
          <div className="h-px w-8 shrink-0 bg-slate-200" />
          {[
            { id: ALL, name: t('Tất cả dịch vụ'), mark: <Icon name="home" className="size-5 text-slate-600" /> },
            { id: '@google', name: 'Google Workspace', mark: <ServiceIcon source="gmail" name="Google Workspace" size="size-6" /> },
            { id: '@microsoft', name: 'Microsoft 365', mark: <MicrosoftMark /> },
            ...workspaces.map((w) => ({
              id: w.id,
              name: w.name,
              mark: <span className="text-sm font-semibold text-slate-600">{w.name.trim().charAt(0).toUpperCase() || 'W'}</span>
            }))
          ].map((w) => (
            <button
              key={w.id || 'all'}
              title={w.name}
              aria-label={w.name}
              aria-pressed={workspace === w.id}
              onClick={() => chooseWorkspace(w.id)}
              className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
                workspace === w.id ? 'bg-indigo-50 ring-2 ring-indigo-500' : 'bg-slate-50 hover:bg-slate-100'
              }`}
            >
              {w.mark}
            </button>
          ))}
          {naming ? (
            <input
              autoFocus
              aria-label={t('Tên workspace mới')}
              placeholder={t('Tên')}
              maxLength={40}
              className="w-12 shrink-0 rounded-md border border-indigo-500 bg-white px-1 py-1 text-xs outline-none"
              onBlur={() => setNaming(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNaming(false)
                if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                  void window.api.workspaces.add(e.currentTarget.value.trim()).then((w) => {
                    setNaming(false)
                    void reloadServices().then(() => chooseWorkspace(w.id))
                  })
                }
              }}
            />
          ) : (
            <button
              title={t('Tạo workspace')}
              aria-label={t('Tạo workspace')}
              onClick={() => setNaming(true)}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <Icon name="plus" className="size-4" />
            </button>
          )}
          <div className="h-px w-8 shrink-0 bg-slate-200" />
          {shown.map((s) => {
            const active = view === `service:${s.id}`
            return (
              <button
                key={s.id}
                title={`${s.name} (${recipeOf(s.recipe).name})${sleeping.has(s.id) ? ` · ${t('đang ngủ đông')}` : ''}`}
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
                } ${sleeping.has(s.id) ? 'opacity-40 grayscale' : ''}`}
              >
                <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} size="size-7" />
                {badges[s.id] ? (
                  <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-red-500 px-1 text-[10px] leading-4 text-white">
                    {badges[s.id] > 99 ? '99+' : badges[s.id]}
                  </span>
                ) : fresh[s.id] && !active ? (
                  <span className="absolute top-0 right-0 size-2.5 rounded-full bg-red-500 ring-2 ring-white" aria-label={t('Có thông báo mới')} />
                ) : null}
              </button>
            )
          })}
          <button
            title={t('Thêm dịch vụ')}
            aria-label={t('Thêm dịch vụ')}
            onClick={() => setView('services')}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-slate-400 hover:border-indigo-400 hover:text-indigo-500"
          >
            <Icon name="plus" />
          </button>
        </nav>
        {menu && services.some((s) => s.id === menu.id) && (
          <ServiceMenu
            service={services.find((s) => s.id === menu.id)!}
            at={menu}
            awake={!sleeping.has(menu.id)}
            onAwake={(awake) => (awake ? wake(menu.id) : hibernate(menu.id))}
            onSettings={() => {
              setMenu(null)
              setView('services')
            }}
            onChanged={() => void reloadServices()}
            onClose={() => setMenu(null)}
          />
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          {aiError && (
            <div className="flex items-center gap-3 bg-red-50 px-4 py-2 text-sm text-red-700">
              <span className="flex-1">{t('Lỗi AI: {error}', { error: aiError })}</span>
              <button onClick={() => openAgent('model')}>{t('Mở trang Model')}</button>
              <button onClick={() => setAiError(null)}>{t('Đóng')}</button>
            </div>
          )}
          <div className="relative min-h-0 flex-1">
            {view === 'inbox' && <Inbox key={inboxQuery} initialQuery={inboxQuery} focusItemId={focusItem} onOpenItem={openItem} />}
            {/* Stays mounted so a running agent turn survives the agent switching to a service's webview */}
            <div className={view === 'assistant' ? 'h-full' : 'hidden'}>
              <Assistant target={agentTarget} />
            </div>
            {view === 'accounts' && <Accounts />}
            {view === 'settings' && <Settings />}
            {view === 'services' && <Services services={services} workspaces={workspaces} onChanged={reloadServices} />}
            {/* Webviews of every enabled service stay mounted, even outside the current workspace,
                so pages keep running and raising notifications in the background */}
            {enabled.filter((s) => !sleeping.has(s.id)).map((s) => (
              <SocialView
                key={s.id}
                service={s}
                visible={view === `service:${s.id}`}
                onBadge={(n) => setBadges((b) => ({ ...b, [s.id]: n }))}
                onRef={(el) => (el ? webviews.current.set(s.id, el) : webviews.current.delete(s.id))}
              />
            ))}
            {finding && currentView && <FindBar view={currentView} onClose={() => setFinding(false)} />}
            {agentStep && view.startsWith('service:') && (
              <div className="absolute inset-x-0 bottom-4 z-10 mx-auto flex w-fit max-w-[90%] items-center gap-3 rounded-full bg-indigo-600 px-4 py-2 text-sm text-white shadow-lg">
                <span className="truncate">🤖 Agent: {describeStep(agentStep)}</span>
                <button className="rounded-full bg-white/20 px-2 hover:bg-white/30" onClick={() => void window.api.chat.stop()}>
                  {t('Dừng')}
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
      {switching && (
        <QuickSwitcher
          services={enabled}
          onClose={() => setSwitching(false)}
          onPick={(id) => {
            setSwitching(false)
            openService(id)
          }}
        />
      )}
    </div>
    </>
  )
}
