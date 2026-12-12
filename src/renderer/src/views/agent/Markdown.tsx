import { useEffect, useRef } from 'react'
import { default_renderer, HREF, parser, parser_end, parser_write, SRC, type Parser } from 'streaming-markdown'

/** Links in a reply may come from page text the agent read, so only web and mail links become clickable. */
export const isSafeHref = (url: string): boolean => /^(https?:\/\/|mailto:)/i.test(url.trim())

/**
 * Kept as is: a code span, an unclosed one up to the line end, a link target `](...)` and a bare web address, since
 * the parser does not unescape addresses (`dng\_o.km` reached the browser as `dng/_o.km`). Escaped: underscores
 * between two letters/digits.
 */
const INTRAWORD_UNDERSCORE = /(`+)[^]*?\1|`+[^]*$|\]\([^)\s]*|https?:\/\/\S*|(?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu

/**
 * streaming-markdown opens italics at any `_`, so `no_change` in a table cell swallowed the cell's `|` and broke
 * the table. GFM never starts emphasis inside a word; escaping those underscores (outside code) gives that rule.
 */
export function escapeIntrawordUnderscores(md: string): string {
  let fence = false
  return md
    .split('\n')
    .map((line) => {
      if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence
      else if (!fence) line = line.replace(INTRAWORD_UNDERSCORE, (m) => (m[0] === '_' ? '\\_'.repeat(m.length) : m))
      return line
    })
    .join('\n')
}

/**
 * What to hand the parser so far. While streaming, underscores at the very end are held back: until the next
 * character arrives it is unknown whether they sit inside a word.
 */
export const markdownSource = (text: string, done: boolean): string => {
  const md = escapeIntrawordUnderscores(text)
  return done ? md : md.replace(/(?<=[\p{L}\p{N}])_+$/u, '')
}

/**
 * Renders Markdown as it streams in, the way Hermes WebUI does: streaming-markdown builds DOM nodes from each
 * chunk (text always as text nodes, never parsed HTML), so a half-written table or list already shows correctly.
 */
export function Markdown({ text, done, className = '' }: { text: string; done: boolean; className?: string }): React.ReactNode {
  const root = useRef<HTMLDivElement>(null)
  const state = useRef<{ parser: Parser; written: string; ended: boolean } | null>(null)

  useEffect(() => {
    const el = root.current
    if (!el) return
    const md = markdownSource(text, done)
    let s = state.current
    // A new turn or another message: start over instead of appending
    if (!s || s.ended || !md.startsWith(s.written)) {
      el.replaceChildren()
      const renderer = default_renderer(el)
      const setAttr = renderer.set_attr
      renderer.set_attr = (data, type, value) => {
        if (type === SRC) return // remote images are blocked by the CSP anyway
        if (type === HREF) {
          if (!isSafeHref(value)) return
          // Opened by the main window's open handler in the user's browser, never inside Ubox
          const a = data.nodes[data.index]
          a.setAttribute('target', '_blank')
          a.setAttribute('rel', 'noopener noreferrer')
        }
        setAttr(data, type, value)
      }
      s = state.current = { parser: parser(renderer), written: '', ended: false }
    }
    if (md.length > s.written.length) {
      parser_write(s.parser, md.slice(s.written.length))
      s.written = md
    }
    if (done && !s.ended) {
      parser_end(s.parser)
      s.ended = true
    }
  }, [text, done])

  return <div ref={root} className={`md ${className}`} />
}
