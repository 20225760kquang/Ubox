import { describe, expect, it } from 'vitest'
import { checkOptions, isHttpsUrl, moveTo, sameSite } from '../src/main/desktop/recipes'

describe('isHttpsUrl', () => {
  it('accepts only well-formed https addresses', () => {
    expect(isHttpsUrl('https://app.example.com/x')).toBe(true)
    expect(isHttpsUrl('http://example.com')).toBe(false)
    expect(isHttpsUrl('https://')).toBe(false)
    expect(isHttpsUrl('javascript:alert(1)')).toBe(false)
  })
})

describe('sameSite', () => {
  it('matches subdomains of one registrable domain', () => {
    expect(sameSite('https://accounts.google.com/a', 'https://mail.google.com/')).toBe(true)
    expect(sameSite('https://a.example.com.vn', 'https://b.example.com.vn')).toBe(true)
  })
  it('rejects other domains and lookalikes', () => {
    expect(sameSite('https://evil.com/', 'https://mail.google.com/')).toBe(false)
    expect(sameSite('https://google.com.evil.io/', 'https://google.com/')).toBe(false)
    expect(sameSite('https://a.com.vn', 'https://b.com.vn')).toBe(false)
    expect(sameSite('not a url', 'https://google.com/')).toBe(false)
  })
})

describe('moveTo', () => {
  it('moves both directions and can reach the ends', () => {
    expect(moveTo(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
    expect(moveTo(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(moveTo(['a', 'b'], 'a', 'zzz')).toEqual(['a', 'b'])
  })
})

describe('checkOptions', () => {
  it('accepts raster data URLs and rejects SVG', () => {
    expect(() => checkOptions({ icon: 'data:image/png;base64,AAAA' })).not.toThrow()
    expect(() => checkOptions({ icon: '' })).not.toThrow()
    expect(() => checkOptions({ icon: 'data:image/svg+xml;base64,AAAA' })).toThrow()
    expect(() => checkOptions({ icon: 'https://evil.example/x.png' })).toThrow()
  })

  it('validates proxy and user agent', () => {
    expect(() => checkOptions({ proxy: 'socks5://127.0.0.1:1080', userAgent: 'Mozilla/5.0' })).not.toThrow()
    expect(() => checkOptions({ proxy: 'ftp://x:1' })).toThrow()
    expect(() => checkOptions({ proxy: 'http://user:pw@x:1' })).toThrow()
    expect(() => checkOptions({ userAgent: 'a\r\nX-Evil: 1' })).toThrow()
  })
})
