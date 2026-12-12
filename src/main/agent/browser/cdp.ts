import type { WebContents } from 'electron'

/** Requests older than this are long polls or analytics beacons, not something an action is waiting for */
const STALE_REQUEST_MS = 1500
/**
 * Detach after this long unused: while attached, Chromium keeps the page's accessibility tree up to date on every
 * DOM change and reports every request, a cost the user's own webviews should not carry between agent runs
 */
const IDLE_DETACH_MS = 60_000

/**
 * The Chrome DevTools Protocol on one page, through Electron's built-in `webContents.debugger`: no debugging port,
 * works on <webview> guests and hidden windows alike. Read the page as the browser's accessibility tree and act with
 * input events the browser places itself, the way agent-browser and browser-use do, instead of guessing from page
 * scripts. One instance per page, attached on first use.
 */
export class Cdp {
  private static pages = new WeakMap<WebContents, Cdp>()
  private ready: Promise<void> | null = null
  /** In-flight requests by id, with the time they started */
  private requests = new Map<string, number>()
  private lastNetwork = 0
  private idle: ReturnType<typeof setTimeout> | null = null

  static of(wc: WebContents): Cdp {
    let c = Cdp.pages.get(wc)
    if (!c) Cdp.pages.set(wc, (c = new Cdp(wc)))
    return c
  }

  private constructor(private wc: WebContents) {
    wc.debugger.on('message', (_e, method, params: { requestId?: string }) => {
      if (method === 'Network.requestWillBeSent' && params.requestId) this.requests.set(params.requestId, Date.now())
      else if ((method === 'Network.loadingFinished' || method === 'Network.loadingFailed') && params.requestId) this.requests.delete(params.requestId)
      else return
      this.lastNetwork = Date.now()
    })
    // DevTools opened on the page, or the page went away: attach again next time
    wc.debugger.on('detach', () => {
      this.ready = null
      this.requests.clear()
    })
  }

  private attach(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        if (!this.wc.debugger.isAttached()) {
          try {
            this.wc.debugger.attach('1.3')
          } catch (e) {
            throw new Error(`Không kết nối được tới trang để điều khiển (${e instanceof Error ? e.message : String(e)}); tải lại dịch vụ rồi thử lại.`, { cause: e })
          }
        }
        // DOM: node ids for hit tests; Network: knowing when a page is still loading after an action
        await this.wc.debugger.sendCommand('DOM.enable')
        await this.wc.debugger.sendCommand('Accessibility.enable')
        await this.wc.debugger.sendCommand('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })
      })().catch((e: unknown) => {
        this.ready = null
        throw e
      })
    }
    return this.ready
  }

  async send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T> {
    await this.attach()
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      if (!this.wc.isDestroyed() && this.wc.debugger.isAttached()) this.wc.debugger.detach()
    }, IDLE_DETACH_MS)
    return (await this.wc.debugger.sendCommand(method, params)) as T
  }

  /** Requests the page has open now, leaving out long-lived ones */
  pending(): number {
    const now = Date.now()
    let n = 0
    for (const t of this.requests.values()) if (now - t < STALE_REQUEST_MS) n++
    return n
  }

  /** Milliseconds since the last request started or ended */
  networkIdleFor(): number {
    return Date.now() - this.lastNetwork
  }
}
