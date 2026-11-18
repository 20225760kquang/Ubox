import { describe, expect, it } from 'vitest'
import { isSafeHref } from '../src/renderer/src/views/Markdown'

describe('isSafeHref', () => {
  it('keeps web and mail links only', () => {
    expect(['https://www.facebook.com/groups/1', 'http://example.com', 'mailto:a@b.vn', ' HTTPS://X.VN'].map(isSafeHref)).toEqual([true, true, true, true])
    expect(['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,<b>', 'file:///etc/passwd', 'vbscript:x', '', '/relative', 'https:evil'].map(isSafeHref)).toEqual(
      new Array(8).fill(false)
    )
  })
})
