import { describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { AppLock } from '../src/main/desktop/lock'

describe('AppLock', () => {
  it('stays open and cannot lock without a password', () => {
    const lock = new AppLock(new Db(':memory:'))
    lock.lock()
    expect(lock.locked).toBe(false)
  })

  it('stores only a hash, starts locked on next launch and checks the password', () => {
    const db = new Db(':memory:')
    new AppLock(db).setPassword('bi mat', '')
    expect(db.getSetting('appLock')).not.toContain('bi mat')
    const lock = new AppLock(db)
    expect(lock.locked).toBe(true)
    expect(lock.unlock('sai')).toBe(false)
    expect(lock.locked).toBe(true)
    expect(lock.unlock('bi mat')).toBe(true)
    expect(lock.locked).toBe(false)
  })

  it('needs the current password to change or remove it', () => {
    const lock = new AppLock(new Db(':memory:'))
    lock.setPassword('a', '')
    expect(() => lock.setPassword('', 'sai')).toThrow()
    expect(lock.enabled).toBe(true)
    lock.setPassword('', 'a')
    expect(lock.enabled).toBe(false)
  })

  it('recovers a forgotten password once per code, ignoring code formatting', () => {
    const db = new Db(':memory:')
    const first = new AppLock(db).setPassword('cu', '')!
    const lock = new AppLock(db)
    expect(lock.recover('0000-0000-0000-0000-0000', 'moi')).toBeNull()
    expect(lock.locked).toBe(true)
    expect(lock.verify('cu')).toBe(true)

    const second = lock.recover(first.toLowerCase().replaceAll('-', ' '), 'moi')
    expect(second).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){4}$/)
    expect(lock.locked).toBe(false)
    expect(lock.verify('cu')).toBe(false)
    expect(lock.verify('moi')).toBe(true)
    expect(lock.recover(first, 'khac')).toBeNull()
    expect(db.getSetting('appLockRecovery')).not.toContain(second!.replaceAll('-', '').toLowerCase())
  })

  it('needs a new password to recover and drops the code with the lock', () => {
    const db = new Db(':memory:')
    const lock = new AppLock(db)
    const code = lock.setPassword('a', '')!
    expect(lock.recover(code, '')).toBeNull()
    lock.setPassword('', 'a')
    expect(db.getSetting('appLockRecovery')).toBeUndefined()
    expect(lock.recover(code, 'b')).toBeNull()
  })
})
