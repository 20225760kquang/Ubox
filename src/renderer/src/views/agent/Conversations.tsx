import { t } from '../../../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../../main/desktop/db'
import { Button, timeAgo } from '../../ui'
import { api, onEvent } from '../../api'

/** The sidebar shows this many; older conversations are on the "all conversations" page, as in Claude. */
export const SIDEBAR_CONVERSATIONS = 15

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()

export interface RowActions {
  onOpen: (id: string) => void
  onRename: (id: string, title: string) => Promise<void>
  onRemove: (id: string) => void
}

/** One conversation: click to open, double-click or ⋯ → Đổi tên to rename in place, ⋯ → Xoá. */
export function ConversationRow({
  c,
  active = false,
  wide = false,
  onOpen,
  onRename,
  onRemove
}: { c: Conversation; active?: boolean; wide?: boolean } & RowActions): React.ReactNode {
  const [editing, setEditing] = useState(false)
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menu])

  const save = (value: string): void => {
    setEditing(false)
    const t = value.replace(/\s+/g, ' ').trim()
    if (t && t !== c.title) void onRename(c.id, t)
  }

  return (
    <li ref={box} className={`group relative flex items-center rounded-md ${active ? 'bg-indigo-50' : 'hover:bg-slate-100'} ${wide ? 'border-b border-slate-100' : ''}`}>
      {editing ? (
        <input
          autoFocus
          aria-label={t('Tên cuộc trò chuyện')}
          defaultValue={c.title}
          maxLength={100}
          className="m-1 min-w-0 flex-1 rounded border border-indigo-500 bg-white px-1.5 py-1 text-sm outline-none"
          onFocus={(e) => e.target.select()}
          onBlur={(e) => save(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save(e.currentTarget.value)
            if (e.key === 'Escape') setEditing(false)
          }}
        />
      ) : (
        <button
          onClick={() => onOpen(c.id)}
          onDoubleClick={() => setEditing(true)}
          title={c.title}
          className={`flex min-w-0 flex-1 items-baseline gap-3 px-2 text-left text-sm ${wide ? 'py-3' : 'py-1.5'} ${active ? 'text-indigo-700' : 'text-slate-700'}`}
        >
          <span className="min-w-0 flex-1 truncate">{c.title}</span>
          {c.channel === 'telegram' && (
            <span title={t('Trò chuyện qua bot Telegram')} className="shrink-0 text-xs text-slate-400">
              Telegram
            </span>
          )}
          {wide && <span className="shrink-0 text-xs text-slate-400 group-hover:invisible">{timeAgo(c.updatedAt)}</span>}
        </button>
      )}
      {!editing && (
        <button
          aria-label={t('Tuỳ chọn cho "{title}"', { title: c.title })}
          aria-expanded={menu}
          className={`px-2 text-slate-400 hover:text-slate-700 focus:opacity-100 ${menu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} ${wide ? 'absolute right-1' : ''}`}
          onClick={() => setMenu((m) => !m)}
        >
          ⋯
        </button>
      )}
      {menu && (
        <div className="absolute top-full right-0 z-20 mt-1 w-36 rounded-lg bg-white p-1 text-sm shadow-lg ring-1 ring-slate-200">
          <button
            className="w-full rounded px-2 py-1 text-left hover:bg-slate-100"
            onClick={() => {
              setMenu(false)
              setEditing(true)
            }}
          >
            {t('Đổi tên')}
          </button>
          <button
            className="w-full rounded px-2 py-1 text-left text-red-600 hover:bg-red-50"
            onClick={() => {
              setMenu(false)
              onRemove(c.id)
            }}
          >
            {t('Xoá')}
          </button>
        </div>
      )}
    </li>
  )
}

/** Every conversation, newest first, searchable by name (accents ignored). */
export function AllConversations({ current, onNew, ...actions }: { current: string | null; onNew: () => void } & RowActions): React.ReactNode {
  const [list, setList] = useState<Conversation[] | null>(null)
  const [query, setQuery] = useState('')

  const reload = (): void => void api.chat.list.query(1000).then(setList)
  useEffect(() => {
    reload()
    return onEvent('chat:titled', reload)
  }, [])

  const q = fold(query.trim())
  const shown = (list ?? []).filter((c) => fold(c.title).includes(q))

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-6 py-8">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-xl font-semibold">{t('Tất cả cuộc trò chuyện')}</h2>
          <Button onClick={onNew}>{t('+ Cuộc trò chuyện mới')}</Button>
        </div>
        <input
          aria-label={t('Tìm cuộc trò chuyện')}
          className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          placeholder={t('Tìm theo tên…')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p className="mt-3 text-xs text-slate-400">
          {list === null ? t('Đang tải…') : q ? t('{shown}/{total} cuộc trò chuyện khớp', { shown: shown.length, total: list.length }) : t('{n} cuộc trò chuyện', { n: list.length })}
        </p>
        <ul className="mt-2">
          {shown.map((c) => (
            <ConversationRow
              key={c.id}
              c={c}
              wide
              active={c.id === current}
              {...actions}
              onRename={async (id, title) => {
                await actions.onRename(id, title)
                reload()
              }}
              onRemove={(id) => {
                actions.onRemove(id)
                setList((l) => l?.filter((x) => x.id !== id) ?? null)
              }}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}
