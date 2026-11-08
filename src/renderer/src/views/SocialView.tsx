import { useEffect, useRef } from 'react'
import type { WebviewTag } from 'electron'
import { partitionFor, recipeOf, type Service } from '../../../main/recipes'

/** Parses the unread count sites put in the tab title, e.g. "(3) Facebook". */
export function badgeFromTitle(title: string): number {
  const m = /^\((\d+)\+?\)/.exec(title.trim())
  return m ? Number(m[1]) : 0
}

export default function SocialView({
  service,
  visible,
  onBadge,
  onRef
}: {
  service: Service
  visible: boolean
  onBadge: (n: number) => void
  /** Hands the webview to the navbar's back/forward/reload/home buttons */
  onRef: (el: WebviewTag | null) => void
}): React.ReactNode {
  const ref = useRef<HTMLWebViewElement>(null)
  const cb = useRef({ onBadge, onRef })
  cb.current = { onBadge, onRef }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    cb.current.onRef(el as unknown as WebviewTag)
    const onTitle = (e: Event): void => cb.current.onBadge(badgeFromTitle((e as Event & { title: string }).title))
    el.addEventListener('page-title-updated', onTitle)
    return () => {
      el.removeEventListener('page-title-updated', onTitle)
      cb.current.onRef(null)
    }
  }, [])

  return (
    <div className={`absolute inset-0 flex-col ${visible ? 'flex' : 'hidden'}`}>
      <webview
        ref={ref}
        src={service.url ?? recipeOf(service.recipe).url}
        partition={partitionFor(service.id)}
        allowpopups={"true" as unknown as boolean}
        className="flex-1"
      />
    </div>
  )
}
