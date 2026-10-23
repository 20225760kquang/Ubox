/**
 * Preload for social-network <webview> guests. It only listens: notifications the page
 * raises through the Web Notifications API are reported to the main process.
 */
import { contextBridge, ipcRenderer } from 'electron'

function report(title: string, body: string): void {
  ipcRenderer.send('social:notification', { title, body, ts: Date.now() })
}

contextBridge.executeInMainWorld({
  func: (send: (title: string, body: string) => void) => {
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
        return new Original(title, options)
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
        return show.call(this, title, options)
      }
    }
  },
  args: [report]
})
