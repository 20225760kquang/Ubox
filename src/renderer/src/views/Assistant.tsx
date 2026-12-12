import { t } from '../../../main/desktop/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage, Conversation } from '../../../main/desktop/db'
import type { AgentStep } from '../../../main/agent/core/agent_loop'
import { describeStep, NOTE } from '../../../main/agent/core/steps'
import { Button, Icon } from '../ui'
import Automation from './Automation'
import ChannelsPage from './agent/ChannelsPage'
import MemoryPage from './agent/MemoryPage'
import DashboardPage from './agent/DashboardPage'
import ModelPage from './agent/ModelPage'
import { isSafeHref, Markdown } from './Markdown'
import { Composer } from './Composer'
import Approvals from './agent/Approvals'
import { AllConversations, ConversationRow, SIDEBAR_CONVERSATIONS } from './Conversations'
import { api, onEvent } from '../api'
import { errorText } from './form'

const SUGGESTIONS = [
  'Theo dõi group Facebook tôi hay xem',
  'Nhắc tôi nộp báo cáo lúc 9h sáng thứ Hai',
  'Mở Facebook và cho tôi biết trên màn hình đang có gì'
]

/**
 * The turn's tool calls as one quiet, collapsed row (Hermes WebUI's "Activity" disclosure): the answer stays the
 * main thing to read, and the steps are one click away.
 */
function Activity({ steps, live }: { steps: AgentStep[]; live: boolean }): React.ReactNode {
  const tools = steps.filter((s) => s.tool !== NOTE).length
  if (!steps.length && !live) return null
  if (!steps.length) return <div className="mb-2 animate-pulse text-xs text-slate-400">{t('Đang suy nghĩ…')}</div>
  const last = steps[steps.length - 1]
  return (
    <details className="group/act mb-2 text-xs text-slate-500">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none hover:text-slate-700">
        <span className="transition-transform group-open/act:rotate-90">▸</span>
        <span className="truncate">
          {t('Hoạt động: {n} bước', { n: tools })}
          {live ? ` · ${describeStep(last)}` : ''}
        </span>
      </summary>
      <ul className="mt-1.5 space-y-0.5 border-l-2 border-slate-200 pl-3">
        {steps.map((s, i) => (
          <li key={i}>
            <div className="truncate">{describeStep(s)}</div>
            {s.view?.startsWith('data:image/') && <View src={s.view} />}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The page as the agent saw it after a step; click to enlarge */
function View({ src }: { src: string }): React.ReactNode {
  const [big, setBig] = useState(false)
  const label = t('Ảnh trang trợ lý đã nhìn')
  return (
    <button type="button" onClick={() => setBig(!big)} className={`mt-1 mb-1.5 block ${big ? 'w-full cursor-zoom-out' : 'w-48 cursor-zoom-in'}`} aria-label={label}>
      <img src={src} alt={label} className={`w-full rounded ring-1 ring-slate-200 ${big ? '' : 'h-28 object-cover object-top'}`} />
    </button>
  )
}

/** Screenshots the agent attached, each with the link it came from, so the user can check the answer at a glance. */
function Evidence({ steps }: { steps: AgentStep[] }): React.ReactNode {
  const [open, setOpen] = useState<number | null>(null)
  const shots = steps.flatMap((s) => (s.evidence?.image.startsWith('data:image/') ? [s.evidence] : []))
  if (!shots.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {shots.map((e, i) => {
        const big = open === i
        const where = e.url.replace(/^https?:\/\/(www\.)?/, '')
        return (
          <figure key={i} className={`overflow-hidden rounded-lg bg-white ring-1 ring-slate-200 ${big ? 'w-full' : 'w-56'}`}>
            <button
              type="button"
              onClick={() => setOpen(big ? null : i)}
              className={`block w-full ${big ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
              aria-label={big ? t('Thu nhỏ ảnh {n}', { n: i + 1 }) : t('Phóng to ảnh {n}', { n: i + 1 })}
            >
              <img src={e.image} alt={t('Ảnh {n}', { n: i + 1 })} className={big ? 'w-full' : 'h-32 w-full object-cover object-top'} />
            </button>
            <figcaption className="truncate px-2 py-1 text-xs text-slate-500" title={e.url}>
              {`${t('Ảnh {n}', { n: i + 1 })} · `}
              {isSafeHref(e.url) ? (
                <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                  {where}
                </a>
              ) : (
                where
              )}
            </figcaption>
          </figure>
        )
      })}
    </div>
  )
}

function CopyButton({ text }: { text: string }): React.ReactNode {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="mt-1 text-xs text-slate-400 opacity-0 group-hover:opacity-100 hover:text-slate-700 focus:opacity-100"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }
    >
      {copied ? t('Đã sao chép') : t('Sao chép')}
    </button>
  )
}
export type AgentSection = 'chat' | 'channels' | 'model' | 'memory' | 'cron' | 'dashboard'

/** A request from outside (a notification click, the 👁 button) to show a section, optionally focused on a job */
export interface AgentTarget {
  section: AgentSection
  jobId?: string
}

const SECTIONS: { id: AgentSection; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'channels', label: 'Kênh', icon: 'channels' },
  { id: 'model', label: 'Model', icon: 'chip' },
  { id: 'memory', label: 'Bộ nhớ', icon: 'book' },
  { id: 'cron', label: 'Cron', icon: 'clock' },
  { id: 'dashboard', label: 'Dashboard', icon: 'chart' }
]

/**
 * The agent's own area, laid out like the Hermes dashboard: its sections on top (chat, channels, model, memory,
 * cron), recent conversations below as in Claude. App-wide settings stay in the app's Settings.
 */
export default function Assistant({ target }: { target: AgentTarget | null }): React.ReactNode {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [view, setView] = useState<AgentSection | 'all'>('chat')
  const [cronFocus, setCronFocus] = useState<string | undefined>()
  useEffect(() => {
    if (!target) return
    setView(target.section)
    setCronFocus(target.jobId)
  }, [target])
  /** The conversation being answered; a new one gets its id from chat:started while the reply streams */
  const currentRef = useRef<string | null>(null)
  currentRef.current = current
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  busyRef.current = busy
  const [error, setError] = useState<string | null>(null)
  const [steps, setSteps] = useState<AgentStep[]>([])
  const [draft, setDraft] = useState('')
  const draftRef = useRef('')
  const scroller = useRef<HTMLDivElement>(null)
  /** Follow new text only while the user is at the bottom; reading further up while it streams stays put */
  const stick = useRef(true)

  // One more than shown, to know whether older conversations exist
  const reloadList = useCallback(() => void api.chat.list.query(SIDEBAR_CONVERSATIONS + 1).then(setConversations), [])

  useEffect(() => {
    reloadList()
    const offs = [
      onEvent('agent:step', (s) => setSteps((prev) => [...prev, s])),
      onEvent('chat:started', ({ conversationId, channel }) => {
        // A conversation started from Telegram only shows up in the list; it never takes over this window
        if (!channel) {
          currentRef.current = conversationId
          setCurrent(conversationId)
        }
        reloadList()
      }),
      onEvent('chat:updated', ({ conversationId }) => {
        reloadList()
        if (conversationId === currentRef.current && !busyRef.current) void api.chat.get.query(conversationId).then(setMessages)
      }),
      onEvent('chat:titled', reloadList),
      onEvent('chat:delta', ({ text, fresh }) => {
        if (fresh) {
          // A new model call: what it wrote before calling tools was a preamble, not the answer
          const note = draftRef.current.trim()
          if (note) setSteps((prev) => [...prev, { tool: NOTE, args: { text: note } }])
          draftRef.current = ''
        } else draftRef.current += text
        setDraft(draftRef.current)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [reloadList])

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [messages, busy, steps, draft])

  const resetDraft = (): void => {
    draftRef.current = ''
    setDraft('')
    setSteps([])
  }

  const open = async (id: string | null): Promise<void> => {
    setView('chat')
    setCurrent(id)
    setError(null)
    stick.current = true
    setMessages(id ? await api.chat.get.query(id) : [])
  }

  const ask = async (text: string, images: string[] = []): Promise<void> => {
    if ((!text.trim() && !images.length) || busy) return
    setMessages((m) => [...m, { role: 'user', content: text.trim(), ts: Date.now(), ...(images.length && { images }) }])
    setBusy(true)
    resetDraft()
    setError(null)
    stick.current = true
    try {
      const { conversationId } = await api.chat.send.mutate({ conversationId: current, text: text.trim(), images })
      setCurrent(conversationId)
      setMessages(await api.chat.get.query(conversationId))
    } catch (e) {
      const id = currentRef.current
      // A stopped reply is saved in the conversation (with any partial text), so show it there, not as an error
      if (/abort/i.test(String(e)) && id) setMessages(await api.chat.get.query(id))
      else setError(errorText(e))
    } finally {
      resetDraft()
      setBusy(false)
      reloadList()
    }
  }

  const rename = async (id: string, title: string): Promise<void> => {
    try {
      await api.chat.rename.mutate({ id, title })
    } catch (e) {
      setError(errorText(e))
    }
    reloadList()
  }

  const rowActions = { onOpen: (id: string) => void open(id), onRename: rename, onRemove: (id: string) => void remove(id) }

  const remove = async (id: string): Promise<void> => {
    await api.chat.remove.mutate(id)
    if (id === current) await open(null)
    reloadList()
  }

  return (
    <div className="flex h-full">
      <nav aria-label={t('Trợ lý Ubox')} className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
        <ul className="space-y-0.5 border-b border-slate-100 p-2">
          {SECTIONS.map((x) => (
            <li key={x.id}>
              <button
                aria-current={view === x.id || (x.id === 'chat' && view === 'all') ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm ${
                  view === x.id || (x.id === 'chat' && view === 'all') ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-700 hover:bg-slate-100'
                }`}
                title={x.id === 'chat' ? t('Cuộc trò chuyện mới') : undefined}
                onClick={() => {
                  // Chat starts a new conversation (Claude's "New chat"); older ones are under "Gần đây".
                  // While a reply is streaming it just returns to that conversation.
                  if (x.id === 'chat' && !busy) return void open(null)
                  setView(x.id)
                  if (x.id === 'cron') setCronFocus(undefined)
                }}
              >
                <Icon name={x.icon} className="size-4" />
                {t(x.label)}
              </button>
            </li>
          ))}
        </ul>
        <div className="px-4 pt-3 pb-1 text-xs font-medium text-slate-400">{t('Gần đây')}</div>
        <ul className="flex-1 overflow-y-auto px-2 pb-2">
          {conversations.slice(0, SIDEBAR_CONVERSATIONS).map((c) => (
            <ConversationRow key={c.id} c={c} active={view === 'chat' && c.id === current} {...rowActions} />
          ))}
          {conversations.length > SIDEBAR_CONVERSATIONS && (
            <li>
              <button
                className={`w-full rounded-md px-2 py-1.5 text-left text-sm ${view === 'all' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-100'}`}
                onClick={() => setView('all')}
              >
                {t('Xem tất cả')}
              </button>
            </li>
          )}
        </ul>
      </nav>

      <section className="flex min-w-0 flex-1 flex-col">
        {view === 'all' ? (
          <AllConversations current={current} onNew={() => void open(null)} {...rowActions} />
        ) : view === 'channels' ? (
          <ChannelsPage />
        ) : view === 'model' ? (
          <ModelPage />
        ) : view === 'memory' ? (
<MemoryPage />
        ) : view === 'cron' ? (
          <Automation key={cronFocus} focusJobId={cronFocus} onOpenConversation={(id) => void open(id)} />
        ) : view === 'dashboard' ? (
          <DashboardPage
            onOpenConversation={(id) => void open(id)}
            onOpenJob={(id) => {
              setCronFocus(id)
              setView('cron')
            }}
          />
        ) : (
          <>
        <div
          ref={scroller}
          className="flex-1 overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
        >
          <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
          {messages.length === 0 && !busy && (
            <div className="mx-auto mt-16 max-w-md text-center">
              <h2 className="text-lg font-semibold">{t('Trợ lý Ubox')}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {t('Nhờ trợ lý thao tác trực tiếp trên các dịch vụ bạn đã thêm, theo dõi group hay bài viết, hoặc nhắc việc theo lịch. Trước mỗi lần gửi tin, đăng bài hay thay đổi gì trên tài khoản, trợ lý sẽ hỏi bạn.')}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <Button key={s} variant="secondary" onClick={() => void ask(t(s))}>
                    {t(s)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="ml-auto flex w-fit max-w-[85%] flex-col items-end gap-1.5">
                {m.images && (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {m.images.map((src, j) => (
                      <img key={j} src={src} alt={t('Ảnh {n}', { n: j + 1 })} className="max-h-40 max-w-60 rounded-lg object-cover ring-1 ring-slate-200" />
                    ))}
                  </div>
                )}
                {m.content && <div className="rounded-2xl bg-indigo-600 px-4 py-2 text-sm whitespace-pre-wrap text-white">{m.content}</div>}
              </div>
            ) : (
              <div key={i} className="group">
                <Activity steps={m.steps ?? []} live={false} />
                {m.content && <Markdown text={m.content} done />}
                <Evidence steps={m.steps ?? []} />
                {m.stopped ? (
                  <p className="mt-1.5 text-sm text-slate-400">{t('Bạn đã dừng câu trả lời.')}</p>
                ) : (
                  <CopyButton text={m.content} />
                )}
              </div>
            )
          )}
          {busy && (
            <div>
              {(steps.length > 0 || !draft) && <Activity steps={steps} live />}
              {draft && <Markdown text={draft} done={false} className="md-live" />}
            </div>
          )}
          </div>
        </div>
        {error && (
          <div className="px-6 pb-2 text-sm text-red-600">
            {error}{' '}
            {/API key|model|nhà cung cấp|provider/i.test(error) && (
              <button className="underline" onClick={() => setView('model')}>
                {t('Mở trang Model')}
              </button>
            )}
          </div>
        )}
        <Approvals />
        <Composer busy={busy} onSend={(text, images) => void ask(text, images)} onStop={() => void api.chat.stop.mutate()} onError={setError} />
          </>
        )}
      </section>

    </div>
  )
}
