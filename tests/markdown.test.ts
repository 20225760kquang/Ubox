import { describe, expect, it } from 'vitest'
import { parser, parser_end, parser_write, token_to_string, type Any_Renderer } from 'streaming-markdown'
import { escapeIntrawordUnderscores, isSafeHref, markdownSource } from '../src/renderer/src/views/agent/Markdown'

describe('isSafeHref', () => {
  it('keeps web and mail links only', () => {
    expect(['https://www.facebook.com/groups/1', 'http://example.com', 'mailto:a@b.vn', ' HTTPS://X.VN'].map(isSafeHref)).toEqual([true, true, true, true])
    expect(['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,<b>', 'file:///etc/passwd', 'vbscript:x', '', '/relative', 'https:evil'].map(isSafeHref)).toEqual(
      new Array(8).fill(false)
    )
  })
})

/** Parses like the chat does (markdownSource on every growing prefix) and returns the token stream as text. */
function render(text: string, chunk = 1): string {
  const out: string[] = []
  const r = {
    data: undefined,
    add_token: (_d: unknown, t: number) => out.push(`<${token_to_string(t as never)}>`),
    end_token: () => out.push('</>'),
    add_text: (_d: unknown, t: string) => out.push(t),
    set_attr: () => {}
  } as unknown as Any_Renderer
  const p = parser(r)
  let written = ''
  for (let i = chunk; i < text.length + chunk; i += chunk) {
    const done = i >= text.length
    const md = markdownSource(text.slice(0, i), done)
    expect(md.startsWith(written)).toBe(true) // never has to start over mid-stream
    parser_write(p, md.slice(written.length))
    written = md
  }
  parser_end(p)
  return out.join('')
}

describe('Markdown underscores', () => {
  it('keeps a table whole when a cell has snake_case text, streamed in any chunk size', () => {
    const table = '| Job | Trạng thái |\n|---|---|\n| a | ✅ ok (no_change) |\n| b | ⚠️ trùng (no_change) |\n'
    for (const chunk of [1, 3, 7, 1000]) {
      const html = render(table, chunk)
      expect(html.match(/<Table>/g)).toHaveLength(1)
      expect(html.match(/<Table_Row>/g)).toHaveLength(3)
      expect(html).not.toContain('Italic')
      expect(html).toContain('no_change')
    }
  })

  it('escapes only underscores inside words, outside code', () => {
    expect(escapeIntrawordUnderscores('no_change và snake__case')).toBe('no\\_change và snake\\_\\_case')
    expect(escapeIntrawordUnderscores('_nghiêng_ và __đậm__')).toBe('_nghiêng_ và __đậm__')
    expect(escapeIntrawordUnderscores('dùng `no_change` hoặc ``a_b``')).toBe('dùng `no_change` hoặc ``a_b``')
    expect(escapeIntrawordUnderscores('```\nx_y\n```\nx_y')).toBe('```\nx_y\n```\nx\\_y')
    expect(escapeIntrawordUnderscores('đã có no\\_change')).toBe('đã có no\\_change')
    const url = 'https://www.threads.com/@dng_o.km/post/X'
    expect(escapeIntrawordUnderscores(`[bài của dng_o](${url}) và ${url} a_b`)).toBe(`[bài của dng\\_o](${url}) và ${url} a\\_b`)
  })

  it('still renders asterisk and underscore emphasis and inline code', () => {
    const html = render('*a* **b** _c_ `d_e`')
    expect(html).toContain('<Italic_Ast>a</>')
    expect(html).toContain('<Strong_Ast>b</>')
    expect(html).toContain('<Italic_Und>c</>')
    expect(html).toContain('<Code_Inline>d_e</>')
  })
})
