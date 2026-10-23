import { describe, expect, it } from 'vitest'
import { Db } from '../src/main/db'
import { DEFAULT_SETTINGS, SettingsStore, type SecretCodec } from '../src/main/settings'

const codec: SecretCodec = {
  encrypt: async (p) => 'x' + [...p].reverse().join(''),
  decrypt: async (s) => [...s.slice(1)].reverse().join('')
}

describe('SettingsStore', () => {
  it('merges defaults with saved values', () => {
    const s = new SettingsStore(new Db(':memory:'), codec)
    expect(s.get()).toEqual(DEFAULT_SETTINGS)
    expect(s.update({ llmModel: 'glm-5' }).llmModel).toBe('glm-5')
    expect(s.get().reminderMinutes).toBe(DEFAULT_SETTINGS.reminderMinutes)
  })

  it('stores secrets encrypted and reloads them', async () => {
    const db = new Db(':memory:')
    const a = new SettingsStore(db, codec)
    await a.setSecret('llmApiKey', 'sk-123')
    expect(db.getSetting('secret:llmApiKey')).toBe('x321-ks')

    const b = new SettingsStore(db, codec)
    expect(b.hasSecret('llmApiKey')).toBe(false)
    await b.load()
    expect(b.getSecret('llmApiKey')).toBe('sk-123')

    await b.setSecret('llmApiKey', '')
    expect(b.hasSecret('llmApiKey')).toBe(false)
    expect(db.getSetting('secret:llmApiKey')).toBeUndefined()
  })
})
