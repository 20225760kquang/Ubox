/**
 * The page as the browser's accessibility tree sees it (CDP `Accessibility.getFullAXTree`), rendered as one list in
 * page order: controls and text, each with the id of its DOM node. Roles and names are the browser's own, and
 * whatever is hidden from assistive tech (display:none, aria-hidden, the page behind a modal) is already left out,
 * so nothing here guesses what is clickable: any line with an id can be clicked, including text in a plain <div>
 * that only a click handler makes interactive. Ported from browser-use's `bu.state()` (browser_use/ax.py).
 */

export interface AxValue {
  type?: string
  value?: unknown
}
export interface AxNode {
  nodeId: string
  ignored?: boolean
  role?: AxValue
  name?: AxValue
  value?: AxValue
  properties?: { name: string; value: AxValue }[]
  childIds?: string[]
  backendDOMNodeId?: number
}

/** One line of the snapshot; `id` is the DOM node to act on (absent for headings and frame markers) */
export interface Line {
  id?: number
  text: string
  /** A control's line, as opposed to text or a heading */
  control?: boolean
}

/** What an id was when last shown: how a ref that went stale is found again, and what approvals call it */
export interface Seen {
  role: string
  name: string
}

const CONTROLS = new Set(
  'button link textbox searchbox combobox listbox option checkbox radio switch slider spinbutton tab menuitem menuitemcheckbox menuitemradio treeitem'.split(
    ' '
  )
)
/** Text inside one of these is one line; text across them is not joined */
const BLOCKS = new Set(['paragraph', 'listitem', 'row', 'LabelText', 'article', 'dialog', 'alertdialog', 'cell', 'gridcell'])
const SURFACES = new Set(['dialog', 'alertdialog'])
const MAX_NAME = 150
const MAX_TEXT = 600

const str = (v: AxValue | undefined): string => (v?.value === undefined || v.value === null ? '' : String(v.value))
/** Whitespace as the page shows it; zero-width and joiner characters dropped (Facebook pads text with them to defeat scraping) */
const norm = (s: string): string =>
  s
    // Icon fonts draw glyphs from the private use area: nothing a reader of the text can use
    .replace(/[\u034F\u200B-\u200F\u2060\uFEFF\uE000-\uF8FF]/g, '')
    .replace(/[ \t\n\r\f]+/g, ' ')
    .trim()
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s)
const prop = (n: AxNode, name: string): unknown => n.properties?.find((p) => p.name === name)?.value?.value

/**
 * A link as the model may cite it: no tracking parameters (Facebook's `__cft__`/`__tn__` change per view), no
 * fragment unless it is a route (Gmail's `#inbox/<id>`), and nothing too long to quote.
 */
export function cleanUrl(href: string): string {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return ''
  }
  if (!/^https?:$/.test(u.protocol)) return ''
  for (const k of [...u.searchParams.keys()])
    if (/^(__cft__|__tn__|utm_|fbclid$|mibextid$|refid$|ref$|rdid$|paipv$|eav$)/.test(k)) u.searchParams.delete(k)
  if (!/^#[\w-]*\//.test(u.hash)) u.hash = ''
  const s = u.toString()
  return s.length > 200 ? '' : s
}

/** Renders the tree; `previous` marks lines that are new since the last look with `*`, as browser-use does. */
export function renderAx(
  nodes: AxNode[],
  previous?: Map<number, Seen>,
  /** DOM nodes only a click handler makes interactive (cursor:pointer rows): their text gets its own line and id */
  rows: Set<number> = new Set()
): { lines: Line[]; seen: Map<number, Seen> } {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]))
  const seen = new Map<number, Seen>()
  const lines: Line[] = []
  let text: string[] = []
  let textId: number | undefined
  /** The row or block the text sits in: its id when the text has no node of its own (CSS ::before content) */
  let owner: number | undefined

  const flush = (): void => {
    if (text.length) lines.push({ id: textId, text: `${textId ? `[${textId}] ` : ''}${clip(text.join(' '), MAX_TEXT)}` })
    text = []
    textId = undefined
  }
  const mark = (id: number): string => (previous?.size && !previous.has(id) ? '*' : '')

  const walk = (n: AxNode | undefined, said: string): void => {
    if (!n) return
    const kids = (): void => n.childIds?.forEach((c) => walk(byId.get(c), said))
    const row = n.backendDOMNodeId !== undefined && rows.has(n.backendDOMNodeId)
    const inside = (): void => {
      const up = owner
      owner = n.backendDOMNodeId ?? owner
      flush()
      kids()
      flush()
      owner = up
    }
    if (n.ignored) return row ? inside() : kids()
    const role = str(n.role)
    const name = norm(str(n.name))
    const id = n.backendDOMNodeId
    if (role === 'StaticText') {
      // Text already said as a control's name (a button's label) is not repeated
      if (name && !said.includes(name.toLowerCase())) {
        if (!text.length) textId = id ?? owner
        text.push(name)
        if (id) seen.set(id, { role: 'text', name })
      }
      return
    }
    if (role === 'InlineTextBox') return
    if (role === 'heading' && name) {
      flush()
      lines.push({ text: `## ${clip(name, MAX_NAME)}` })
      n.childIds?.forEach((c) => walk(byId.get(c), `${said} ${name.toLowerCase()}`))
      return flush()
    }
    if (role === 'image' && name && !said.includes(name.toLowerCase())) {
      if (!text.length) textId = id
      text.push(`(ảnh: ${clip(name, MAX_NAME)})`)
      return
    }
    if (SURFACES.has(role)) {
      flush()
      lines.push({ id, text: `${id ? `[${id}] ` : ''}--- ${role}${name ? ` "${clip(name, MAX_NAME)}"` : ''} ---` })
      if (id) seen.set(id, { role, name })
      kids()
      return flush()
    }
    const value = norm(str(n.value))
    const editable = Boolean(prop(n, 'editable'))
    // Focusable wrappers (a tabindex=-1 <main>) are controls only with a name, value or editing
    const focusable = Boolean(prop(n, 'focusable')) && role !== 'RootWebArea' && (name || value || editable)
    if (!id || !(CONTROLS.has(role) || focusable)) {
      // A focusable element with no name of its own (a <div tabindex=-1> row that only a click handler makes
      // interactive) keeps its text on its own line, so each such row has its own id to click
      if (!BLOCKS.has(role) && !prop(n, 'focusable') && !row) return kids()
      return inside()
    }
    flush()
    // Its label printed just before it as text says nothing the control's own line does not
    const prev = lines.at(-1)
    if (prev && !prev.control && name && prev.text.replace(/^\[\d+\] /, '').toLowerCase() === name.toLowerCase()) lines.pop()
    const checked = prop(n, 'checked')
    const expanded = prop(n, 'expanded')
    const states = [
      checked === undefined ? '' : checked === 'false' || checked === false ? 'unchecked' : 'checked',
      expanded === undefined ? '' : expanded ? 'expanded' : 'collapsed',
      prop(n, 'selected') ? 'selected' : '',
      prop(n, 'disabled') ? 'disabled' : '',
      prop(n, 'focused') ? 'focused' : ''
    ].filter(Boolean)
    const shown = role === 'generic' && editable ? 'textbox' : role
    const url = role === 'link' ? cleanUrl(str(n.properties?.find((p) => p.name === 'url')?.value)) : ''
    seen.set(id, { role: shown, name })
    lines.push({
      id,
      control: true,
      text:
        `${mark(id)}[${id}] ${shown}` +
        (name ? ` "${clip(name, MAX_NAME)}"` : '') +
        (value && value !== name ? ` = "${clip(value, 100)}"` : '') +
        (states.length ? ` ${states.join(' ')}` : '') +
        (url ? ` → ${url}` : '')
    })
    // What the line showed counts as said; the rest of a card link's text still prints below it
    const inner = `${said} ${clip(name, MAX_NAME)} ${value}`.toLowerCase()
    n.childIds?.forEach((c) => walk(byId.get(c), inner))
    flush()
  }

  walk(nodes[0], '')
  flush()
  return { lines, seen }
}

/**
 * Fits the lines into `budget` characters around where the user is looking: the top of the page (header, menus)
 * gets a small share, then everything from `anchor` (the first line on screen) down. Cut parts say so, with the
 * direction to scroll.
 */
export function fitLines(lines: Line[], anchor: number, budget: number): string[] {
  const size = (ls: Line[]): number => ls.reduce((s, l) => s + l.text.length + 1, 0)
  if (size(lines) <= budget) return lines.map((l) => l.text)
  const take = (from: Line[], room: number): Line[] => {
    const out: Line[] = []
    let used = 0
    for (const l of from) {
      if (used + l.text.length + 1 > room) break
      out.push(l)
      used += l.text.length + 1
    }
    return out
  }
  const head = take(lines.slice(0, anchor), Math.floor(budget * 0.15))
  const body = take(lines.slice(anchor), budget - size(head))
  const above = anchor - head.length
  const below = lines.length - anchor - body.length
  return [
    ...head.map((l) => l.text),
    ...(above > 0 ? [`… ${above} dòng phía trên đã lược (cuộn lên để xem)`] : []),
    ...body.map((l) => l.text),
    ...(below > 0 ? [`… ${below} dòng phía dưới đã lược (cuộn xuống để xem)`] : [])
  ]
}

/** `*` wildcards, case and spacing ignored, whole name: how skill steps name elements */
export const globRe = (p: string): RegExp =>
  new RegExp(`^${p.split('*').map((s) => norm(s).replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')

/**
 * Finds the node a skill step means, by role and name. Inside an open dialog first: the page behind a modal is not
 * in the tree at all, and a non-modal one (a chat popup) usually holds what the step is after.
 */
export function findNode(nodes: AxNode[], role: string | undefined, names: string[]): number | undefined {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]))
  const res = names.map(globRe)
  const hits: { id: number; inDialog: boolean }[] = []
  const walk = (n: AxNode | undefined, inDialog: boolean): void => {
    if (!n) return
    const r = str(n.role)
    const here = inDialog || (!n.ignored && SURFACES.has(r))
    const shown = r === 'generic' && prop(n, 'editable') ? 'textbox' : r === 'StaticText' ? 'text' : r
    const name = norm(str(n.name))
    // A nameless node matches only "*" and only as a container (a dialog), never as an empty piece of text
    const named = name || (r !== 'StaticText' && r !== 'InlineTextBox' && r !== 'generic')
    if (!n.ignored && n.backendDOMNodeId && named && (!role || role === shown) && r !== 'InlineTextBox' && res.some((re) => re.test(name)))
      hits.push({ id: n.backendDOMNodeId, inDialog: here })
    n.childIds?.forEach((c) => walk(byId.get(c), here))
  }
  walk(nodes[0], false)
  return (hits.find((h) => h.inDialog) ?? hits[0])?.id
}
