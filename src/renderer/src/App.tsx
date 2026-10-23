import { useEffect, useState } from 'react'
import type { Source } from '../../main/connectors/types'
import type { SocialService } from '../../main/connectors/social'
import Inbox from './views/Inbox'
import Assistant from './views/Assistant'
import Accounts from './views/Accounts'
import Settings from './views/Settings'
import SocialView from './views/SocialView'
import { SourceDot } from './ui'

type View = 'inbox' | 'assistant' | 'accounts' | 'settings' | `social:${Source}`
type Service = SocialService & { partition: string }

export default function App(): React.ReactNode {
  const [view, setView] = useState<View>('inbox')
  const [focusItem, setFocusItem] = useState<string | undefined>()
  const [services, setServices] = useState<Service[]>([])
  const [badges, setBadges] = useState<Record<string, number>>({})
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [aiError, setAiError] = useState<string | null>(null)

  useEffect(() => {
    void window.api.social.services().then(setServices)
    const refreshCounts = (): void => void window.api.items.counts().then(setCounts)
    refreshCounts()
    const offs = [
      window.api.items.onNew(refreshCounts),
      window.api.items.onUpdated(refreshCounts),
      window.api.ai.onError(setAiError),
      window.api.onNavigate((t) => {
        setView(t.view as View)
        setFocusItem(t.itemId)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [])

  const openSocial = (source: Source): void => setView(`social:${source}`)
  const totalUnread = Object.values(counts).reduce((a, b) => a + b, 0)

  const nav = (id: View, label: string, badge?: number, dot?: Source): React.ReactNode => (
    <button
      key={id}
      onClick={() => setView(id)}
      className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${
        view === id ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      {dot && <SourceDot source={dot} />}
      <span className="flex-1 truncate">{label}</span>
      {badge ? <span className="rounded-full bg-red-500 px-1.5 text-xs text-white">{badge}</span> : null}
    </button>
  )

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col gap-1 border-r border-slate-200 bg-white p-3">
        <div className="mb-3 px-3 text-lg font-semibold">Unify Inbox</div>
        {nav('inbox', 'Hộp thư', totalUnread)}
        {nav('assistant', 'Trợ lý AI')}
        <div className="mt-4 mb-1 px-3 text-xs font-medium tracking-wide text-slate-400 uppercase">Mạng xã hội</div>
        {services.map((s) => nav(`social:${s.source}`, s.name, badges[s.source], s.source))}
        <div className="flex-1" />
        {nav('accounts', 'Tài khoản')}
        {nav('settings', 'Cài đặt')}
      </aside>

      <main className="relative min-w-0 flex-1">
        {aiError && (
          <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-3 bg-red-50 px-4 py-2 text-sm text-red-700">
            <span className="flex-1">Lỗi AI: {aiError}</span>
            <button onClick={() => setAiError(null)}>Đóng</button>
          </div>
        )}
        {view === 'inbox' && <Inbox focusItemId={focusItem} onOpenSocial={openSocial} />}
        {view === 'assistant' && <Assistant />}
        {view === 'accounts' && <Accounts services={services} />}
        {view === 'settings' && <Settings onSaved={() => void window.api.social.services().then(setServices)} />}
        {/* Webviews stay mounted so pages keep running and raising notifications in the background */}
        {services.map((s) => (
          <SocialView
            key={s.source}
            service={s}
            visible={view === `social:${s.source}`}
            onBadge={(n) => setBadges((b) => ({ ...b, [s.source]: n }))}
          />
        ))}
      </main>
    </div>
  )
}
