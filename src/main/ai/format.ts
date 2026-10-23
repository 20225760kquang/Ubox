import type { Item } from '../connectors/types'

const fmtTime = (ts: number): string => {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Compact one-line rendering of an item for prompts. */
export function itemLine(it: Item, ref: string = it.id): string {
  const flags = [it.unread ? 'chưa đọc' : '', it.priority ?? ''].filter(Boolean).join(', ')
  const text = it.text.replace(/\s+/g, ' ').slice(0, 500)
  return `[${ref}] ${fmtTime(it.ts)} · ${it.source} · ${it.threadTitle} · ${it.sender}: ${text}${flags ? ` (${flags})` : ''}`
}
