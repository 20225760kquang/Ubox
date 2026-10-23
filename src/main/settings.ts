import type { Db } from './db'
import type { SocialSource } from './connectors/types'

export interface AppSettings {
  llmBaseUrl: string
  llmModel: string
  /** HTTP(S) proxy for LLM calls; empty = use HTTPS_PROXY env, "direct" = none */
  httpProxy: string
  telegramApiId: string
  /** Proxy for Telegram: "http://host:port" (CONNECT) or "socks5://host:port"; empty = direct */
  telegramProxy: string
  reminderMinutes: number
  enabledSocial: SocialSource[]
}

export const DEFAULT_SETTINGS: AppSettings = {
  llmBaseUrl: 'https://api.openai.com/v1',
  llmModel: 'gpt-4o-mini',
  httpProxy: '',
  telegramApiId: '',
  telegramProxy: '',
  reminderMinutes: 30,
  enabledSocial: ['facebook', 'instagram', 'threads', 'linkedin']
}

export type SecretKey = 'llmApiKey' | 'telegramApiHash' | 'telegramSession'
const SECRET_KEYS: SecretKey[] = ['llmApiKey', 'telegramApiHash', 'telegramSession']

export interface SecretCodec {
  encrypt(plain: string): Promise<string>
  decrypt(stored: string): Promise<string>
}

/**
 * Plain settings live as JSON in the settings table; secrets go through the OS keyring codec.
 * The keyring API is async, so secrets are decrypted once by `load()` and served from memory.
 */
export class SettingsStore {
  private secrets = new Map<SecretKey, string>()

  constructor(
    private db: Db,
    private codec: SecretCodec
  ) {}

  async load(): Promise<void> {
    for (const key of SECRET_KEYS) {
      const stored = this.db.getSetting(`secret:${key}`)
      if (!stored) continue
      try {
        this.secrets.set(key, await this.codec.decrypt(stored))
      } catch {
        // Unreadable (e.g. keyring changed): treat as not set
      }
    }
  }

  get(): AppSettings {
    const raw = this.db.getSetting('app')
    return { ...DEFAULT_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<AppSettings>) : {}) }
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.get(), ...patch }
    this.db.setSetting('app', JSON.stringify(next))
    return next
  }

  getSecret(key: SecretKey): string {
    return this.secrets.get(key) ?? ''
  }

  /** Updates memory immediately; the encrypted copy is persisted when the returned promise settles. */
  async setSecret(key: SecretKey, value: string): Promise<void> {
    if (value) {
      this.secrets.set(key, value)
      this.db.setSetting(`secret:${key}`, await this.codec.encrypt(value))
    } else {
      this.secrets.delete(key)
      this.db.deleteSetting(`secret:${key}`)
    }
  }

  hasSecret(key: SecretKey): boolean {
    return this.secrets.has(key)
  }
}
