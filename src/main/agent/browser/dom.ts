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
export const ITEM_LINK = String.raw`/\/(posts|permalink|story\.php|status|reel|videos|watch|photo|p|comments|pfbid)[\/?.=]|[?&](story_fbid|v|fbid)=/`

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

/** Shared by the snapshot and the skill locator, so a skill names elements exactly as the snapshot shows them. */
export const HELPERS = `
  const SEL = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=textbox],' +
    '[role=searchbox],[role=combobox],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],' +
    '[role=treeitem],[role=gridcell],[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])'
  const found = []
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(SEL)) found.push(el)
      if (el.shadowRoot) walk(el.shadowRoot)
    }
  }
  walk(document)
  const vw = innerWidth, vh = innerHeight
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const linkOf = ${LINK_OF}
  const clean = (t) => (t || '').replace(/\\s+/g, ' ').trim()
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby')
    const labelled = by && by.split(' ').map((id) => document.getElementById(id)?.innerText).join(' ')
    return clean(el.getAttribute('aria-label') || labelled || el.labels?.[0]?.innerText || el.getAttribute('placeholder') ||
      el.getAttribute('title') || el.querySelector?.('img[alt]')?.alt || el.innerText || el.getAttribute('name')).slice(0, 80)
  }
  const roleOf = (el) => {
    const r = el.getAttribute('role')
    if (r) return r
    const t = el.tagName.toLowerCase()
    if (t === 'a') return 'link'
    if (t === 'input') {
      const type = (el.type || 'text').toLowerCase()
      return ['checkbox', 'radio', 'submit', 'button'].includes(type) ? (type === 'submit' ? 'button' : type) : 'textbox'
    }
    if (t === 'textarea' || el.isContentEditable) return 'textbox'
    if (t === 'select') return 'combobox'
    return t === 'button' || t === 'summary' ? 'button' : 'clickable'
  }
`

/**
 * Lists visible interactive elements as `[ref] role "name"` lines and remembers them by ref,
 * the same text-snapshot approach browser-automation harnesses (Playwright MCP, Claude in Chrome) use.
 * Same-document only: cross-origin iframes are not reached.
 */
export const SNAPSHOT_JS = `(() => {
  ${HELPERS}
  const refs = []
  const lines = []
  for (const el of found) {
    if (refs.length >= 150) break
    if (!visible(el)) continue
    // Skip wrappers whose only purpose is a focusable child already listed
    if (refs.some((p) => p.contains(el) && roleOf(p) !== 'clickable')) continue
    const role = roleOf(el)
    const name = nameOf(el)
    if (!name && role === 'clickable') continue
    let extra = ''
    if ('value' in el && role === 'textbox' && el.value) extra = ' value="' + clean(el.value).slice(0, 40) + '"'
    if ('checked' in el && (role === 'checkbox' || role === 'radio')) extra = el.checked ? ' [x]' : ' [ ]'
    if (el.isContentEditable && clean(el.innerText)) extra = ' value="' + clean(el.innerText).slice(0, 40) + '"'
    // Only links to one item: menus and profiles would add thousands of characters to every snapshot
    const href = el.tagName === 'A' ? linkOf(el) : ''
    if (href && ${ITEM_LINK}.test(href)) extra += ' → ' + href
    refs.push(el)
    lines.push('[' + refs.length + '] ' + role + ' "' + name + '"' + extra)
  }
  window.__agentRefs = refs
  return {
    title: document.title,
    url: location.href,
    elements: lines.join('\\n'),
    text: (${READER})(3000)
  }
})()`

/**
 * Where `ref` is on screen. `reveal` (click, type) scrolls it into view first; the wheel passes false, since
 * re-centering the element would undo the scroll it is about to make (null when off screen: wheel the page).
 */
export const POINT_JS = (ref: number, reveal = true): string => `(() => {
  ${HELPERS}
  const el = window.__agentRefs && window.__agentRefs[${ref - 1}]
  if (!el || !el.isConnected) return null
  ${reveal ? "el.scrollIntoView({ block: 'center', inline: 'center' })" : ''}
  const r = el.getBoundingClientRect()
  const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2)
  ${reveal ? '' : 'if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null'}
  return { x, y, label: roleOf(el) + ' "' + nameOf(el) + '"' }
})()`

export const READ_JS = `(${READER})(12000)`

/** What `ref` is (`button "Gửi"`), without scrolling or clicking: what the approval check reads before a click. */
export const REF_LABEL_JS = (ref: number): string => `(() => {
  ${HELPERS}
  const el = window.__agentRefs && window.__agentRefs[${ref - 1}]
  return el && el.isConnected ? roleOf(el) + ' "' + nameOf(el) + '"' : null
})()`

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

const glob = (p: string): string => '^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'

/**
 * Center of the first element matching the locator, looking inside the topmost dialog when one is open.
 * Unlike the snapshot it ignores opacity, since sites hide native radios and checkboxes under their own drawing.
 */
export const FIND_JS = (loc: Locator): string => `(() => {
  ${HELPERS}
  const names = ${JSON.stringify([loc.name].flat().map(glob))}.map((p) => new RegExp(p, 'i'))
  const role = ${JSON.stringify(loc.role ?? null)}
  const dialogs = [...document.querySelectorAll('[role=dialog]')].filter((d) => d.getBoundingClientRect().height > 2)
  const scope = dialogs[dialogs.length - 1]
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width >= 2 && r.height >= 2 && s.visibility !== 'hidden' && s.display !== 'none' }
  const match = (el) => (!role || roleOf(el) === role) && names.some((re) => re.test(nameOf(el))) && shown(el)
  const el = (scope && found.find((e) => scope.contains(e) && match(e))) || found.find(match)
  if (!el) return null
  el.scrollIntoView({ block: 'center', inline: 'center' })
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
})()`



/** True when keyboard focus sits in something typeable (looking through open shadow roots). */
export const EDITABLE_FOCUS_JS = `(() => {
  let a = document.activeElement
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement
  if (!a) return false
  if (a.isContentEditable || a.tagName === 'TEXTAREA') return true
  return a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image'].includes(a.type)
})()`

/**
 * What a screenshot of `ref` should frame: the post or message it sits in (else the element), scrolled to the top
 * of the view, the link to cite with it (an item link of its own or inside it, else the page), and its first line,
 * so the model can tell when it framed the wrong thing.
 */
export const CAPTURE_JS = (ref: number | undefined): string => `(() => {
  const linkOf = ${LINK_OF}
  const page = linkOf({ href: location.href, getAttribute: () => location.href })
  if (!${ref ?? 0}) return { url: page, rect: null, text: document.title }
  const el = window.__agentRefs && window.__agentRefs[${(ref ?? 0) - 1}]
  if (!el || !el.isConnected) return null
  const box = el.closest('article, [role=article], [aria-posinset], [role=row], li') || el
  box.scrollIntoView({ block: 'start' })
  scrollBy(0, -Math.round(innerHeight / 10)) // out from under a sticky top bar
  const r = box.getBoundingClientRect()
  const x = Math.max(0, r.left), y = Math.max(0, r.top)
  const item = (h) => h && ${ITEM_LINK}.test(h)
  const own = el.tagName === 'A' ? linkOf(el) : ''
  return {
    url: [own, ...[...box.querySelectorAll('a[href]')].map(linkOf)].find(item) || page,
    text: (box.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
    rect: { x: Math.round(x), y: Math.round(y), width: Math.round(Math.min(r.right, innerWidth) - x), height: Math.round(Math.min(r.bottom, innerHeight) - y) }
  }
})()`

