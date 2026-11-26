/**
 * Preload for service <webview> guests. Notifications the page raises through the Web Notifications API go to the
 * main process (Ferdium's approach), which shows them as the app's own, per the service's Notifications/Sound
 * switches, and on click brings up the window on this service and fires the page's `onclick`.
 */
import { contextBridge, ipcRenderer } from 'electron'

interface Raised {
  title: string
  body: string
  icon: string
  tag: string
  silent: boolean
}

let clicked: (id: string) => void = () => {}
ipcRenderer.on('social:notify-click', (_e, id: string) => clicked(id))

const notify = (n: Raised): string => {
  const id = Math.random().toString(36).slice(2)
  ipcRenderer.send('social:notify', { ...n, id })
  return id
}
const onClick = (cb: (id: string) => void): void => {
  clicked = cb
}

contextBridge.executeInMainWorld({
  func: (notify: (n: Raised) => string, onClick: (cb: (id: string) => void) => void) => {
    const text = (v: unknown): string => (typeof v === 'string' ? v : '')
    const raise = (title: unknown, o: NotificationOptions = {}): string =>
      notify({ title: text(title), body: text(o.body), icon: text(o.icon), tag: text(o.tag), silent: Boolean(o.silent) })
    // Recent notifications by id, so a click reaches the object the page holds
    const live = new Map<string, EventTarget>()
    onClick((id) => {
      const n = live.get(id) as (EventTarget & { onclick?: ((e: Event) => void) | null }) | undefined
      if (!n) return
      const e = new Event('click')
      n.dispatchEvent(e)
      n.onclick?.call(n, e)
    })

    if (window.Notification) {
      class Wrapped extends EventTarget {
        static get permission(): NotificationPermission {
          return 'granted'
        }
        static requestPermission(cb?: (p: NotificationPermission) => void): Promise<NotificationPermission> {
          cb?.('granted')
          return Promise.resolve('granted')
        }
        onclick: ((e: Event) => void) | null = null
        onclose: ((e: Event) => void) | null = null
        onshow: ((e: Event) => void) | null = null
        onerror: ((e: Event) => void) | null = null
        readonly title: string
        readonly body: string
        readonly tag: string
        readonly icon: string
        readonly data: unknown
        constructor(title: string, options: NotificationOptions = {}) {
          super()
          this.title = text(title)
          this.body = text(options.body)
          this.tag = text(options.tag)
          this.icon = text(options.icon)
          this.data = options.data
          live.set(raise(title, options), this)
          if (live.size > 50) live.delete(live.keys().next().value!)
        }
        close(): void {}
      }
      window.Notification = Wrapped as unknown as typeof Notification
    }

    // No click goes back to a service worker; the main process still brings up the service
    const reg = window.ServiceWorkerRegistration?.prototype
    if (reg?.showNotification)
      reg.showNotification = function (title: string, options?: NotificationOptions): Promise<void> {
        raise(title, options)
        return Promise.resolve()
      }
  },
  args: [notify, onClick]
})
