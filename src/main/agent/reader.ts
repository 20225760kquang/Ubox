import { t } from '../desktop/i18n'
import { createHash } from 'node:crypto'
import type { Webviews } from '../desktop/connectors/social'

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

/**
 * Reads one post: total reactions, comment count and comment texts. Besides scrolling it only presses
 * "view more comments" style links (matched by their whole text), never like/comment/share buttons.
 * shortcut: label patterns cover Facebook in Vietnamese and English; other sites fall back to nested articles only.
 */
const POST_JS = `(async () => {
  const FEED = 'article, [role=article]'
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const lines = (t) => t.split('\\n').map((l) => l.replace(/\\s+/g, ' ').trim()).filter((l, i, a) => l && l !== a[i - 1])
  const MORE = /^(xem thêm|xem tất cả|xem \\d+|view more|view all|view \\d+|see more|see all)\\s.{0,30}(bình luận|phản hồi|comments?|replies)( khác| trước)?$/i
  for (let i = 0; i < 6; i++) {
    const more = [...document.querySelectorAll('[role=button], button')].find((b) => MORE.test((b.innerText || '').trim()))
    if (!more) break
    more.click()
    await sleep(1500)
  }
  scrollBy(0, innerHeight * 2)
  await sleep(1000)
  const top = [...document.querySelectorAll(FEED)].filter((el) => !el.parentElement || !el.parentElement.closest(FEED))
  const post = top[0] || document.querySelector('[role=main]') || document.body
  const nested = [...post.querySelectorAll(FEED)]
  const comments = (nested.length ? nested : top.slice(1)).map((el) => lines(el.innerText).join('\\n')).filter((t) => t.length > 3).slice(0, 200)
  const own = (el) => el.closest(FEED) === post || !el.closest(FEED)
  let reactions = null
  for (const el of post.querySelectorAll('[aria-label]')) {
    const m = own(el) && /(tất cả cảm xúc|all reactions)[:\\s]*([\\d.,]+\\s*[kKnNmM]?)/i.exec(el.getAttribute('aria-label'))
    if (m) { reactions = m[2]; break }
  }
  let commentCount = null
  for (const l of lines(post.innerText)) {
    const m = /^([\\d.,]+\\s*[kKnNmM]?)\\s+(bình luận|comments?)$/i.exec(l)
    if (m) { commentCount = m[1]; break }
  }
  return { reactions, commentCount, comments }
})()`

/** "1,2K" → 1200, "2,5 N" (nghìn) → 2500, "1.234" → 1234, "12" → 12. */
export function parseCount(text: string | null): number | null {
  if (!text) return null
  const m = /^([\d.,]+)\s*([kKnNmM])?$/.exec(text.trim())
  if (!m) return null
  if (!m[2]) {
    const n = Number(m[1].replace(/[.,]/g, ''))
    return Number.isFinite(n) ? n : null
  }
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * (/m/i.test(m[2]) ? 1_000_000 : 1000)) : null
}

export interface PostSnapshot {
  reactions: number | null
  commentCount: number | null
  comments: string[]
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Reads a page of a service in a hidden window that shares its login, without touching what the user sees. */
export function readPage(webviews: Webviews, serviceId: string, url: string): Promise<string[]> {
  return inHiddenWindow(webviews, serviceId, url, COLLECT_JS)
}

export async function readPost(webviews: Webviews, serviceId: string, url: string): Promise<PostSnapshot> {
  const raw = await inHiddenWindow<{ reactions: string | null; commentCount: string | null; comments: string[] }>(webviews, serviceId, url, POST_JS)
  return { reactions: parseCount(raw.reactions), commentCount: parseCount(raw.commentCount), comments: raw.comments }
}

async function inHiddenWindow<T>(webviews: Webviews, serviceId: string, url: string, code: string): Promise<T> {
  const win = webviews.readerWindow(serviceId)
  let timer: NodeJS.Timeout | undefined
  try {
    const work = (async () => {
      await win.loadURL(url).catch(() => {}) // redirects reject with ERR_ABORTED but still land somewhere
      await sleep(SETTLE_MS)
      if (LOGIN_WALL.test(win.webContents.getURL()))
        throw new Error(t('Trang yêu cầu đăng nhập hoặc xác minh. Hãy mở dịch vụ trong Ubox và đăng nhập lại.'))
      return (await win.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }])) as T
    })()
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(t('Đọc trang quá thời gian'))), LOAD_TIMEOUT_MS)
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
