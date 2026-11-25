import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { safeFilename, uniquePath } from '../src/main/desktop/downloads'

describe('safeFilename', () => {
  it('strips directories and rejects dot names', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd')
    expect(safeFilename('..\\..\\evil.exe')).toBe('evil.exe')
    expect(safeFilename('..')).toBe('download')
    expect(safeFilename('')).toBe('download')
  })
})

describe('uniquePath', () => {
  it('keeps the name when free and numbers it otherwise', () => {
    expect(uniquePath('/d', 'a.pdf', () => false)).toBe(join('/d', 'a.pdf'))
    const taken = new Set([join('/d', 'a.pdf'), join('/d', 'a (1).pdf')])
    expect(uniquePath('/d', 'a.pdf', (p) => taken.has(p))).toBe(join('/d', 'a (2).pdf'))
  })
})
