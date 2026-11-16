import { createHash } from 'node:crypto'
import type { Webviews } from '../connectors/social'

/** Same isolated world as the chat agent's browser tools: the page cannot see or alter the script. */
const WORLD = 999
const LOAD_TIMEOUT_MS = 45_000
const SETTLE_MS = 3000
/** Redirected here means the session expired or the site wants a check; we never try to get past it. */
const LOGIN_WALL = /\/(login|signin|sign_in|checkpoint|challenge)|accounts\.google\.com|login\.microsoftonline\.com/i

/**
 * Collects feed items (the ARIA feed pattern of Facebook, Threads, LinkedIn, X) while scrolling, because feeds
 * unload items that leave the screen. Pages without a feed come back as one block of main text.
 * Read-only: it scrolls and reads, never clicks or types.
 * shortcut: does not expand "See more" or switch comment filters; add per-site steps if posts come back cut.
 */
const COLLECT_JS = `(async () => {
  const FEED = 'article, [role=article], [aria-posinset]'
  const lines = (t) => t.split('\\n').map((l) => l.replace(/\\s+/g, ' ').trim()).filter((l, i, a) => l && l !== a[i - 1])
  const seen = new Map()
  for (let pass = 0; pass < 5; pass++) {
    for (const el of document.querySelectorAll(FEED)) {
      if (el.parentElement && el.parentElement.closest(FEED)) continue
      const text = lines(el.innerText).join('\\n')
      if (text.length > 40 && !seen.has(text.slice(0, 200))) seen.set(text.slice(0, 200), text.slice(0, 1500))
    }
    if (seen.size >= 30) break
    scrollBy(0, innerHeight)
    await new Promise((r) => setTimeout(r, 1500))
  }
  if (seen.size) return [...seen.values()].slice(0, 30)
  const main = document.querySelector('main, [role=main]') || document.body
  const text = lines(main.innerText).join('\\n').slice(0, 6000)
  return text ? [text] : []
})()`

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Reads a page of a service in a hidden window that shares its login, without touching what the user sees. */
export async function readPage(webviews: Webviews, serviceId: string, url: string): Promise<string[]> {
  const win = webviews.readerWindow(serviceId)
  let timer: NodeJS.Timeout | undefined
  try {
    const work = (async () => {
      await win.loadURL(url).catch(() => {}) // redirects reject with ERR_ABORTED but still land somewhere
      await sleep(SETTLE_MS)
      if (LOGIN_WALL.test(win.webContents.getURL()))
        throw new Error('Trang yêu cầu đăng nhập hoặc xác minh. Hãy mở dịch vụ trong Ubox và đăng nhập lại.')
      return (await win.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: COLLECT_JS }])) as string[]
    })()
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Đọc trang quá thời gian')), LOAD_TIMEOUT_MS)
    })
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
  }
}

/**
 * Stable identity of a feed item across reads. Short lines carry what changes on every load
 * ("5 phút", "Vừa xong", reaction counts), so only the longer lines count, without digits.
 */
export function itemKey(text: string): string {
  const all = text.toLowerCase().split('\n').map((l) => l.replace(/\d+/g, '').replace(/\s+/g, ' ').trim())
  const long = all.filter((l) => l.length > 25)
  const basis = (long.length ? long : all).join('\n').slice(0, 400)
  return createHash('sha1').update(basis).digest('hex').slice(0, 20)
}
