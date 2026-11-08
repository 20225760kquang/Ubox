import { describe, expect, it } from 'vitest'
import { isHttpsUrl, sameSite } from '../src/main/recipes'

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
