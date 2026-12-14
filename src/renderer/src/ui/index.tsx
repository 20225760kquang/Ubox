import { locale, t } from '../../../shared/i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_ICON_CHARS, type Source } from '../../../shared/recipes'

// Keyed by file name (facebook.png → facebook), so the lookup does not depend on where this file sits
const LOGOS = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../assets/logos/*.png', { eager: true, import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.png'.length), url])
)

/** The platform's own logo, bundled so it shows offline and before the service has loaded. */
export function ServiceIcon({ source, name, icon, size = 'size-6' }: { source: Source; name?: string; icon?: string; size?: string }): ReactNode {
  const logo = icon || LOGOS[source]
  if (logo) return <img src={logo} alt="" className={`${size} shrink-0 rounded object-contain`} />
  // Web apps added by URL have no bundled logo: first letter of their name
  return (
    <span aria-hidden className={`${size} flex shrink-0 items-center justify-center rounded bg-slate-500 text-xs font-semibold text-white`}>
      {(name ?? '?').trim().charAt(0).toUpperCase()}
    </span>
  )
}

export function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return t('vừa xong')
  if (s < 3600) return t('{n} phút', { n: Math.floor(s / 60) })
  if (s < 86400) return t('{n} giờ', { n: Math.floor(s / 3600) })
  return new Date(ts).toLocaleDateString(locale())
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

const ICONS = {
  back: <path d="m15 18-6-6 6-6" />,
  forward: <path d="m9 18 6-6-6-6" />,
  reload: (
    <>
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </>
  ),
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  blocks: (
    <>
      <path d="M10 22V7a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 0 0-1-1H2" />
      <rect x="14" y="2" width="8" height="8" rx="1" />
    </>
  ),
  layers: (
    <>
      <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
      <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
      <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  // Gear outline from Lucide (ISC); the old rays read as a sun / theme toggle
  settings: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  power: <path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04" />,
  volume: (
    <>
      <path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z" />
      <path d="M16 9a5 5 0 0 1 0 6" />
    </>
  ),
  trash: <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />,
  plus: <path d="M12 5v14M5 12h14" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  channels: (
    <>
      <path d="M4.9 19.1a10 10 0 0 1 0-14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M19.1 4.9a10 10 0 0 1 0 14.2" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  chip: (
    <>
      <rect x="5" y="5" width="14" height="14" rx="2" />
      <path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </>
  ),
  chart: <path d="M3 3v18h18M7 16v-4M12 16V8M17 16v-7" />,
  book: <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />,
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a2 2 0 0 0 3.4 0" />
    </>
  )
}

export function Icon({ name, className = 'size-5' }: { name: keyof typeof ICONS; className?: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {ICONS[name]}
    </svg>
  )
}

/** On/off row used by menus and dialogs. */
export function Switch({ icon, label, on, onChange }: { icon?: keyof typeof ICONS; label: ReactNode; on: boolean; onChange: (on: boolean) => void }): ReactNode {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
    >
      {icon && <Icon name={icon} className="size-4 text-slate-500" />}
      <span className="flex min-w-0 flex-1 items-center gap-2.5 text-left">{label}</span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-indigo-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left] ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

/**
 * A modal on the native <dialog>: the browser gives it the top layer (above webviews), Esc to close and a focus trap.
 * Clicking the backdrop closes it too. A `side` panel can be dragged (or arrow-keyed) wider by its left edge, up to 1.5×.
 */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide = false,
  side = false
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  /** A panel along the right edge, full height, for an item's details */
  side?: boolean
}): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  const [width, setWidth] = useState<number | null>(null)
  /** The panel's own width, read before the first resize */
  const [base, setBase] = useState(0)
  const resize = (w: number): void => {
    const b = base || ref.current?.offsetWidth || 0
    setBase(b)
    setWidth(Math.round(Math.min(b * 1.5, Math.max(b, w))))
  }
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    // A field marked data-autofocus, else the dialog itself: never its first button, which would show a focus ring
    ;(d?.querySelector<HTMLElement>('[data-autofocus]') ?? d)?.focus()
  }, [])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      style={width ? { width } : undefined}
      className={`${side ? `my-0 mr-0 ml-auto h-full max-h-none ${wide ? 'w-[40rem]' : 'w-[28rem]'} max-w-full rounded-none` : `m-auto ${wide ? 'w-[46rem]' : 'w-[34rem]'} max-w-[calc(100vw-2rem)] rounded-xl`} bg-white p-0 text-slate-900 shadow-xl outline-none backdrop:bg-slate-900/40`}
    >
      {side && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('Kéo để đổi độ rộng')}
          aria-valuemin={100}
          aria-valuemax={150}
          aria-valuenow={width && base ? Math.round((width / base) * 100) : 100}
          tabIndex={0}
          className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-indigo-300 focus-visible:bg-indigo-400 focus-visible:outline-none"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && resize(window.innerWidth - e.clientX)}
          onKeyDown={(e) => {
            const now = width ?? ref.current?.offsetWidth ?? 0
            if (e.key === 'ArrowLeft') resize(now + 32)
            if (e.key === 'ArrowRight') resize(now - 32)
          }}
        />
      )}
      <div className={`flex flex-col ${side ? 'h-full' : 'max-h-[80vh]'}`}>
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
          <h2 className="min-w-0 flex-1 truncate font-semibold">{title}</h2>
          <button aria-label={t('Đóng')} onClick={() => ref.current?.close()} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <Icon name="close" className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  )
}

/** A workspace's own icon, or the first letter of its name. */
export function WorkspaceMark({ name, icon, size = 'size-7' }: { name: string; icon?: string; size?: string }): ReactNode {
  if (icon) return <img src={icon} alt="" className={`${size} shrink-0 rounded-md object-cover`} />
  return (
    <span aria-hidden className={`${size} flex shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600`}>
      {name.trim().charAt(0).toUpperCase() || 'W'}
    </span>
  )
}

/** File types an icon or account picture can be chosen from. */
export const ICON_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg'
const SVG_PX = 256

/**
 * A chosen icon as a data: URL. SVG is drawn into a PNG first: an SVG file can carry scripts, so it is never
 * stored as SVG (and the OS notifications that show these icons cannot read SVG anyway).
 */
export async function readIcon(file: File): Promise<string> {
  const tooBig = new Error(t('Icon phải nhỏ hơn 200 KB'))
  if (file.type !== 'image/svg+xml' && !/\.svg$/i.test(file.name)) {
    if (file.size * 1.4 > MAX_ICON_CHARS) throw tooBig
    return new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = () => reject(r.error ?? new Error('FileReader'))
      r.readAsDataURL(file)
    })
  }
  if (file.size > 1_000_000) throw tooBig
  try {
    const img = new Image()
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await file.text())}`
    await img.decode()
    // An SVG without width/height has no natural size: fill the square
    const w = img.naturalWidth || SVG_PX
    const h = img.naturalHeight || SVG_PX
    const scale = SVG_PX / Math.max(w, h)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SVG_PX
    canvas.getContext('2d')!.drawImage(img, (SVG_PX - w * scale) / 2, (SVG_PX - h * scale) / 2, w * scale, h * scale)
    const png = canvas.toDataURL('image/png')
    if (png.length > MAX_ICON_CHARS) throw tooBig
    return png
  } catch (e) {
    if (e === tooBig) throw e
    throw new Error(t('Không đọc được ảnh SVG này'), { cause: e })
  }
}
