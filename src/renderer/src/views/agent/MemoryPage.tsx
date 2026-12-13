import { locale, t } from '../../../../shared/i18n'
import { useCallback, useEffect, useState } from 'react'
import { ArrowUp, Server, Trash2, UserRound, type LucideIcon } from 'lucide-react'
import { errorText, Page, StatusPill } from '../../ui/form'
import { api, onEvent, type Outputs } from '../../api'

type Target = 'user' | 'memory'
type MemoryState = Outputs['memory']['get']

const STORES: {
  target: Target
  title: string
  file: string
  hint: string
  icon: LucideIcon
  tone: string
}[] = [
  {
    target: 'user',
    title: 'About you',
    file: 'USER.md',
    hint: 'vai trò, sở thích, cách bạn muốn được trả lời',
    icon: UserRound,
    tone: 'bg-indigo-50 text-indigo-700'
  },
  {
    target: 'memory',
    title: 'About your setup',
    file: 'MEMORY.md',
    hint: 'dịch vụ, tài khoản dùng làm gì, đặc điểm từng nền tảng',
    icon: Server,
    tone: 'bg-green-100 text-green-700'
  }
]

/** Entries past this many are folded behind "show more", so a full store does not push the second one off screen */
const FOLD = 5

/** One memory file as Claude Project shows its memory: when it changed, how full it is, its entries, and a box to ask for a change. */
function Store({ data, target, limit, reload }: { data: MemoryState['user']; target: (typeof STORES)[number]; limit: number; reload: () => void }): React.ReactNode {
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const [all, setAll] = useState(false)
  const share = data.size / limit
  const Icon = target.icon

  const send = (): void => {
    const request = ask.trim()
    if (!request || busy) return
    setBusy(true)
    setNote(null)
    api.memory.change
      .mutate({ target: target.target, request })
      .then(
        (reply) => {
          setAsk('')
          setNote({ text: reply, error: false })
        },
        (e: unknown) => setNote({ text: errorText(e), error: true })
      )
      .finally(() => setBusy(false))
  }
  // Reload either way: the main process emits memory:changed only for the agent's edits, and a failed delete means the list is stale
  const remove = (entry: string): void => {
    if (!confirm(t('Xoá mục này khỏi {file}? Ubox sẽ không còn nhớ nó.', { file: target.file }))) return
    setNote(null)
    void api.memory.remove
      .mutate({ target: target.target, entry })
      .catch((e: unknown) => setNote({ text: errorText(e), error: true }))
      .finally(reload)
  }

  const shown = all ? data.entries : data.entries.slice(0, FOLD)
  return (
    <article className="space-y-5 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex items-center gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${target.tone}`}>
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{target.title}</h2>
          <p className="text-sm text-slate-500">
            {target.file} · {t(target.hint)}
          </p>
        </div>
        {share > 0.9 && <StatusPill tone="warn">{t('Gần đầy')}</StatusPill>}
      </div>

      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Last updated</dt>
          <dd className="font-medium">
            {data.updatedAt
              ? new Date(data.updatedAt).toLocaleDateString(locale(), {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                })
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t('Dung lượng')}</dt>
          <dd className="font-medium tabular-nums">
            {t('{used} / {limit} ký tự', {
              used: data.size.toLocaleString(locale()),
              limit: limit.toLocaleString(locale())
            })}
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={limit}
              aria-valuenow={data.size}
              aria-label={t('Dung lượng')}
            >
              <div className={`h-full rounded-full ${share > 0.9 ? 'bg-amber-500' : 'bg-indigo-600'}`} style={{ width: `${Math.min(100, share * 100)}%` }} />
            </div>
          </dd>
        </div>
      </dl>

      <div>
        <div className="text-xs text-slate-500">{t('Details · {n} mục', { n: data.entries.length })}</div>
        {data.entries.length === 0 && <p className="py-3 text-sm text-slate-400">{t('Chưa có gì. Ubox tự ghi khi bạn dặn nó, hoặc nhắn ở ô dưới.')}</p>}
        <ul className="divide-y divide-slate-100">
          {shown.map((e) => (
            <li key={e} className="group flex items-start gap-3 py-2.5">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden />
              <p className="flex-1 text-sm whitespace-pre-wrap">{e}</p>
              <button
                type="button"
                aria-label={t('Xoá mục')}
                className="rounded-md p-1.5 text-slate-400 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100"
                onClick={() => remove(e)}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        {data.entries.length > FOLD && (
          <button type="button" className="mt-1 text-sm font-medium text-indigo-700 hover:underline" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('Thu gọn') : t('Xem thêm {n} mục', { n: data.entries.length - FOLD })}
          </button>
        )}
      </div>

      <form
        className="flex items-center gap-2 rounded-full bg-slate-50 py-1.5 pr-1.5 pl-4 ring-1 ring-slate-200 focus-within:ring-indigo-500"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          id={`memory-ask-${target.target}`}
          aria-label={t('Nhắn Ubox sửa {file}', { file: target.file })}
          className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none"
          placeholder="Tell Ubox what to change"
          value={ask}
          disabled={busy}
          onChange={(e) => setAsk(e.target.value)}
        />
        <button
          type="submit"
          aria-label={t('Gửi')}
          disabled={busy || !ask.trim()}
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white disabled:opacity-40"
        >
          <ArrowUp className={`size-4 ${busy ? 'animate-pulse' : ''}`} aria-hidden />
        </button>
      </form>
      {note && (
        <p role={note.error ? 'alert' : 'status'} className={`text-sm ${note.error ? 'text-red-600' : 'text-slate-600'}`}>
          {note.text}
        </p>
      )}
    </article>
  )
}

/** What the agent carries into every session (Hermes' USER.md and MEMORY.md), read and changed the Claude Project way. */
export default function MemoryPage(): React.ReactNode {
  const [data, setData] = useState<MemoryState | null>(null)
  const load = useCallback(() => void api.memory.get.query().then(setData), [])
  useEffect(() => {
    load()
    return onEvent('memory:changed', load)
  }, [load])

  return (
    <Page title="Memory" description={t('Những gì Ubox nhớ về bạn và về các tài khoản, mang vào mọi cuộc trò chuyện.')}>
      {data && STORES.map((s) => <Store key={s.target} target={s} data={data[s.target]} limit={data.limits[s.target]} reload={load} />)}
    </Page>
  )
}
