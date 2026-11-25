import { t } from '../../../main/desktop/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DidFailLoadEvent, WebviewTag } from 'electron'
import { partitionFor, serviceUrl, type Service } from '../../../main/desktop/recipes'
import { Button } from '../ui'

/** Parses the unread count sites put in the tab title, e.g. "(3) Facebook". */
export function badgeFromTitle(title: string): number {
  const m = /^\((\d+)\+?\)/.exec(title.trim())
  return m ? Number(m[1]) : 0
}

/** Chromium's code for a navigation replaced by another one, which is not a failure. */
const ERR_ABORTED = -3
/** Shorter looks are scrolling past, not interest */
const MIN_DWELL_MS = 5000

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
  const [failure, setFailure] = useState<string | null>(null)
  // Changing this recreates the webview: the one reload that also works after its process crashed
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    cb.current.onRef(el as unknown as WebviewTag)
    const onTitle = (e: Event): void => cb.current.onBadge(badgeFromTitle((e as Event & { title: string }).title))
    const onFail = (e: Event): void => {
      const { isMainFrame, errorCode, errorDescription } = e as DidFailLoadEvent
      if (isMainFrame && errorCode !== ERR_ABORTED) setFailure(t('Không tải được trang: {error} ({code})', { error: errorDescription, code: errorCode }))
    }
    const onLoaded = (): void => setFailure(null)
    el.addEventListener('page-title-updated', onTitle)
    el.addEventListener('did-fail-load', onFail)
    el.addEventListener('did-navigate', onLoaded)
    const offCrash = window.api.services.onCrashed((id, reason) => id === service.id && setFailure(t('Trang của dịch vụ đã dừng đột ngột ({reason}).', { reason })))
    return () => {
      el.removeEventListener('page-title-updated', onTitle)
      el.removeEventListener('did-fail-load', onFail)
      el.removeEventListener('did-navigate', onLoaded)
      offCrash()
      cb.current.onRef(null)
    }
  }, [attempt, service.id])

  // Behaviour learning: how long each page stays on screen (metadata only; main drops it when learning is off)
  const page = useRef<{ url: string; title: string; start: number } | null>(null)
  const shown = useRef(visible)
  const flush = useCallback((): void => {
    const p = page.current
    page.current = null
    if (p && Date.now() - p.start >= MIN_DWELL_MS)
      void window.api.activity.log({ serviceId: service.id, url: p.url, title: p.title, dwellMs: Date.now() - p.start })
  }, [service.id])
  const begin = useCallback((): void => {
    flush()
    const el = ref.current as unknown as WebviewTag | null
    if (!el || !shown.current || document.hidden) return
    try {
      page.current = { url: el.getURL(), title: el.getTitle().replace(/^\(\d+\+?\)\s*/, ''), start: Date.now() }
    } catch {
      // not attached yet
    }
  }, [flush])
  useEffect(() => {
    shown.current = visible
    if (visible) begin()
    else flush()
  }, [visible, begin, flush])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onNav = (e: Event): void => {
      if ((e as Event & { isMainFrame?: boolean }).isMainFrame === false) return
      begin()
    }
    const onTitle = (e: Event): void => {
      if (page.current) page.current.title = (e as Event & { title: string }).title.replace(/^\(\d+\+?\)\s*/, '')
    }
    const onVisibility = (): void => {
      if (document.hidden) flush()
      else if (shown.current) begin()
    }
    el.addEventListener('did-navigate', onNav)
    el.addEventListener('did-navigate-in-page', onNav)
    el.addEventListener('page-title-updated', onTitle)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      el.removeEventListener('did-navigate', onNav)
      el.removeEventListener('did-navigate-in-page', onNav)
      el.removeEventListener('page-title-updated', onTitle)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [attempt, begin, flush])

  const retry = (): void => {
    setFailure(null)
    setAttempt((n) => n + 1)
  }

  return (
    <div className={`absolute inset-0 flex-col ${visible ? 'flex' : 'hidden'}`}>
      {failure && (
        <div role="alert" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-slate-50 p-8 text-center">
          <h2 className="text-lg font-semibold">{t('{name} gặp sự cố', { name: service.name })}</h2>
          <p className="max-w-md text-sm text-slate-500">{failure}</p>
          <Button onClick={retry}>{t('Tải lại')}</Button>
        </div>
      )}
      <webview
        key={attempt}
        ref={ref}
        src={serviceUrl(service)}
        partition={partitionFor(service.id)}
        allowpopups={"true" as unknown as boolean}
        className="flex-1"
      />
    </div>
  )
}
