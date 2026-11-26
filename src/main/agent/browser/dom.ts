/**
 * Scripts injected into service pages, run in an isolated JS world: the page cannot see or change them, but they
 * share its DOM. Plain JS in template strings, since they execute inside the page, not in Node.
 */

/**
 * Page text for the model, as a JS function source shared by the snapshot and read scripts.
 * Feeds (article / role=article / aria-posinset, the ARIA feed pattern used by Facebook, Threads, LinkedIn, X)
 * come back one item per block from the current scroll position down, since offscreen items are often unloaded.
 * Consecutive duplicate lines are dropped: some sites pad text with repeated filler to defeat scraping.
 */
/**
 * A link as the model may cite it: absolute, without tracking parameters; '' for javascript:, '#' and links too long
 * to quote. Facebook links carry `__cft__` and `__tn__` that change per view, and `#?xyz` fragments; a fragment that
 * is a route (Gmail's `#inbox/<id>`, `#/path`) stays, since it is the address of the mail or page.
 */
export const LINK_OF = `(a) => {
  if (!a || !a.href || !/^https?:/.test(a.href) || a.getAttribute('href') === '#') return ''
  const u = new URL(a.href)
  for (const k of [...u.searchParams.keys()]) if (/^(__cft__|__tn__|utm_|fbclid$|mibextid$|refid$|ref$|rdid$|paipv$|eav$)/.test(k)) u.searchParams.delete(k)
  if (!/^#[\\w-]*\\//.test(u.hash)) u.hash = ''
  const s = u.toString()
  return s.length > 200 ? '' : s
}`

/** Links that point at one item (a post, a video, a tweet) rather than a profile or a menu */
export const ITEM_LINK = String.raw`/\/(posts?|permalink|story\.php|status|reel|videos|watch|photo|p|comments|pfbid)[\/?.=]|[?&](story_fbid|v|fbid)=/`

export const READER = `(max) => {
  const linkOf = ${LINK_OF}
  const lines = (t) => t.split('\\n').map((l) => l.replace(/\\s+/g, ' ').trim()).filter((l, i, a) => l && l !== a[i - 1])
  const FEED = 'article, [role=article], [aria-posinset]'
  const items = [...document.querySelectorAll(FEED)]
    .filter((el) => !el.parentElement || !el.parentElement.closest(FEED))
    .filter((el) => el.getBoundingClientRect().bottom > 0 && el.innerText.trim().length > 40)
  if (items.length >= 2) {
    const per = Math.max(400, Math.floor(max / Math.min(items.length, 8)))
    // The item's own link, so an answer can cite each post
    const link = (el) => [...el.querySelectorAll('a[href]')].map(linkOf).find((h) => h && ${ITEM_LINK}.test(h))
    return items.slice(0, 8).map((el, i) => {
      const at = link(el)
      return '### Mục ' + (i + 1) + (at ? ' · ' + at : '') + '\\n' + lines(el.innerText).join('\\n').slice(0, per)
    }).join('\\n\\n')
  }
  const main = document.querySelector('main, [role=main]') || document.body
  return lines(main.innerText).join('\\n').slice(0, max)
}`

/** Names a focused field the way the approval prompt shows it (`textbox "Nhắn tin"`). */
const HELPERS = `
  const clean = (t) => (t || '').replace(/\\s+/g, ' ').trim()
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby')
    const labelled = by && by.split(' ').map((id) => document.getElementById(id)?.innerText).join(' ')
    return clean(el.getAttribute('aria-label') || labelled || el.labels?.[0]?.innerText || el.getAttribute('placeholder') ||
      el.getAttribute('title') || el.innerText || el.getAttribute('name')).slice(0, 80)
  }
  const roleOf = (el) => {
    const r = el.getAttribute('role')
    if (r && r !== 'none' && r !== 'presentation') return r
    return el.tagName === 'INPUT' && el.type === 'search' ? 'searchbox' : 'textbox'
  }
`

export const READ_JS = `(${READER})(12000)`

/** The field keyboard focus is in, if any, and what it holds: whether Enter there would send something. */
export const FOCUS_JS = `(() => {
  ${HELPERS}
  let a = document.activeElement
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement
  if (!a) return null
  const field = a.isContentEditable || a.tagName === 'TEXTAREA' ||
    (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image'].includes(a.type))
  if (!field) return null
  const role = roleOf(a)
  const name = nameOf(a)
  const search = a.type === 'search' || role === 'searchbox' || role === 'combobox' || /tìm kiếm|search/i.test(name)
  return { search, label: role + ' "' + name + '"', text: clean(a.isContentEditable ? a.innerText : a.value).slice(0, 500) }
})()`

/** Finds an element by role and name, as the snapshot shows them. */
export interface Locator {
  role?: string
  /** Whole-name patterns, any of which may match; `*` is a wildcard, case is ignored (list VI and EN names) */
  name: string | string[]
  /** Clicks only if the element shows up shortly, e.g. a leftover "discard draft?" prompt; never fails the action */
  optional?: boolean
}

/** One step of a skill action. Strings may hold `$param`, filled from the action's args. */
export type SkillStep =
  | { navigate: string }
  /** `until`: what the click should bring up; clicked again (3 tries) while it does not show, as sites drop clicks that land while they lazy-load */
  | { click: Locator & { until?: Locator } }
  | { type: Locator & { text: string; submit?: boolean } }
  | { press: string }
  | { wait: Locator }
  | { waitGone: Locator }
  /** A read-only script of the skill, `async (args) => result`, run in the isolated world; its result ends the action */
  | { read: string }

/** True when keyboard focus sits in something typeable (looking through open shadow roots). */
export const EDITABLE_FOCUS_JS = `(() => {
  let a = document.activeElement
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement
  if (!a) return false
  if (a.isContentEditable || a.tagName === 'TEXTAREA') return true
  return a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image'].includes(a.type)
})()`

/**
 * What a screenshot of an element should frame, run on that element (`this`) or on the document for the whole page:
 * the post or message it sits in (else the element), scrolled to the top of the view, the link to cite with it (an
 * item link of its own or inside it, else the page), and its first line, so the model can tell when it framed the
 * wrong thing.
 */
export const CAPTURE_FN = `function () {
  const linkOf = ${LINK_OF}
  const page = linkOf({ href: location.href, getAttribute: () => location.href })
  if (this === document) return { url: page, rect: null, text: document.title }
  const el = this.nodeType === 1 ? this : this.parentElement
  if (!el || !el.isConnected) return null
  const box = el.closest('article, [role=article], [aria-posinset], [role=row], li') || el
  box.scrollIntoView({ block: 'start' })
  scrollBy(0, -Math.round(innerHeight / 10)) // out from under a sticky top bar
  const r = box.getBoundingClientRect()
  const x = Math.max(0, r.left), y = Math.max(0, r.top)
  const item = (h) => h && ${ITEM_LINK}.test(h)
  const own = el.closest('a') ? linkOf(el.closest('a')) : ''
  // Sites without an article element (Threads): the nearest ancestor holding exactly one item link is the post
  let url = item(own) ? own : ''
  for (let n = box, i = 0; n && !url && i < 10; n = n.parentElement, i++) {
    const links = [...new Set([...n.querySelectorAll('a[href]')].map(linkOf).filter(item).map((h) => h.replace(/\\/media\\/?$/, '')))]
    if (links.length > 1) break
    url = links[0] || ''
  }
  return {
    url: url || page,
    text: (box.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
    rect: { x: Math.round(x), y: Math.round(y), width: Math.round(Math.min(r.right, innerWidth) - x), height: Math.round(Math.min(r.bottom, innerHeight) - y) }
  }
}`
