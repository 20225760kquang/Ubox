/**
 * Preload for social-network <webview> guests. Notifications the page raises through the
 * Web Notifications API are reported to the main process, which also decides if they are shown.
 */
import { contextBridge, ipcRenderer } from 'electron'

function report(title: string, body: string): void {
  ipcRenderer.send('social:notification', { title, body, ts: Date.now() })
}

interface Policy {
  show: boolean
  silent: boolean
}

const policy = (): Policy => ipcRenderer.sendSync('social:notify-policy') as Policy

contextBridge.executeInMainWorld({
  func: (send: (title: string, body: string) => void, getPolicy: () => Policy) => {
    const safeSend = (title: unknown, options?: NotificationOptions): void => {
      try {
        send(String(title ?? ''), String(options?.body ?? ''))
      } catch {
        // never break the page because of our hook
      }
    }

    const Original = window.Notification
    if (Original) {
      const Wrapped = function (this: unknown, title: string, options?: NotificationOptions) {
        safeSend(title, options)
        const p = getPolicy()
        // Muted: the page still gets an object it can call, the inbox still records it, the OS shows nothing
        if (!p.show) return Object.assign(new EventTarget(), { close() {} })
        return new Original(title, p.silent ? { ...options, silent: true } : options)
      } as unknown as typeof Notification
      Wrapped.prototype = Original.prototype
      Object.defineProperty(Wrapped, 'permission', { get: () => 'granted' })
      Object.defineProperty(Wrapped, 'requestPermission', {
        value: (cb?: (p: NotificationPermission) => void) => {
          cb?.('granted')
          return Promise.resolve('granted')
        }
      })
      window.Notification = Wrapped
    }

    const reg = window.ServiceWorkerRegistration?.prototype
    if (reg?.showNotification) {
      const show = reg.showNotification
      reg.showNotification = function (this: ServiceWorkerRegistration, title: string, options?: NotificationOptions) {
        safeSend(title, options)
        const p = getPolicy()
        if (!p.show) return Promise.resolve()
        return show.call(this, title, p.silent ? { ...options, silent: true } : options)
      }
    }
  },
  args: [report, policy]
})
