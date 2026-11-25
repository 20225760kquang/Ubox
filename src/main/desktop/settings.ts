import type { Db } from './db'
import { PROVIDERS } from './recipes'

export interface AppSettings {
  /** Id from PROVIDERS in recipes.ts */
  /** Interface language; the app starts in English */
  language: 'en' | 'vi'
  llmProvider: string
  llmModel: string
  /** Reasoning effort for chat; empty = do not send the parameter (the provider's default) */
  llmEffort: '' | 'low' | 'medium' | 'high'
  /** HTTP(S) proxy for LLM calls; empty = use HTTPS_PROXY env, "direct" = none */
  httpProxy: string
  /** Chat with the agent from a Telegram bot (token in secrets) */
  telegramBotEnabled: boolean
  /** Telegram user ids allowed to use the bot, comma separated */
  telegramBotUsers: string
  /** What the user wants the assistant to know about them; written only by the user */
  userProfile: string
  /** Record what the user looks at (metadata only) and learn interests from it */
  learnFromActivity: boolean
  /** Learned from behaviour, applied automatically; the user can edit or clear it */
  interestProfile: string
  interestUpdatedAt: number
  /** Closing the window keeps the app running in the tray */
  /** Hibernate services unused for this long; 0 = never */
  hibernateMinutes: number
  /** Empty = the system Downloads folder */
  downloadDir: string
  /** Ask where to save each file instead of using downloadDir */
  askDownloadPath: boolean
  theme: 'system' | 'light' | 'dark'
  /** Lock after this much system idle time; 0 = never (needs a password) */
  lockIdleMinutes: number
  closeToTray: boolean
  /** App-wide mute, on top of each service's own Sound switch */
  soundMuted: boolean
  autoStart: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  llmProvider: 'together',
  llmModel: process.env.TOGETHER_DEFAULT_MODEL || PROVIDERS.find((p) => p.id === 'together')!.defaultModel,
  llmEffort: '',
  httpProxy: '',
  telegramBotEnabled: false,
  telegramBotUsers: '',
  userProfile: '',
  learnFromActivity: true,
  interestProfile: '',
  interestUpdatedAt: 0,
  hibernateMinutes: 0,
  downloadDir: '',
  askDownloadPath: false,
  theme: 'system',
  lockIdleMinutes: 0,
  closeToTray: true,
  soundMuted: false,
  autoStart: false
}

/** One LLM key per provider, so switching provider never sends a key to the wrong service. */
export type SecretKey = `llmApiKey:${string}` | 'telegramBotToken'
const SECRET_KEYS: SecretKey[] = [...PROVIDERS.map((p) => `llmApiKey:${p.id}` as const), 'telegramBotToken']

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
    // The Telegram account login (MTProto) was removed on 2026-11-19; its session would still open the account
    for (const old of ['secret:telegramApiHash', 'secret:telegramSession']) this.db.deleteSetting(old)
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

  /** Saved key, else `<PROVIDER>_API_KEY` from the environment (.env in development). */
  llmKey(providerId: string): string {
    return this.getSecret(`llmApiKey:${providerId}`) || process.env[`${providerId.toUpperCase()}_API_KEY`] || ''
  }
}
