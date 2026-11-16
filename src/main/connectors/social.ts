import { createHash } from 'node:crypto'
import { app, BrowserWindow, ipcMain, session, type DownloadItem, type IpcMainEvent, type Session, type WebContents } from 'electron'
import type { Registry } from './registry'
import { makeItemId, type NewItem } from './types'
import { partitionFor, type Service } from '../recipes'
import type { AppSettings } from '../settings'
import { attachContextMenu } from '../menu'

export interface SocialNotification {
  title: string
  body: string
  ts: number
}

/** One thread per service instance, so two Gmail accounts stay apart in the inbox. */
export function notificationToItem(svc: Pick<Service, 'id' | 'recipe' | 'name'>, n: SocialNotification): NewItem {
  // Same text within the same minute is one notification (pages often fire duplicates)
  const minute = Math.floor(n.ts / 60_000)
  const hash = createHash('sha1').update(`${n.title}\n${n.body}\n${minute}`).digest('hex').slice(0, 16)
  return {
    id: makeItemId(svc.recipe, svc.id, hash),
    source: svc.recipe,
    accountId: svc.id,
    kind: 'notification',
    threadId: svc.id,
    threadTitle: svc.name,
    sender: n.title.slice(0, 200) || svc.name,
    fromMe: false,
    text: n.body.slice(0, 2000),
    ts: n.ts,
    unread: true
  }
}

/** A Chrome user agent without the Electron/app tokens, so sites serve their normal web app. */
function browserUserAgent(): string {
  return session.defaultSession
    .getUserAgent()
    .replace(/\s?Electron\/\S+/, '')
    .replace(` ${app.getName()}/${app.getVersion()}`, '')
}

/**
 * Web services run in <webview>s with one persistent session per service instance.
 * Nothing is fetched in the background; we only record notifications the page itself raises.
 */
export class Webviews {
  private bySession = new Map<Session, Service>()
  private guests = new Map<string, WebContents>()
  private ua = browserUserAgent()
  private proxies = new Map<string, string>()
  /** Hidden windows of the background reader: same session as the service, but never allowed to notify */
  private readers = new WeakSet<WebContents>()
  /** Set by the app to tell the UI a service's page process died. */
  onCrash: (serviceId: string, reason: string) => void = () => {}

  constructor(
    private registry: Registry,
    private preloadPath: string,
    private appSettings: () => Pick<AppSettings, 'notificationsMuted' | 'soundMuted'>,
    private onDownload: (item: DownloadItem, service: string) => void
  ) {
    // Synchronous: the page's Notification constructor has to decide before it returns
    ipcMain.on('social:notify-policy', (e: IpcMainEvent) => {
      const svc = this.bySession.get(e.sender.session)
      e.returnValue = svc ? this.policy(svc) : { show: false, silent: true }
    })
    ipcMain.on('social:notification', (e: IpcMainEvent, payload: unknown) => {
      // The sending page's session tells us which service it is; the payload cannot claim another one
      const svc = this.bySession.get(e.sender.session)
      if (!svc || !isNotification(payload)) return
      // The MTProto connector already records Telegram messages; the web client would duplicate them
      if (svc.recipe === 'telegram' && registry.get('telegram')?.status().state === 'connected') return
      registry.ingest([notificationToItem(svc, payload)])
    })
  }

  private policy(svc: Service): { show: boolean; silent: boolean } {
    const app = this.appSettings()
    return { show: svc.options.notifications && !app.notificationsMuted, silent: !svc.options.sound || app.soundMuted }
  }

  /** Prepares (or refreshes the cached name of) a service's session. Safe to call repeatedly. */
  async configure(svc: Service): Promise<void> {
    const ses = session.fromPartition(partitionFor(svc.id))
    if (!this.bySession.has(ses)) {
      if (process.platform !== 'darwin') {
        const languages = ['en-US', 'vi'].filter((l) => ses.availableSpellCheckerLanguages.includes(l))
        if (languages.length) ses.setSpellCheckerLanguages(languages)
      }
      // Also stops service-worker notifications, which never pass through the page hook
      const allowed = (permission: string): boolean => {
        const current = this.bySession.get(ses)
        return permission === 'notifications' && Boolean(current) && this.policy(current!).show
      }
      ses.setPermissionRequestHandler((wc, permission, callback) => callback(!this.readers.has(wc) && allowed(permission)))
      ses.setPermissionCheckHandler((wc, permission) => !(wc && this.readers.has(wc)) && allowed(permission))
      ses.on('will-download', (_e, item) => this.onDownload(item, this.bySession.get(ses)?.name ?? ''))
    }
    this.bySession.set(ses, svc)
    this.guest(svc.id)?.setAudioMuted(this.policy(svc).silent)
    ses.setSpellCheckerEnabled(svc.options.spellcheck)
    const ua = svc.options.userAgent || this.ua
    if (ses.getUserAgent() !== ua) {
      ses.setUserAgent(ua)
      this.guest(svc.id)?.setUserAgent(ua) // takes effect on the next load
    }
    if (this.proxies.get(svc.id) !== svc.options.proxy) {
      this.proxies.set(svc.id, svc.options.proxy)
      await ses.setProxy(svc.options.proxy ? { proxyRules: svc.options.proxy } : { mode: 'system' })
      await ses.closeAllConnections() // open sockets would keep using the old route
    }
  }

  /** Forgets the service and wipes its cookies/storage, i.e. logs that account out. */
  async remove(serviceId: string): Promise<void> {
    const ses = session.fromPartition(partitionFor(serviceId))
    this.bySession.delete(ses)
    await ses.clearStorageData()
  }

  /** An off-screen window logged in as the service, for reading pages in the background. Caller destroys it. */
  readerWindow(serviceId: string): BrowserWindow {
    if (![...this.bySession.values()].some((s) => s.id === serviceId)) throw new Error('Dịch vụ không tồn tại')
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        partition: partitionFor(serviceId),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Hidden windows are throttled by default and lazy feeds would not load
        backgroundThrottling: false
      }
    })
    this.readers.add(win.webContents)
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    return win
  }

  /** The live page of a service, for the AI agent's browser tools. */
  guest(serviceId: string): WebContents | undefined {
    const g = this.guests.get(serviceId)
    return g && !g.isDestroyed() && !g.isCrashed() ? g : undefined
  }

  /** Locks down every <webview> the renderer creates: fixed preload, known partitions only, no Node. */
  guard(contents: WebContents): void {
    contents.on('will-attach-webview', (event, prefs, params) => {
      const known = [...this.bySession.values()].some((s) => partitionFor(s.id) === params.partition)
      if (!known) {
        event.preventDefault()
        return
      }
      prefs.preload = this.preloadPath
      prefs.nodeIntegration = false
      prefs.contextIsolation = true
      prefs.sandbox = false
      // Pages must keep raising notifications while the window sits hidden in the tray
      prefs.backgroundThrottling = false
    })
    // Popups (e.g. "log in with Google") open as windows in the same session
    contents.on('did-attach-webview', (_e, guest) => {
      const svc = this.bySession.get(guest.session)
      if (svc) {
        this.guests.set(svc.id, guest)
        guest.setAudioMuted(this.policy(svc).silent)
      }
      attachContextMenu(guest)
      guest.on('render-process-gone', (_e, details) => {
        if (svc && details.reason !== 'clean-exit') this.onCrash(svc.id, details.reason)
      })
      // Google refuses sign-in from "insecure" embedded browsers but accepts a Chrome UA without a version
      // (Ferdium's approach). Switch only after did-navigate: changing the UA mid-redirect cancels the navigation.
      const chromeless = this.ua.replace(/Chrome\/[\d.]+/, 'Chrome')
      guest.on('did-navigate', (_e, url) => {
        const custom = this.bySession.get(guest.session)?.options.userAgent
        guest.setUserAgent(custom || (url.startsWith('https://accounts.google.com') ? chromeless : this.ua))
      })
      guest.setWindowOpenHandler(({ url }) => (/^https?:/.test(url) ? { action: 'allow' } : { action: 'deny' }))
    })
  }
}

function isNotification(p: unknown): p is SocialNotification {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return typeof o.title === 'string' && typeof o.body === 'string' && typeof o.ts === 'number'
}
