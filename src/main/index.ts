import { locale, setLang, t } from '../shared/i18n'
import './desktop/env'
import { join } from 'node:path'
import { createIPCHandler } from 'electron-trpc/main'
import electronUpdater from 'electron-updater'
import { app, BrowserWindow, Menu, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, shell, Tray } from 'electron'
import { Db, type Job } from './desktop/db'
import { SettingsStore, type SecretCodec } from './desktop/settings'
import { Webviews } from './desktop/connectors/social'
import { RECIPES, SOURCES, type Source } from '../shared/recipes'
import { createLlm } from './agent/llm'
import { enableTracing, flushTraces } from './agent/trace'
import { runBench } from './agent/bench'
import { parseAllowedUsers, TelegramBot, type BotStatus } from './agent/channels/telegram-bot'
import { makeFetch } from './desktop/net'
import { validateImages } from './agent/agent_loop'
import { BrowserControl } from './agent/browser/control'
import { HIDDEN_ARG } from './desktop/autostart'
import { setAppMenu } from './desktop/menu'
import { Downloads } from './desktop/downloads'
import { AppLock } from './desktop/lock'
import { Scheduler } from './agent/cron/scheduler'
import { MemoryStore } from './agent/memory'
import { SkillLibrary } from './agent/skills'
import { Approvals } from './agent/permissions/approvals'
import { send } from './ipc/trpc'
import { createAgentRuntime } from './agent/runtime'
import { createRouter } from './ipc/router'
import trayIcon from '../../build/icon.png?asset'

const here = import.meta.dirname

// Keep the data folder of the "unify-inbox" builds so renaming to Ubox keeps services, chats and logins
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'unify-inbox'))

// A second launch only brings the running instance forward (see 'second-instance')
if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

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
let webviewsRef: Webviews | null = null
let tray: Tray | null = null
let quitting = false
let closeToTray = (): boolean => false

function createWindow(webviews: Webviews): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Ubox',
    autoHideMenuBar: true,
    show: !process.argv.includes(HIDDEN_ARG),
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true
    }
  })
  webviews.guard(w.webContents)
  w.on('close', (e) => {
    if (quitting || !closeToTray()) return
    e.preventDefault()
    w.hide()
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  // Links clicked inside the app open in the system browser
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void w.loadFile(join(here, '../renderer/index.html'))
  return w
}

function showWindow(): void {
  if (!win && webviewsRef) win = createWindow(webviewsRef)
  win?.show()
  win?.focus()
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(trayIcon).resize({ width: 22, height: 22 }))
  tray.setToolTip('Ubox')
  setTrayMenu()
  tray.on('click', showWindow)
}

/** Rebuilt when the language changes */
function setTrayMenu(): void {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('Mở Ubox'), click: showWindow },
      { type: 'separator' },
      { label: t('Thoát'), click: () => app.quit() }
    ])
  )
}

app.on('second-instance', showWindow)
app.on('before-quit', () => {
  quitting = true
})

/** Sets the app up once Electron is ready. */
async function start() {
  const tracing = enableTracing()
  if (tracing.length) console.log('[trace] on:', tracing.join(', '))
  const db = new Db(join(app.getPath('userData'), 'unify.db'))
  const settings = new SettingsStore(db, await makeCodec())
  setLang(settings.get().language)
  await settings.load()
  nativeTheme.themeSource = settings.get().theme
  // The Telegram bot channel; declared early because job reports reach it
  let telegramBot: TelegramBot | null = null
  let telegramStatus: BotStatus = { state: 'off' }
  const downloads = new Downloads(
    () => (settings.get().askDownloadPath ? null : settings.get().downloadDir || app.getPath('downloads')),
    (list) => send('downloads:changed', list)
  )
  const webviews = new Webviews(join(here, '../preload/webview-notify.cjs'), () => settings.get(), (item, service) =>
    downloads.track(item, service)
  )
  webviews.onCrash = (id, reason) => send('service:crashed', id, reason)
  webviews.onOpen = (id) => {
    showWindow()
    send('navigate', { view: `service:${id}` })
  }
  webviews.onAvatar = (id, avatarAuto) => {
    db.updateService(id, { options: { avatarAuto } })
    const svc = db.getService(id)
    if (svc) void webviews.configure(svc) // keeps the cached copy current, so the same picture is not stored twice
    send('services:changed')
  }
  seedServices(db)
  // Awaited so no page loads before its proxy is in place
  await Promise.all(db.listServices().map((svc) => webviews.configure(svc)))
  const browser = new BrowserControl(webviews, db, (id) => send('navigate', { view: `service:${id}` }))

  // The agent's lasting context (Hermes' MEMORY.md / USER.md and skills), plain files the user can read and edit
  const memory = new MemoryStore(join(app.getPath('userData'), 'memory'))
  const old = JSON.parse(db.getSetting('app') ?? '{}') as { userProfile?: string; interestProfile?: string }
  memory.seed('user', [old.userProfile ?? '', ...(old.interestProfile ?? '').split('\n').map((l) => l.replace(/^[-•*\s]+/, ''))])
  const skills = new SkillLibrary(join(app.getPath('userData'), 'skills'))

  // Every write on the user's accounts waits here for their answer; cron requests go out as notifications
  const approvals = new Approvals((added) => {
    send('approvals:changed')
    if (!added) return
    if (added.origin.telegram !== undefined) void telegramBot?.askApproval(added.origin.telegram, added).catch(() => {})
    if (added.origin.kind === 'cron' && Notification.isSupported()) {
      const n = new Notification({ title: `🔐 ${t('Cần duyệt')}: ${added.origin.label}`, body: `${added.request.label} · ${added.request.service}`, silent: settings.get().soundMuted })
      n.on('click', () => {
        showWindow()
        send('navigate', { view: 'assistant' })
      })
      n.show()
    }
  })

  const scheduler = new Scheduler({
    db,
    runAgent: (task, job) => runtime.runJob(task, job),
    notify: (job, text, isError) => {
      deliverReport(job, `${isError ? '⚠️' : '🤖'} ${job.name}`, text)
      const s = settings.get()
      if (!Notification.isSupported()) return
      const n = new Notification({ title: `${isError ? '⚠️' : '🤖'} ${job.name}`, body: text.slice(0, 240), silent: s.soundMuted })
      n.on('click', () => {
        showWindow()
        send('navigate', { view: 'automation', itemId: job.id })
      })
      n.show()
    },
    changed: () => send('jobs:changed')
  })
  const runtime = createAgentRuntime({ db, settings, webviews, browser, memory, skills, approvals, jobs: scheduler, llm: () => createLlm(settings), emit: send })

  /**
   * A job's report goes where the job says (Hermes' origin delivery). Telegram is used only while the bot runs;
   * otherwise, and for `chat`, it is posted into the job's conversation, so the user can ask about it right there.
   * Sent even when desktop notifications are muted: it is a place to read reports, not a popup.
   */
  const deliverReport = (job: Job, title: string, text: string): void => {
    if (job.deliver.channel === 'telegram' && telegramBot && telegramStatus.state === 'connected') {
      void telegramBot.notify(title, text).catch(() => {})
      return
    }
    let id = job.deliver.conversationId
    if (!id || !db.conversationExists(id)) {
      const name = `${t('Báo cáo')}: ${job.name}`.slice(0, 60)
      id = db.createConversation(name).id
      db.renameConversation(id, name, true) // a report conversation keeps its name
      const latest = db.getJob(job.id)
      if (latest) db.saveJob({ ...latest, deliver: { ...latest.deliver, conversationId: id } })
    }
    db.addChatMessage(id, 'assistant', `**${title}** · ${new Date().toLocaleString(locale())}\n\n${text}`)
    send('chat:updated', { conversationId: id })
  }

  const telegramChatKey = (chatId: number): string => `telegramBot:conversation:${chatId}`
  const startTelegramBot = (): void => {
    telegramBot?.stop()
    telegramBot = null
    const s = settings.get()
    const token = settings.getSecret('telegramBotToken')
    const allowed = parseAllowedUsers(s.telegramBotUsers)
    let self: TelegramBot | null = null
    const setStatus = (st: BotStatus): void => {
      if (self && telegramBot !== self) return // a bot replaced after a settings change keeps quiet
      // With nobody allowed the bot still runs, so /start can tell the owner their user id
      const warning = st.state === 'connected' && !allowed.size ? t('chưa có user ID được phép: nhắn /start cho bot để biết ID') : undefined
      telegramStatus = { ...telegramStatus, ...st, error: st.state === 'error' ? st.error : warning }
      send('telegramBot:status', telegramStatus)
    }
    if (!s.telegramBotEnabled || !token) return setStatus({ state: 'off', username: undefined })
    telegramBot = self = new TelegramBot({
      token,
      allowed,
      fetch: makeFetch(s.httpProxy),
      chat: async (conversationId, text, images, h) => {
        const r = await runtime.chat(conversationId, text, validateImages(images), h, 'telegram')
        send('chat:updated', { conversationId: r.conversationId })
        return r
      },
      decide: (approvalId, d) => approvals.decide(approvalId, d),
      conversationOf: (chatId) => {
        const id = db.getSetting(telegramChatKey(chatId))
        return id && db.conversationExists(id) ? id : null
      },
      bindConversation: (chatId, id) => db.setSetting(telegramChatKey(chatId), id ?? ''),
      onStatus: setStatus
    })
    void telegramBot.start()
  }
  startTelegramBot()

  const lock = new AppLock(db)
  const lockNow = (): void => {
    lock.lock()
    send('lock:changed', lock.locked)
  }
  setInterval(() => {
    const minutes = settings.get().lockIdleMinutes
    if (minutes > 0 && lock.enabled && !lock.locked && powerMonitor.getSystemIdleTime() >= minutes * 60) lockNow()
  }, 30_000)

  powerMonitor.on('resume', () => scheduler.tick())

  const appRouter = createRouter({
    db,
    settings,
    webviews,
    browser,
    scheduler,
    approvals,
    memory,
    skills,
    downloads,
    lock,
    window: () => win,
    telegramStatus: () => telegramStatus,
    startTelegramBot,
    runConversation: runtime.chat,
    releaseChatBrowser: runtime.releaseChat,
    guardFor: runtime.guard,
    lockNow,
    languageChanged: () => {
      setAppMenu((name) => send('command', name))
      setTrayMenu()
    }
  })
  // Only the app window's own page may call: service webviews, popups and hidden windows never reach the router
  createIPCHandler({ router: appRouter, preload: false, allow: (e) => Boolean(win) && e.senderFrame === win!.webContents.mainFrame })

  webviewsRef = webviews
  closeToTray = () => settings.get().closeToTray
  win = createWindow(webviews)
  createTray()
  setAppMenu((name) => send('command', name))
  scheduler.start()
  // Installers only: downloads a newer GitHub Release in the background, installs on quit, OS notification when ready
  if (app.isPackaged) electronUpdater.autoUpdater.checkForUpdatesAndNotify().catch((err) => console.error('[updater]', err))

  // Dev only: run the skill benchmark on the real webviews once they have mounted, then quit
  if (process.env.UBOX_BENCH)
    setTimeout(() => {
      void runBench(process.env.UBOX_BENCH!, runtime.context())
        .catch((err) => console.error('[bench]', err))
        .finally(() => flushTraces().finally(() => app.exit(0)))
    }, 10_000)

  app.on('before-quit', () => {
    telegramBot?.stop()
    void flushTraces()
  })
  app.on('will-quit', () => db.close())
}
void app.whenReady().then(start)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  showWindow()
})

const recipeName = (id: Source): string => RECIPES.find((r) => r.id === id)?.name ?? id

/**
 * First run after the multi-account change: turn the old fixed social list into services.
 * Their sessions move to new partitions, so the user logs in once more.
 */
function seedServices(db: Db): void {
  if (db.getSetting('servicesSeeded')) return
  const raw = JSON.parse(db.getSetting('app') ?? '{}') as { enabledSocial?: Source[] }
  for (const recipe of raw.enabledSocial ?? ['facebook', 'instagram', 'threads', 'linkedin'])
    if (SOURCES.includes(recipe)) db.addService({ recipe, name: recipeName(recipe) })
  db.setSetting('servicesSeeded', '1')
}
