import { createHash } from 'node:crypto'
import { ipcMain, session, type IpcMainEvent, type Session, type WebContents } from 'electron'
import type { Registry } from './registry'
import { makeItemId, SOCIAL_SOURCES, type Connector, type ConnectorStatus, type NewItem, type SocialSource } from './types'

export interface SocialService {
  source: SocialSource
  name: string
  url: string
}

export const SOCIAL_SERVICES: SocialService[] = [
  { source: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/' },
  { source: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/' },
  { source: 'threads', name: 'Threads', url: 'https://www.threads.com/' },
  { source: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/' }
]

export const partitionFor = (s: SocialSource): string => `persist:${s}`

export interface SocialNotification {
  title: string
  body: string
  ts: number
}

export function notificationToItem(source: SocialSource, n: SocialNotification): NewItem {
  const service = SOCIAL_SERVICES.find((s) => s.source === source)!
  // Same text within the same minute is one notification (pages often fire duplicates)
  const minute = Math.floor(n.ts / 60_000)
  const hash = createHash('sha1').update(`${n.title}\n${n.body}\n${minute}`).digest('hex').slice(0, 16)
  return {
    id: makeItemId(source, 'web', hash),
    source,
    accountId: 'web',
    kind: 'notification',
    threadId: source,
    threadTitle: service.name,
    sender: n.title.slice(0, 200) || service.name,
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
    .replace(/\s?unify-inbox\/\S+/, '')
}

/**
 * Social networks are read through the user's own logged-in web session.
 * Nothing is fetched in the background; we only record notifications the page itself raises.
 */
export class SocialConnector implements Connector {
  constructor(
    readonly source: SocialSource,
    private registry: Registry
  ) {}

  status(): ConnectorStatus {
    return { state: 'connected', account: 'Web' }
  }

  async start(): Promise<void> {}
  async stop(): Promise<void> {}

  static setup(registry: Registry, preloadPath: string): void {
    const bySession = new Map<Session, SocialSource>()
    const ua = browserUserAgent()
    for (const s of SOCIAL_SOURCES) {
      const ses = session.fromPartition(partitionFor(s))
      ses.setUserAgent(ua)
      ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'notifications'))
      ses.setPermissionCheckHandler((_wc, permission) => permission === 'notifications')
      bySession.set(ses, s)
      registry.register(new SocialConnector(s, registry))
    }

    ipcMain.on('social:notification', (e: IpcMainEvent, payload: unknown) => {
      // The sending page's session tells us which service it is; the payload cannot claim another one
      const source = bySession.get(e.sender.session)
      if (!source || !isNotification(payload)) return
      registry.ingest([notificationToItem(source, payload)])
    })

    SocialConnector.preloadPath = preloadPath
  }

  static preloadPath = ''

  /** Locks down every <webview> the renderer creates: fixed preload, allowed partitions only, no Node. */
  static guardWebviews(contents: WebContents): void {
    const allowed = new Set(SOCIAL_SOURCES.map(partitionFor))
    contents.on('will-attach-webview', (event, prefs, params) => {
      if (!allowed.has(params.partition ?? '')) {
        event.preventDefault()
        return
      }
      prefs.preload = SocialConnector.preloadPath
      prefs.nodeIntegration = false
      prefs.contextIsolation = true
      prefs.sandbox = false
    })
    // Popups (e.g. "log in with Google") open as windows in the same session
    contents.on('did-attach-webview', (_e, guest) => {
      guest.setWindowOpenHandler(({ url }) => (/^https?:/.test(url) ? { action: 'allow' } : { action: 'deny' }))
    })
  }
}

function isNotification(p: unknown): p is SocialNotification {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return typeof o.title === 'string' && typeof o.body === 'string' && typeof o.ts === 'number'
}
