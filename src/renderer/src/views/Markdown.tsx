import { useEffect, useRef } from 'react'
import { default_renderer, HREF, parser, parser_end, parser_write, SRC, type Parser } from 'streaming-markdown'

/** Links in a reply may come from page text the agent read, so only web and mail links become clickable. */
export const isSafeHref = (url: string): boolean => /^(https?:\/\/|mailto:)/i.test(url.trim())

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
    let s = state.current
    // A new turn or another message: start over instead of appending
    if (!s || s.ended || !text.startsWith(s.written)) {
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
    if (text.length > s.written.length) {
      parser_write(s.parser, text.slice(s.written.length))
      s.written = text
    }
    if (done && !s.ended) {
      parser_end(s.parser)
      s.ended = true
    }
  }, [text, done])

  return <div ref={root} className={`md ${className}`} />
}
