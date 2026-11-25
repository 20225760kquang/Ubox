import { describe, expect, it } from 'vitest'
import { escapeHtml, splitMarkdown, toTelegramHtml } from '../src/main/agent/channels/telegram-format'

describe('toTelegramHtml', () => {
  it('maps the agent Markdown to Telegram HTML', () => {
    expect(toTelegramHtml('## 🔍 Kết quả\n- **Job A** chạy *đúng* lịch, `no_change`\n> trích dẫn')).toBe(
      '<b>🔍 Kết quả</b>\n• <b>Job A</b> chạy <i>đúng</i> lịch, <code>no_change</code>\n<blockquote>trích dẫn</blockquote>'
    )
  })

  it('escapes HTML from the model or page text and keeps snake_case and URLs intact', () => {
    expect(toTelegramHtml('a <b>x</b> & no_change_here')).toBe('a &lt;b&gt;x&lt;/b&gt; &amp; no_change_here')
    expect(toTelegramHtml('[bài](https://facebook.com/groups/_x_/posts/1?a=1&b=2)')).toBe(
      '<a href="https://facebook.com/groups/_x_/posts/1?a=1&amp;b=2">bài</a>'
    )
    expect(toTelegramHtml('[xấu](javascript:alert(1))')).not.toContain('<a')
  })

  it('sends code fences and tables as monospace blocks', () => {
    expect(toTelegramHtml('```js\nif (a < b) x_y()\n```')).toBe('<pre><code class="language-js">if (a &lt; b) x_y()</code></pre>')
    expect(toTelegramHtml('| Job | Trạng thái |\n|---|---|\n| **Theo dõi** | no_change |\n| B | lỗi |')).toBe(
      '<pre>Job       Trạng thái\nTheo dõi  no_change\nB         lỗi</pre>'
    )
  })
})

describe('splitMarkdown', () => {
  it('keeps short messages whole and splits long ones at line boundaries under the limit', () => {
    expect(splitMarkdown('xin chào')).toEqual(['xin chào'])
    const long = Array.from({ length: 50 }, (_, i) => `Dòng ${i} ${'x'.repeat(80)}`).join('\n')
    const parts = splitMarkdown(long, 1000)
    expect(parts.length).toBeGreaterThan(3)
    expect(parts.every((p) => p.length <= 1000)).toBe(true)
    expect(parts.join('\n')).toBe(long)
  })

  it('closes and reopens a code fence cut between chunks, and cuts one very long line', () => {
    const md = '```\n' + Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n```'
    const parts = splitMarkdown(md, 80)
    expect(parts.every((p) => (p.match(/```/g) ?? []).length === 2)).toBe(true)
    expect(splitMarkdown('y'.repeat(250), 100).map((p) => p.length)).toEqual([100, 100, 50])
  })

  it('escapes the three HTML characters', () => {
    expect(escapeHtml('<a & b>')).toBe('&lt;a &amp; b&gt;')
  })
})
