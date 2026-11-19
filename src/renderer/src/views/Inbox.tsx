import { locale, t } from '../../../main/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Item, Priority, Source } from '../../../main/connectors/types'
import { Button, inputClass, PriorityBadge, PRIORITY_LABEL, SOURCE_LABEL, SourceDot, timeAgo } from '../ui'

const SOURCES = Object.keys(SOURCE_LABEL) as Source[]
const PRIORITIES = Object.keys(PRIORITY_LABEL) as Priority[]

export default function Inbox({
  initialQuery = '',
  focusItemId,
  onOpenItem
}: {
  /** From the navbar search box */
  initialQuery?: string
  focusItemId?: string
  onOpenItem: (item: Item) => void
}): React.ReactNode {
  const [items, setItems] = useState<Item[]>([])
  const [source, setSource] = useState<Source | ''>('')
  const [priority, setPriority] = useState<Priority | ''>('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [query, setQuery] = useState(initialQuery)
  const [selected, setSelected] = useState<Item | null>(null)

  const load = useCallback(async () => {
    const list = query.trim()
      ? await window.api.items.search(query)
      : await window.api.items.list({
          source: source || undefined,
          priority: priority || undefined,
          unreadOnly,
          limit: 100
        })
    setItems(list)
  }, [query, source, priority, unreadOnly])

  useEffect(() => {
    void load()
    const offs = [window.api.items.onNew(() => void load()), window.api.items.onUpdated(() => void load())]
    return () => offs.forEach((off) => off())
  }, [load])

  // Select the item a reminder pointed at, once, as soon as it is in the list
  const appliedFocus = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!focusItemId || appliedFocus.current === focusItemId) return
    const it = items.find((i) => i.id === focusItemId)
    if (it) {
      appliedFocus.current = focusItemId
      setSelected(it)
    }
  }, [focusItemId, items])

  return (
    <div className="flex h-full">
      <section className="flex w-[26rem] shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="space-y-2 border-b border-slate-200 p-3">
          <input
            className={inputClass}
            placeholder={t('Tìm kiếm (không cần dấu)…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="flex gap-2 text-sm">
            <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value as Source | '')}>
              <option value="">{t('Mọi nguồn')}</option>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </select>
            <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value as Priority | '')}>
              <option value="">{t('Mọi mức')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(PRIORITY_LABEL[p])}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
            {t('Chỉ chưa đọc')}
          </label>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {items.length === 0 && (
            <li className="p-6 text-center text-sm text-slate-400">
              {t('Chưa có gì. Kết nối Telegram ở mục Tài khoản hoặc thêm dịch vụ ở thanh bên.')}
            </li>
          )}
          {items.map((it) => (
            <li key={it.id}>
              <button
                onClick={() => setSelected(it)}
                className={`block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${
                  selected?.id === it.id ? 'bg-indigo-50' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <SourceDot source={it.source} />
                  <span className={`flex-1 truncate text-sm ${it.unread ? 'font-semibold' : ''}`}>{it.threadTitle}</span>
                  <span className="text-xs text-slate-400">{timeAgo(it.ts)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                  <span className="text-slate-500">{it.sender}: </span>
                  {it.text}
                </p>
                {!it.fromMe && (
                  <div className="mt-1.5">
                    <PriorityBadge priority={it.priority} />
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {selected ? (
        <ThreadPane key={selected.id} item={selected} onOpenItem={onOpenItem} onChanged={load} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">{t('Chọn một mục để xem')}</div>
      )}
    </div>
  )
}

function ThreadPane({
  item,
  onOpenItem,
  onChanged
}: {
  item: Item
  onOpenItem: (item: Item) => void
  onChanged: () => void
}): React.ReactNode {
  const [thread, setThread] = useState<Item[]>([])
  const [draft, setDraft] = useState('')
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isMessage = item.kind === 'message'

  useEffect(() => {
    const load = (): void => void window.api.items.thread(item.source, item.threadId).then(setThread)
    load()
    void window.api.items.markThreadRead(item.source, item.threadId).then(onChanged)
    return window.api.items.onNew((items) => {
      if (items.some((it) => it.source === item.source && it.threadId === item.threadId)) load()
    })
  }, [item.source, item.threadId]) // eslint-disable-line react-hooks/exhaustive-deps

  const makeDraft = async (): Promise<void> => {
    setBusy('draft')
    setError(null)
    try {
      setDraft(await window.api.ai.draft(item.id, instruction || undefined))
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(null)
    }
  }

  const sendDraft = async (): Promise<void> => {
    setBusy('send')
    setError(null)
    try {
      await window.api.sendDirect(item.source, item.threadId, draft)
      setDraft('')
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(null)
    }
  }

  const copyAndOpen = async (): Promise<void> => {
    await navigator.clipboard.writeText(draft)
    onOpenItem(item)
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <SourceDot source={item.source} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{item.threadTitle}</div>
          <div className="text-xs text-slate-500">{SOURCE_LABEL[item.source]}</div>
        </div>
        {item.source !== 'telegram' && (
          <Button variant="secondary" onClick={() => onOpenItem(item)}>
            {t('Mở {name}', { name: SOURCE_LABEL[item.source] })}
          </Button>
        )}
      </header>

      {item.priorityReason && (
        <div className="flex items-center gap-2 border-b border-slate-200 bg-amber-50/50 px-5 py-2 text-sm text-slate-700">
          <PriorityBadge priority={item.priority} />
          <span>{item.priorityReason}</span>
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {thread.map((m) => (
          <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : ''}`}>
            <div
              className={`max-w-[75%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                m.fromMe ? 'bg-indigo-600 text-white' : 'bg-white ring-1 ring-slate-200'
              } ${m.id === item.id ? 'ring-2 ring-amber-400' : ''}`}
            >
              {!m.fromMe && <div className="mb-0.5 text-xs font-medium text-slate-500">{m.sender}</div>}
              {m.text}
              <div className={`mt-1 text-[11px] ${m.fromMe ? 'text-indigo-200' : 'text-slate-400'}`}>
                {new Date(m.ts).toLocaleString(locale())}
              </div>
            </div>
          </div>
        ))}
      </div>

      {isMessage && (
        <footer className="space-y-2 border-t border-slate-200 bg-white p-4">
          <div className="flex gap-2">
            <input
              className={inputClass}
              placeholder={t('Gợi ý cho AI (tuỳ chọn), ví dụ: từ chối khéo, hẹn thứ 6')}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
            />
            <Button variant="secondary" disabled={busy !== null} onClick={makeDraft}>
              {busy === 'draft' ? t('Đang soạn…') : t('AI soạn nháp')}
            </Button>
          </div>
          <textarea
            className={`${inputClass} h-24 resize-none`}
            placeholder={t('Nhập tin nhắn hoặc để AI soạn nháp, sửa lại rồi bấm gửi')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {error && <div className="text-sm text-red-600">{error}</div>}
          <div className="flex justify-end gap-2">
            {item.source === 'telegram' ? (
              <Button disabled={!draft.trim() || busy !== null} onClick={sendDraft}>
                {busy === 'send' ? t('Đang gửi…') : t('Duyệt & gửi')}
              </Button>
            ) : (
              <Button disabled={!draft.trim()} onClick={copyAndOpen}>
                {t('Sao chép & mở {name}', { name: SOURCE_LABEL[item.source] })}
              </Button>
            )}
          </div>
        </footer>
      )}
      {!isMessage && (
        <footer className="flex items-center justify-between border-t border-slate-200 bg-white p-4 text-sm text-slate-500">
          {t('Thông báo được ghi nhận từ trang {name}. Thao tác trả lời thực hiện trực tiếp trên trang.', { name: SOURCE_LABEL[item.source] })}
          <Button onClick={() => onOpenItem(item)}>{t('Mở {name}', { name: SOURCE_LABEL[item.source] })}</Button>
        </footer>
      )}
    </section>
  )
}
