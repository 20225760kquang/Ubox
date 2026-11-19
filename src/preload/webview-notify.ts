/**
 * Preload for service <webview> guests. The main process decides whether a notification the page raises through
 * the Web Notifications API is shown, and whether it makes a sound (the service's Notifications/Sound switches).
 */
import { contextBridge, ipcRenderer } from 'electron'

interface Policy {
  show: boolean
  silent: boolean
}

const policy = (): Policy => ipcRenderer.sendSync('social:notify-policy') as Policy

contextBridge.executeInMainWorld({
  func: (getPolicy: () => Policy) => {

    const Original = window.Notification
    if (Original) {
      const Wrapped = function (this: unknown, title: string, options?: NotificationOptions) {
        const p = getPolicy()
        // Muted: the page still gets an object it can call, the OS shows nothing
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
        const p = getPolicy()
        if (!p.show) return Promise.resolve()
        return show.call(this, title, p.silent ? { ...options, silent: true } : options)
      }
    }
  },
  args: [policy]
})
