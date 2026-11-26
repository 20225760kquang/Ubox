import { describe, expect, it } from 'vitest'
import { resolveProxy } from '../src/main/desktop/net'

describe('resolveProxy', () => {
  const env = { HTTPS_PROXY: 'http://proxy.env:80' } as NodeJS.ProcessEnv
  it('prefers the setting, honours direct, and skips localhost', () => {
    expect(resolveProxy('https://api.x/v1', 'http://118.70.7.230:80', env)).toBe('http://118.70.7.230:80')
    expect(resolveProxy('https://api.x/v1', '', env)).toBe('http://proxy.env:80')
    expect(resolveProxy('https://api.x/v1', 'direct', env)).toBeNull()
    expect(resolveProxy('http://localhost:11434/v1', 'http://p:1', env)).toBeNull()
  })
})
