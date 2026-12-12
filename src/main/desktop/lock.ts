import { t } from '../../shared/i18n'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Db } from './db'

const PASSWORD = 'appLock'
const RECOVERY = 'appLockRecovery'
const hash = (value: string, salt: Buffer): Buffer => scryptSync(value, salt, 32)

/** Dashes and case are only for reading the code aloud or retyping it. */
const normalizeCode = (code: string): string => code.replace(/[^0-9a-f]/gi, '').toLowerCase()

/** Password lock of the UI. Kept out of AppSettings so the hashes never travel to the renderer. */
export class AppLock {
  locked: boolean

  constructor(private db: Db) {
    this.locked = this.enabled
  }

  get enabled(): boolean {
    return Boolean(this.db.getSetting(PASSWORD))
  }

  private store(key: string, value: string): void {
    const salt = randomBytes(16)
    this.db.setSetting(key, `${salt.toString('hex')}:${hash(value, salt).toString('hex')}`)
  }

  private matches(key: string, value: string): boolean {
    const stored = this.db.getSetting(key)
    if (!stored) return false
    const [salt, expected] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
    return timingSafeEqual(hash(value, salt), expected)
  }

  /** Sets the password and a fresh one-time-visible recovery code, which is returned. */
  private install(password: string): string {
    const code = randomBytes(10).toString('hex')
    this.store(PASSWORD, password)
    this.store(RECOVERY, code)
    return code.toUpperCase().match(/.{4}/g)!.join('-')
  }

  verify(password: string): boolean {
    return !this.enabled || this.matches(PASSWORD, password)
  }

  /** Replaces the password and returns its new recovery code, or removes the lock when `next` is empty. */
  setPassword(next: string, current: string): string | null {
    if (!this.verify(current)) throw new Error(t('Mật khẩu hiện tại không đúng'))
    if (next) return this.install(next)
    this.db.deleteSetting(PASSWORD)
    this.db.deleteSetting(RECOVERY)
    this.locked = false
    return null
  }

  /** Forgotten password: a valid code sets a new password, unlocks, and is replaced. Null when the code is wrong. */
  recover(code: string, next: string): string | null {
    if (!next || !this.matches(RECOVERY, normalizeCode(code))) return null
    this.locked = false
    return this.install(next)
  }

  unlock(password: string): boolean {
    if (!this.verify(password)) return false
    this.locked = false
    return true
  }

  lock(): void {
    if (this.enabled) this.locked = true
  }
}
