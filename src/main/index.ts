import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron'
import { Db, type ListFilter } from './db'
import { SettingsStore, type AppSettings, type SecretCodec } from './settings'
import { Registry } from './connectors/registry'
import { TelegramConnector } from './connectors/telegram'
import { SocialConnector, SOCIAL_SERVICES, partitionFor } from './connectors/social'
import type { Source } from './connectors/types'
import { createLlm } from './ai/client'
import { classifyPending } from './ai/classify'
import { draftReply } from './ai/draft'
import { runAssistant, type ChatTurn } from './ai/assistant'
import { PendingStore } from './ai/pending'
import { startReminders } from './reminders'

const here = import.meta.dirname

/**
 * OS keyring when available (Keychain/DPAPI/libsecret); otherwise base64 so the app still runs.
 * Must be created after `app` is ready, since Linux only detects the keyring then.
 */
async function makeCodec(): Promise<SecretCodec> {
  const plain = (p: string): string => Buffer.from(p).toString('base64')
  const unplain = (s: string): string => Buffer.from(s, 'base64').toString()
  const available = await safeStorage.isAsyncEncryptionAvailable()
  if (!available) console.warn('safeStorage: no OS keyring, secrets are stored unencrypted')
  return {
    encrypt: async (p) => (available ? 'enc:' + (await safeStorage.encryptStringAsync(p)).toString('base64') : plain(p)),
    decrypt: async (s) =>
      s.startsWith('enc:') ? (await safeStorage.decryptStringAsync(Buffer.from(s.slice(4), 'base64'))).result : unplain(s)
  }
}

let win: BrowserWindow | null = null
const send = (channel: string, ...args: unknown[]): void => win?.webContents.send(channel, ...args)

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Unify Inbox',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true
    }
  })
  SocialConnector.guardWebviews(w.webContents)
  // Links clicked inside the app open in the system browser
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void w.loadFile(join(here, '../renderer/index.html'))
  return w
}

app.whenReady().then(async () => {
  const db = new Db(join(app.getPath('userData'), 'unify.db'))
  const settings = new SettingsStore(db, await makeCodec())
  await settings.load()
  const registry = new Registry(db)
  const pending = new PendingStore()
  const telegram = new TelegramConnector(registry, settings)
  registry.register(telegram)
  SocialConnector.setup(registry, join(here, '../preload/webview-notify.cjs'))

  // Classification runs a few seconds after new items arrive, one batch at a time
  let classifyTimer: NodeJS.Timeout | undefined
  let classifying = false
  const classifySoon = (delay = 5000): void => {
    clearTimeout(classifyTimer)
    classifyTimer = setTimeout(async () => {
      if (classifying) return classifySoon()
      classifying = true
      try {
        const llm = createLlm(settings)
        for (let i = 0; i < 5 && (await classifyPending(db, llm)) > 0; i++) send('items:updated')
      } catch (err) {
        send('ai:error', err instanceof Error ? err.message : String(err))
      } finally {
        classifying = false
      }
    }, delay)
  }

  registry.on('items', (items) => {
    send('items:new', items)
    if (items.some((it) => !it.fromMe)) classifySoon()
  })
  registry.on('status', (source, status) => send('connector:status', source, status))
  pending.on('changed', (list) => send('actions:changed', list))

  ipcMain.handle('items:list', (_e, f: ListFilter) => db.listItems(f))
  ipcMain.handle('items:search', (_e, q: string) => db.search(String(q)))
  ipcMain.handle('items:thread', (_e, source: Source, threadId: string) => db.getThread(source, threadId, 50))
  ipcMain.handle('items:markRead', (_e, ids: string[]) => db.markRead(ids))
  ipcMain.handle('items:markThreadRead', (_e, source: Source, threadId: string) => db.markThreadRead(source, threadId))
  ipcMain.handle('items:counts', () => db.unreadCounts())

  ipcMain.handle('settings:get', () => ({
    settings: settings.get(),
    secrets: { llmApiKey: settings.hasSecret('llmApiKey'), telegramApiHash: settings.hasSecret('telegramApiHash') }
  }))
  ipcMain.handle(
    'settings:update',
    async (_e, patch: Partial<AppSettings>, secrets: { llmApiKey?: string; telegramApiHash?: string } = {}) => {
      if (secrets.llmApiKey !== undefined) await settings.setSecret('llmApiKey', secrets.llmApiKey)
      if (secrets.telegramApiHash !== undefined) await settings.setSecret('telegramApiHash', secrets.telegramApiHash)
      return settings.update(patch)
    }
  )

  ipcMain.handle('connectors:status', () => registry.statuses())
  ipcMain.handle('telegram:login', (_e, phone: string) => telegram.login(String(phone)))
  ipcMain.handle('telegram:code', (_e, code: string) => telegram.submitCode(String(code)))
  ipcMain.handle('telegram:password', (_e, pw: string) => telegram.submitPassword(String(pw)))
  ipcMain.handle('telegram:logout', () => telegram.logout())

  ipcMain.handle('ai:draft', (_e, itemId: string, instruction?: string) => draftReply(db, createLlm(settings), itemId, instruction))
  ipcMain.handle('ai:chat', (_e, history: ChatTurn[]) =>
    runAssistant(history, { db, registry, pending, llm: createLlm(settings) })
  )
  ipcMain.handle('ai:classifyNow', () => classifySoon(0))

  // Writes: only ever triggered by an explicit click in the UI
  ipcMain.handle('actions:list', () => pending.list())
  ipcMain.handle('actions:reject', (_e, id: string) => void pending.take(id))
  ipcMain.handle('actions:approve', async (_e, id: string) => {
    const a = pending.take(id)
    if (!a) throw new Error('Yêu cầu không còn tồn tại')
    await registry.send(a.source, a.threadId, a.text)
    db.markThreadRead(a.source, a.threadId)
  })
  ipcMain.handle('send:direct', async (_e, source: Source, threadId: string, text: string) => {
    await registry.send(source, threadId, String(text))
    db.markThreadRead(source, threadId)
  })

  ipcMain.handle('social:services', () => {
    const enabled = new Set(settings.get().enabledSocial)
    return SOCIAL_SERVICES.filter((s) => enabled.has(s.source)).map((s) => ({ ...s, partition: partitionFor(s.source) }))
  })

  win = createWindow()
  void telegram.start()
  classifySoon(3000)
  startReminders(db, settings, (item) => {
    win?.show()
    win?.focus()
    send('navigate', { view: 'inbox', itemId: item.id })
  })

  app.on('before-quit', () => {
    void registry.stopAll()
  })
  app.on('will-quit', () => db.close())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (!BrowserWindow.getAllWindows().length) win = createWindow()
})
