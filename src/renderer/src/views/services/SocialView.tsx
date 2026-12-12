import { t } from '../../../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { DidFailLoadEvent, WebviewTag } from 'electron'
import { partitionFor, serviceUrl, type Service } from '../../../../shared/recipes'
import { Button } from '../../ui'
import { onEvent } from '../../api'

/** Parses the unread count sites put in the tab title, e.g. "(3) Facebook". */
export function badgeFromTitle(title: string): number {
  const m = /^\((\d+)\+?\)/.exec(title.trim())
  return m ? Number(m[1]) : 0
}

/** Chromium's code for a navigation replaced by another one, which is not a failure. */
const ERR_ABORTED = -3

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
    const offCrash = onEvent('service:crashed', (id, reason) => id === service.id && setFailure(t('Trang của dịch vụ đã dừng đột ngột ({reason}).', { reason })))
    return () => {
      el.removeEventListener('page-title-updated', onTitle)
      el.removeEventListener('did-fail-load', onFail)
      el.removeEventListener('did-navigate', onLoaded)
      offCrash()
      cb.current.onRef(null)
    }
  }, [attempt, service.id])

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
