import { app, BrowserWindow, ipcMain, nativeImage, Notification, session, shell, type DownloadItem, type IpcMainEvent, type Session, type WebContents } from 'electron'
import { partitionFor, type Service } from '../../../shared/recipes'
import type { AppSettings } from '../settings'
import { attachContextMenu } from '../menu'
import { AVATAR_SELECTORS, avatarDataUrl, avatarScript } from './avatar'

/** A Chrome user agent without the Electron/app tokens, so sites serve their normal web app. */
function browserUserAgent(): string {
  return session.defaultSession
    .getUserAgent()
    .replace(/\s?Electron\/\S+/, '')
    .replace(` ${app.getName()}/${app.getVersion()}`, '')
}

/**
 * Web services run in <webview>s with one persistent session per service instance.
 * Notifications the page raises come here and are shown as the app's own, per the service's switches; nothing is recorded.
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
  /** Set by the app to store the signed-in account's picture read from a service's page. */
  onAvatar: (serviceId: string, dataUrl: string) => void = () => {}
  private avatarSrc = new Map<string, string>()
  /** Set by the app: a notification was clicked, bring up the window on this service. */
  onOpen: (serviceId: string) => void = () => {}
  /** Shown notifications, by service and tag: held so their click handlers live, replaced when a tag repeats */
  private shown = new Map<string, Notification>()

  constructor(
    private preloadPath: string,
    private appSettings: () => Pick<AppSettings, 'soundMuted'>,
    private onDownload: (item: DownloadItem, service: string) => void
  ) {
    // Every window starts with a plain Chrome UA, including sign-in popups whose first request Google checks
    app.userAgentFallback = this.ua
    ipcMain.on('social:notify', (e: IpcMainEvent, n: unknown) => void this.notify(e.sender, n).catch(() => {}))
  }

  /** One notification from a service page; the payload comes from the page, so only its strings are used. */
  private async notify(sender: WebContents, raw: unknown): Promise<void> {
    const svc = this.bySession.get(sender.session)
    if (!svc || this.readers.has(sender) || !Notification.isSupported() || typeof raw !== 'object' || !raw) return
    const policy = this.policy(svc)
    if (!policy.show) return
    const str = (k: string, max: number): string => {
      const v = (raw as Record<string, unknown>)[k]
      return typeof v === 'string' ? v.slice(0, max) : ''
    }
    const id = str('id', 40)
    const tag = str('tag', 200)
    const src = str('icon', 2000)
    // The page's picture (the sender's avatar), else the account's, else none
    const icon =
      (/^(https:|data:image\/)/.test(src) && (await avatarDataUrl(sender.session, src).catch(() => null))) || svc.options.avatar || svc.options.avatarAuto
    const n = new Notification({
      title: [svc.name, str('title', 200)].filter(Boolean).join(' · '),
      body: str('body', 500),
      silent: policy.silent || (raw as { silent?: unknown }).silent === true,
      ...(icon && { icon: nativeImage.createFromDataURL(icon) })
    })
    const key = `${svc.id}\n${tag || id}`
    this.shown.get(key)?.close()
    this.shown.set(key, n)
    const forget = (): void => void (this.shown.get(key) === n && this.shown.delete(key))
    n.on('close', forget)
    n.on('click', () => {
      forget()
      this.onOpen(svc.id)
      if (!sender.isDestroyed()) sender.send('social:notify-click', id)
    })
    n.show()
    // shortcut: notifications nobody closes stay referenced until replaced; cap so the map cannot grow without end
    if (this.shown.size > 100) this.shown.delete(this.shown.keys().next().value!)
  }

  private policy(svc: Service): { show: boolean; silent: boolean } {
    const app = this.appSettings()
    return { show: svc.options.notifications, silent: !svc.options.sound || app.soundMuted }
  }

  private async readAvatar(guest: WebContents): Promise<void> {
    const svc = this.bySession.get(guest.session)
    const selectors = svc && AVATAR_SELECTORS[svc.recipe]
    if (!svc || !selectors || guest.isDestroyed()) return
    const src = (await guest.executeJavaScript(avatarScript(selectors), true)) as unknown
    if (typeof src !== 'string' || src === this.avatarSrc.get(svc.id)) return
    const data = await avatarDataUrl(guest.session, src)
    if (!data) return
    this.avatarSrc.set(svc.id, src)
    if (data !== svc.options.avatarAuto) this.onAvatar(svc.id, data)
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
        backgroundThrottling: false,
        // A plain hidden window paints once, so every screenshot after the first hung; offscreen ones keep painting
        offscreen: true
      }
    })
    win.webContents.setFrameRate(15) // enough for screenshots and rAF-driven feeds, at a quarter of the default cost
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
      // Sandboxed: an unsandboxed guest loses window.opener in its popups, which breaks "Continue with Google" sign-in
      prefs.sandbox = true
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
      // Single-page apps draw the top bar late, so look a few times after each load
      guest.on('did-finish-load', () => {
        for (const ms of [5_000, 20_000, 60_000]) setTimeout(() => void this.readAvatar(guest).catch(() => {}), ms)
      })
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
      guest.setWindowOpenHandler(({ url, disposition }) => {
        if (!/^https?:/.test(url)) return { action: 'deny' }
        // A window the page asked for (window.open with a name or size): sign-in popups such as "Continue with Google".
        // It must run on the service's session and keep window.opener, or the page never receives the result.
        if (disposition === 'new-window')
          return {
            action: 'allow',
            outlivesOpener: false,
            overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { session: guest.session, contextIsolation: true, sandbox: true } }
          }
        // Plain target=_blank links: the user's browser, like Ferdium
        void shell.openExternal(url)
        return { action: 'deny' }
      })
      // Popups keep the plain Chrome UA from app.userAgentFallback: Electron ignores setUserAgent for window.open children
      guest.on('did-create-window', (child) => {
        child.setMenu(null)
        attachContextMenu(child.webContents)
      })
    })
  }
}
