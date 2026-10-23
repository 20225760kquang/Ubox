import type { ReactNode } from 'react'
import type { Priority, Source } from '../../main/connectors/types'

export const SOURCE_LABEL: Record<Source, string> = {
  telegram: 'Telegram',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  linkedin: 'LinkedIn'
}

export const SOURCE_COLOR: Record<Source, string> = {
  telegram: 'bg-sky-500',
  facebook: 'bg-blue-600',
  instagram: 'bg-pink-500',
  threads: 'bg-neutral-800',
  linkedin: 'bg-cyan-700'
}

export const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: 'Gấp',
  needs_reply: 'Cần trả lời',
  fyi: 'Để biết',
  noise: 'Không quan trọng'
}

const PRIORITY_STYLE: Record<Priority, string> = {
  urgent: 'bg-red-100 text-red-700 ring-red-200',
  needs_reply: 'bg-amber-100 text-amber-800 ring-amber-200',
  fyi: 'bg-slate-100 text-slate-600 ring-slate-200',
  noise: 'bg-slate-50 text-slate-400 ring-slate-100'
}

export function PriorityBadge({ priority }: { priority: Priority | null }): ReactNode {
  if (!priority) return <span className="text-xs text-slate-400">đang phân loại…</span>
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${PRIORITY_STYLE[priority]}`}>
      {PRIORITY_LABEL[priority]}
    </span>
  )
}

export function SourceDot({ source }: { source: Source }): ReactNode {
  return <span className={`inline-block size-2.5 shrink-0 rounded-full ${SOURCE_COLOR[source]}`} title={SOURCE_LABEL[source]} />
}

export function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return 'vừa xong'
  if (s < 3600) return `${Math.floor(s / 60)} phút`
  if (s < 86400) return `${Math.floor(s / 3600)} giờ`
  return new Date(ts).toLocaleDateString('vi-VN')
}

export function Button({
  children,
  variant = 'primary',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }): ReactNode {
  const style = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700',
    secondary: 'bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50',
    danger: 'bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50'
  }[variant]
  return (
    <button
      {...props}
      className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${style} ${props.className ?? ''}`}
    >
      {children}
    </button>
  )
}

export const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500'
