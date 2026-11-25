import { locale, setLang, t } from './desktop/i18n'
import './desktop/env'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, shell, Tray } from 'electron'
import { Db, type Delivery, type Job } from './desktop/db'
import { SettingsStore, type AppSettings, type SecretCodec } from './desktop/settings'
import { Webviews } from './desktop/connectors/social'
import { SOURCES, type Source } from './desktop/connectors/types'
import { checkOptions, isHttpsUrl, PROVIDERS, RECIPES, type ServicePatch } from './desktop/recipes'
import { createLlm, listModels } from './agent/core/llm'
import { enableTracing, flushTraces } from './agent/core/trace'
import { runBench } from './agent/eval/bench'
import { generateTitle } from './agent/core/title'
import { parseAllowedUsers, TelegramBot, type BotStatus } from './agent/channels/telegram-bot'
import { makeFetch } from './desktop/net'
import { chat, validateImages, runAssistant, type AgentStep } from './agent/core/runner'
import { BrowserControl } from './agent/browser/control'
import { HIDDEN_ARG, setAutoStart } from './desktop/autostart'
import { setAppMenu } from './desktop/menu'
import { Downloads } from './desktop/downloads'
import { AppLock } from './desktop/lock'
import { backgroundInstructions, BACKGROUND_TOOLS, Scheduler, type JobInput } from './agent/cron/scheduler'
import { readPage, readPost } from './agent/reader'
import { MAX_PROFILE_CHARS } from './agent/filter'
import { buildInterestsPrompt, cleanActivityUrl, INTERESTS_SYSTEM, parseInterests } from './agent/interests'
import { MAX_INTEREST_CHARS } from './desktop/recipes'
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
const send = (channel: string, ...args: unknown[]): void => win?.webContents.send(channel, ...args)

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

app.whenReady().then(async () => {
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

  // What the user wrote about themselves plus what Ubox learned from their behaviour
  const profileText = (): string => {
    const s = settings.get()
    return [s.userProfile, s.interestProfile && `Sở thích học từ thói quen dùng app (tự động, chỉ để tham khảo):\n${s.interestProfile}`]
      .filter(Boolean)
      .join('\n\n')
  }

  const scheduler = new Scheduler({
    db,
    runAgent: (prompt) =>
      runAssistant([{ role: 'user', content: prompt }], { db, browser, llm: createLlm(settings) }, {
        instructions: backgroundInstructions(),
        trace: { workflow: 'Ubox background', tags: ['background'] },
        tools: BACKGROUND_TOOLS,
        profile: profileText(),
        signal: AbortSignal.timeout(5 * 60_000)
      }),
    summarize: async (system, userText) => {
      const llm = createLlm(settings)
      const res = await llm.client.chat.completions.create({
        model: llm.model,
        temperature: 0, // the same posts and feedback should give the same answer
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userText }
        ]
      })
      return res.choices[0]?.message?.content ?? ''
    },
    read: (serviceId, url) => readPage(webviews, serviceId, url),
    readPost: (serviceId, url) => readPost(webviews, serviceId, url),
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
    changed: () => send('jobs:changed'),
    profile: profileText
  })


  ipcMain.handle('settings:get', () => ({
    settings: settings.get(),
    secrets: {
      llmApiKeys: Object.fromEntries(PROVIDERS.map((p) => [p.id, Boolean(settings.llmKey(p.id))])),
      telegramBotToken: settings.hasSecret('telegramBotToken')
    }
  }))
  ipcMain.handle(
    'settings:update',
    async (_e, patch: Partial<AppSettings>, secrets: { llmApiKey?: string; telegramBotToken?: string } = {}) => {
      if (patch.telegramBotUsers !== undefined && String(patch.telegramBotUsers).length > 200) throw new Error(t('Danh sách user ID quá dài'))
      if (secrets.telegramBotToken && !/^\d{5,15}:[\w-]{30,}$/.test(secrets.telegramBotToken.trim()))
        throw new Error(t('Bot token không đúng dạng 123456789:ABC… (lấy từ @BotFather)'))
      if (patch.userProfile !== undefined && String(patch.userProfile).length > MAX_PROFILE_CHARS)
        throw new Error(t('Hồ sơ tối đa {n} ký tự', { n: MAX_PROFILE_CHARS }))
      if (patch.interestProfile !== undefined && String(patch.interestProfile).length > MAX_INTEREST_CHARS)
        throw new Error(t('Sở thích tối đa {n} ký tự', { n: MAX_INTEREST_CHARS }))
      const next = settings.update(patch)
      if (patch.autoStart !== undefined) setAutoStart(next.autoStart)
      nativeTheme.themeSource = next.theme
      await Promise.all(db.listServices().map((svc) => webviews.configure(svc)))
      // The key belongs to the provider being saved alongside it
      if (secrets.llmApiKey !== undefined) await settings.setSecret(`llmApiKey:${next.llmProvider}`, secrets.llmApiKey)
      if (secrets.telegramBotToken !== undefined) await settings.setSecret('telegramBotToken', secrets.telegramBotToken.trim())
      if (secrets.telegramBotToken !== undefined || ['telegramBotEnabled', 'telegramBotUsers', 'httpProxy'].some((k) => k in patch)) startTelegramBot()
      if (patch.language !== undefined) {
        setLang(next.language)
        setAppMenu((name) => send('command', name))
        setTrayMenu()
      }
      send('settings:changed', next)
      return next
    }
  )

  ipcMain.handle('ai:models', (_e, providerId: string) => listModels(settings, String(providerId)))

  ipcMain.handle('chat:list', (_e, limit?: number) => db.listConversations(limit === undefined ? undefined : Number(limit)))
  ipcMain.handle('chat:rename', (_e, id: string, title: string) => {
    const name = String(title).replace(/\s+/g, ' ').trim()
    if (!name || name.length > 100) throw new Error(t('Tên cuộc trò chuyện cần 1–100 ký tự'))
    db.renameConversation(String(id), name, true)
  })
  ipcMain.handle('chat:get', (_e, id: string) => db.getChat(String(id)))
  ipcMain.handle('chat:delete', (_e, id: string) => db.deleteConversation(String(id)))
  // One agent run at a time; the chat UI disables sending while busy
  let running: AbortController | null = null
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

  /** One chat turn, from the app or the Telegram bot: a new conversation is named in parallel with the answer. */
  const runConversation = (
    conversationId: string | null,
    text: string,
    pictures: string[],
    h: { signal: AbortSignal; onStep: (s: AgentStep) => void; onText: (t: string, fresh: boolean) => void },
    channel?: string
  ): Promise<{ conversationId: string; reply: string }> => {
    const ctx = { db, browser, llm: createLlm(settings), jobs: scheduler }
    let id = conversationId
    if (!id) {
      // Created up front with a temporary title, so a generated one can replace it while the answer streams
      const conversationId = db.createConversation(text.replace(/\s+/g, ' ').trim().slice(0, 60) || t('Ảnh'), channel).id
      id = conversationId
      send('chat:started', { conversationId, channel })
      void generateTitle(ctx.llm, ctx.llm.model, text, pictures.length).then((title) => {
        if (title && db.renameConversation(conversationId, title, false)) send('chat:titled', { conversationId, title })
      })
    }
    // Jobs made in this chat report back here: to the bot for Telegram, into this conversation in the app
    const origin: Delivery = channel === 'telegram' ? { channel: 'telegram', conversationId: null } : { channel: 'chat', conversationId: id }
    return chat(id, text, { ...ctx, origin }, { ...h, profile: profileText(), effort: settings.get().llmEffort || undefined }, pictures)
  }

  ipcMain.handle('chat:send', async (_e, conversationId: string | null, text: string, images?: unknown) => {
    const pictures = validateImages(images)
    if (!String(text).trim() && !pictures.length) throw new Error(t('Tin nhắn trống'))
    running = new AbortController()
    browser.touched = false
    try {
      return await runConversation(conversationId ? String(conversationId) : null, String(text), pictures, {
        signal: running.signal,
        onStep: (step) => send('agent:step', step),
        onText: (text, fresh) => send('chat:delta', { text, fresh })
      })
    } finally {
      running = null
      // The agent switched to a service to work in it; bring the user back to read the answer
      if (browser.touched) send('navigate', { view: 'assistant' })
    }
  })
  ipcMain.handle('chat:stop', () => running?.abort())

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
        const r = await runConversation(conversationId, text, validateImages(images), h, 'telegram')
        send('chat:updated', { conversationId: r.conversationId })
        return r
      },
      conversationOf: (chatId) => {
        const id = db.getSetting(telegramChatKey(chatId))
        return id && db.conversationExists(id) ? id : null
      },
      bindConversation: (chatId, id) => db.setSetting(telegramChatKey(chatId), id ?? ''),
      onStatus: setStatus
    })
    void telegramBot.start()
  }
  ipcMain.handle('telegramBot:status', () => telegramStatus)
  startTelegramBot()


  ipcMain.handle('services:list', () => db.listServices())
  ipcMain.handle('services:add', async (_e, recipe: Source, name: string, workspaceId?: string | null, url?: string, icon?: string) => {
    if (!SOURCES.includes(recipe)) throw new Error(t('Nền tảng không hợp lệ'))
    if (recipe === 'custom' && !isHttpsUrl(String(url))) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
    if (icon) checkOptions({ icon: String(icon) })
    let svc = db.addService({
      recipe,
      name: String(name).trim() || (recipe === 'custom' ? new URL(String(url)).hostname : recipeName(recipe)),
      workspaceId: workspaceId ?? null,
      url: recipe === 'custom' ? String(url) : null
    })
    if (icon) {
      db.updateService(svc.id, { options: { icon: String(icon) } })
      svc = db.getService(svc.id)!
    }
    await webviews.configure(svc)
    return svc
  })
  ipcMain.handle('customApps:list', () => db.listCustomApps())
  ipcMain.handle('customApps:add', (_e, name: string, url: string, icon: string) => {
    const n = String(name).replace(/\s+/g, ' ').trim()
    if (!n || n.length > 40) throw new Error(t('Tên cần 1–40 ký tự'))
    if (!isHttpsUrl(String(url))) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
    if (icon) checkOptions({ icon: String(icon) })
    return db.addCustomApp({ name: n, url: String(url), icon: icon ? String(icon) : '' })
  })
  ipcMain.handle('customApps:remove', (_e, id: string) => db.removeCustomApp(String(id)))
  ipcMain.handle(
    'services:update',
    async (_e, id: string, patch: ServicePatch) => {
      if (patch.url && !isHttpsUrl(patch.url)) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
      if ('url' in patch && !patch.url && db.getService(String(id))?.recipe === 'custom') throw new Error(t('Web app tuỳ chỉnh phải có URL'))
      if (patch.options) checkOptions(patch.options)
      db.updateService(String(id), patch)
      const svc = db.getService(String(id))
      if (svc) await webviews.configure(svc)
    }
  )
  ipcMain.handle('services:remove', async (_e, id: string) => {
    db.removeService(String(id))
    await webviews.remove(String(id))
  })
  ipcMain.handle('services:reorder', (_e, ids: string[]) => db.reorderServices(ids.map(String)))

  // Only files this app downloaded: the renderer names a download, never a path
  ipcMain.handle('downloads:show', (_e, id: string) => {
    const d = downloads.find(String(id))
    if (d?.savePath) shell.showItemInFolder(d.savePath)
  })
  ipcMain.handle('downloads:open', async (_e, id: string) => {
    const d = downloads.find(String(id))
    if (d?.state !== 'completed' || !d.savePath) return
    const err = await shell.openPath(d.savePath)
    if (err) throw new Error(err)
  })
  ipcMain.handle('downloads:chooseDir', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })

  const lock = new AppLock(db)
  const lockNow = (): void => {
    lock.lock()
    send('lock:changed', lock.locked)
  }
  ipcMain.handle('lock:status', () => ({ enabled: lock.enabled, locked: lock.locked }))
  ipcMain.handle('lock:now', lockNow)
  ipcMain.handle('lock:set', (_e, next: string, current: string) => lock.setPassword(String(next), String(current)))
  ipcMain.handle('lock:unlock', async (_e, password: string) => {
    const ok = lock.unlock(String(password))
    if (!ok) await new Promise((r) => setTimeout(r, 500)) // slows guessing at the keyboard
    return ok
  })
  ipcMain.handle('lock:recover', async (_e, code: string, next: string) => {
    const newCode = lock.recover(String(code), String(next))
    if (!newCode) await new Promise((r) => setTimeout(r, 500))
    return newCode
  })
  setInterval(() => {
    const minutes = settings.get().lockIdleMinutes
    if (minutes > 0 && lock.enabled && !lock.locked && powerMonitor.getSystemIdleTime() >= minutes * 60) lockNow()
  }, 30_000)

  const jobView = (j: ReturnType<typeof db.listJobs>[number]): typeof j & { running: boolean; feedbackPending: number } => ({
    ...j,
    running: scheduler.isRunning(j.id),
    feedbackPending: scheduler.pendingFeedbackCount(j.id)
  })
  ipcMain.handle('jobs:list', () => ({ jobs: db.listJobs().map(jobView), lastTickAt: scheduler.lastTickAt }))
  ipcMain.handle('jobs:runs', (_e, id: string) => db.listJobRuns(String(id), 20))
  ipcMain.handle('jobs:create', (_e, input: JobInput) => jobView(scheduler.create(input)))
  ipcMain.handle('jobs:update', (_e, id: string, patch: Partial<JobInput>) => jobView(scheduler.update(String(id), patch)))
  ipcMain.handle('jobs:remove', (_e, id: string) => scheduler.remove(String(id)))
  ipcMain.handle('jobs:run', (_e, id: string) => void scheduler.runNow(String(id)))
  ipcMain.handle('jobs:feedback', (_e, runId: number, verdict: 1 | -1 | null, note: string) =>
    scheduler.feedback(Number(runId), verdict === 1 || verdict === -1 ? verdict : null, String(note ?? ''))
  )
  ipcMain.handle('jobs:review', (_e, id: string) => scheduler.review(String(id)))
  ipcMain.handle('jobs:decide', (_e, id: string, approve: boolean) => jobView(scheduler.decideProposal(String(id), approve === true)))
  powerMonitor.on('resume', () => scheduler.tick())

  // Behaviour learning: metadata of what the user looks at, turned into an interest profile every few hours
  ipcMain.handle('activity:log', (e, entry: { serviceId: string; url: string; title: string; dwellMs: number }) => {
    if (e.sender !== win?.webContents || !settings.get().learnFromActivity) return
    const svc = db.getService(String(entry?.serviceId))
    const url = cleanActivityUrl(String(entry?.url ?? ''))
    if (!svc || !url) return
    const dwellMs = Math.min(Math.max(0, Number(entry.dwellMs) || 0), 6 * 3_600_000)
    db.logActivity({ ts: Date.now(), kind: 'visit', serviceId: svc.id, source: svc.recipe, url, title: String(entry.title ?? '').slice(0, 200), dwellMs })
  })
  const learnInterests = async (): Promise<string> => {
    const since = Date.now() - 14 * 86_400_000
    const summary = db.activitySummary(since)
    if (!summary.pages.length) throw new Error(t('Chưa có dữ liệu thói quen để học'))
    const llm = createLlm(settings)
    const res = await llm.client.chat.completions.create({
      model: llm.model,
      temperature: 0,
      messages: [
        { role: 'system', content: INTERESTS_SYSTEM },
        { role: 'user', content: buildInterestsPrompt(summary, settings.get().interestProfile) }
      ]
    })
    const interestProfile = parseInterests(res.choices[0]?.message?.content ?? '')
    settings.update({ interestProfile, interestUpdatedAt: Date.now() })
    return interestProfile
  }
  ipcMain.handle('activity:learn', () => learnInterests())
  ipcMain.handle('activity:clear', () => {
    db.clearActivity()
    settings.update({ interestProfile: '', interestUpdatedAt: 0 })
  })
  ipcMain.handle('activity:stats', () => ({
    count: db.activityCount(Date.now() - 30 * 86_400_000),
    suggestions: db.frequentPages(Date.now() - 14 * 86_400_000).map((p) => ({ ...p, service: db.getService(p.serviceId)?.name ?? '' }))
  }))
  // Hourly check; relearns at most every 6 hours and only after enough new activity
  setInterval(() => {
    const s = settings.get()
    if (s.learnFromActivity && Date.now() - s.interestUpdatedAt > 6 * 3_600_000 && db.activityCount(s.interestUpdatedAt) >= 20)
      void learnInterests().catch((err) => console.warn('interest learning failed:', err instanceof Error ? err.message : err))
  }, 3_600_000)

  ipcMain.handle('workspaces:list', () => db.listWorkspaces())
  ipcMain.handle('workspaces:add', (_e, name: string) => db.addWorkspace(String(name).trim() || 'Workspace'))
  ipcMain.handle('workspaces:rename', (_e, id: string, name: string) => db.renameWorkspace(String(id), String(name)))
  ipcMain.handle('workspaces:remove', (_e, id: string) => db.removeWorkspace(String(id)))

  webviewsRef = webviews
  closeToTray = () => settings.get().closeToTray
  win = createWindow(webviews)
  createTray()
  setAppMenu((name) => send('command', name))
  scheduler.start()

  // Dev only: run the skill benchmark on the real webviews once they have mounted, then quit
  if (process.env.UBOX_BENCH)
    setTimeout(() => {
      void runBench(process.env.UBOX_BENCH!, { db, browser, llm: createLlm(settings) })
        .catch((err) => console.error('[bench]', err))
        .finally(() => flushTraces().finally(() => app.exit(0)))
    }, 10_000)

  app.on('before-quit', () => {
    telegramBot?.stop()
    void flushTraces()
  })
  app.on('will-quit', () => db.close())
})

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
