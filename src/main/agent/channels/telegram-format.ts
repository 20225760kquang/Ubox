/**
 * Markdown from the agent → the HTML subset Telegram's Bot API accepts (b, i, s, code, pre, a, blockquote).
 * Telegram has no headings, lists or tables: headings become bold lines, bullets become "•", and tables are
 * sent as monospace blocks so their columns still line up. Anything the parser rejects is resent as plain text
 * by the caller, so this only has to be right for the common shapes.
 */

/** Telegram rejects messages over 4096 characters; leave room for the HTML tags added to a chunk. */
export const MAX_CHUNK = 3500

export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function inline(text: string): string {
  // Code spans first, so nothing inside them is formatted
  const codes: string[] = []
  let s = text.replace(/`([^`\n]+)`/g, (_m, c: string) => `\u0000${codes.push(c) - 1}\u0000`)
  s = escapeHtml(s)
  // Links next, kept aside too: underscores in a URL must not turn into italics
  const links: string[] = []
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_m, label: string, url: string) => `\u0001${links.push(`<a href="${url.replace(/"/g, '&quot;')}">${label}</a>`) - 1}\u0001`
  )
  s = s
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(/(^|[^\p{L}\p{N}*])\*([^*\n]+)\*(?![\p{L}\p{N}*])/gu, '$1<i>$2</i>')
    .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, '$1<i>$2</i>')
    .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
  // The two placeholder characters below were inserted by this function itself
  /* eslint-disable no-control-regex */
  return s
    .replace(/\u0001(\d+)\u0001/g, (_m, i: string) => links[Number(i)])
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${escapeHtml(codes[Number(i)])}</code>`)
  /* eslint-enable no-control-regex */
}

export function toTelegramHtml(md: string): string {
  const out: string[] = []
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)\s*$/)
    if (fence) {
      const body: string[] = []
      while (++i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i])
      const lang = fence[2] ? ` class="language-${escapeHtml(fence[2])}"` : ''
      out.push(`<pre><code${lang}>${escapeHtml(body.join('\n'))}</code></pre>`)
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[] = []
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim())
      }
      i--
      out.push(`<pre>${escapeHtml(alignTable(rows))}</pre>`)
      continue
    }
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/)
    if (heading) {
      out.push(`<b>${inline(heading[1].replace(/\s*#+\s*$/, ''))}</b>`)
      continue
    }
    const bullet = line.match(/^(\s*)[-*+]\s+(.*)$/)
    if (bullet) {
      out.push(`${bullet[1]}• ${inline(bullet[2])}`)
      continue
    }
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      out.push(`<blockquote>${inline(quote[1])}</blockquote>`)
      continue
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      out.push('──────────')
      continue
    }
    out.push(inline(line))
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Pipe-table rows as space-padded columns, with the markup of each cell removed. */
function alignTable(rows: string[]): string {
  const cells = rows.map((r) =>
    r
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim().replace(/\*\*|__|`/g, ''))
  )
  const widths = cells[0]?.map((_, col) => Math.max(...cells.map((r) => (r[col] ?? '').length))) ?? []
  return cells.map((r) => r.map((c, col) => c.padEnd(widths[col] ?? 0)).join('  ').trimEnd()).join('\n')
}

/**
 * Splits Markdown into chunks under `max` characters at paragraph, then line, boundaries, never inside a code
 * fence when it can be avoided, so each chunk converts to valid HTML on its own.
 */
export function splitMarkdown(md: string, max = MAX_CHUNK): string[] {
  const chunks: string[] = []
  let current = ''
  let inFence = false
  for (const line of md.split('\n')) {
    const pieces = line.length > max ? line.match(new RegExp(`[^]{1,${max}}`, 'g'))! : [line]
    for (const piece of pieces) {
      if (current && current.length + piece.length + 1 > max) {
        chunks.push(inFence ? `${current}\n\`\`\`` : current)
        current = inFence ? '```' : ''
      }
      current += (current ? '\n' : '') + piece
    }
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
  }
  if (current.trim()) chunks.push(current)
  return chunks
}
