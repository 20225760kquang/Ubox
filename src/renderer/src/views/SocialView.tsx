import { useEffect, useRef } from 'react'
import type { WebviewTag } from 'electron'
import type { SocialService } from '../../../main/connectors/social'

/** Parses the unread count sites put in the tab title, e.g. "(3) Facebook". */
export function badgeFromTitle(title: string): number {
  const m = /^\((\d+)\+?\)/.exec(title.trim())
  return m ? Number(m[1]) : 0
}

export default function SocialView({
  service,
  visible,
  onBadge
}: {
  service: SocialService & { partition: string }
  visible: boolean
  onBadge: (n: number) => void
}): React.ReactNode {
  const ref = useRef<HTMLWebViewElement>(null)
  const onBadgeRef = useRef(onBadge)
  onBadgeRef.current = onBadge

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onTitle = (e: Event): void => onBadgeRef.current(badgeFromTitle((e as Event & { title: string }).title))
    el.addEventListener('page-title-updated', onTitle)
    return () => el.removeEventListener('page-title-updated', onTitle)
  }, [])

  return (
    <div className={`absolute inset-0 flex-col ${visible ? 'flex' : 'hidden'}`}>
      <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 text-sm">
        <span className="font-medium">{service.name}</span>
        <span className="text-slate-400">· đăng nhập trực tiếp trên trang; app chỉ ghi nhận thông báo trang hiển thị</span>
        <div className="flex-1" />
        <button className="text-slate-500 hover:text-slate-800" onClick={() => (ref.current as unknown as WebviewTag | null)?.reload()}>
          Tải lại
        </button>
      </div>
      <webview ref={ref} src={service.url} partition={service.partition} allowpopups className="flex-1" />
    </div>
  )
}
