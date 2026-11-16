import { describe, expect, it } from 'vitest'
import { itemKey, parseCount } from '../src/main/agent/reader'

const post = (time: string, likes: number): string =>
  `Nguyễn Văn An\n${time}\nThông báo học bổng ABC năm 2026, hạn nộp hồ sơ cuối tháng này nhé mọi người\n${likes} lượt thích`

describe('itemKey', () => {
  it('ignores timestamps and counters that change between reads', () => {
    expect(itemKey(post('5 phút', 3))).toBe(itemKey(post('Vừa xong', 12)))
  })
  it('tells different posts apart', () => {
    expect(itemKey(post('5 phút', 3))).not.toBe(itemKey(post('5 phút', 3).replace('ABC', 'XYZ')))
  })
  it('falls back to short text for pages without long lines', () => {
    expect(itemKey('Bạn có 2 thông báo')).toBe(itemKey('Bạn có 3 thông báo'))
    expect(itemKey('ok')).not.toBe(itemKey('khác'))
  })
})

describe('parseCount', () => {
  it('reads Facebook counters in Vietnamese and English formats', () => {
    expect(parseCount('12')).toBe(12)
    expect(parseCount('1.234')).toBe(1234)
    expect(parseCount('1,2K')).toBe(1200)
    expect(parseCount('2,5 N')).toBe(2500)
    expect(parseCount('3.4k')).toBe(3400)
    expect(parseCount('1M')).toBe(1_000_000)
    expect(parseCount(null)).toBeNull()
    expect(parseCount('nhiều')).toBeNull()
  })
})
