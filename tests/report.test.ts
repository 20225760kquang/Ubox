import { describe, expect, it } from 'vitest'
import { readReport } from '../src/shared/report'

describe('readReport', () => {
  it('reads [SILENT] as the whole reply, its first or its last line, not inside a sentence', () => {
    for (const r of ['', ' [SILENT] ', 'Suy luận dài.\n\n[SILENT]', '**[SILENT]**\nKhông có bài mới.']) expect(readReport(r).silent, r).toBe(true)
    expect(readReport('Agent trả về [SILENT] khi rảnh.\nHết.').silent).toBe(false)
  })

  it('keeps what follows [REPORT], split into its headline and details', () => {
    for (const mark of ['[REPORT]\n', '[REPORT] ', '**[REPORT]**\n'])
      expect(readReport(`Đã đủ dữ liệu, dừng đọc.\n\n${mark}9 bài mới\n\n1. Bài A\n2. Bài B`)).toEqual({
        silent: false,
        text: '9 bài mới\n\n1. Bài A\n2. Bài B',
        headline: '9 bài mới',
        body: '1. Bài A\n2. Bài B'
      })
  })

  it('never loses a report to a missing or misplaced marker', () => {
    expect(readReport('9 bài mới\n\n1. Bài A').text).toBe('9 bài mới\n\n1. Bài A')
    expect(readReport('9 bài mới\n[REPORT]').text).toBe('9 bài mới')
  })
})
