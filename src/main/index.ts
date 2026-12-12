import { locale, setLang, t } from './desktop/i18n'
import './desktop/env'
import { join } from 'node:path'
import { z } from 'zod'
import { createIPCHandler } from 'electron-trpc/main'
import electronUpdater from 'electron-updater'
import { app, BrowserWindow, dialog, Menu, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, shell, Tray } from 'electron'
import { Db, type Delivery, type Job } from './desktop/db'
import { SettingsStore, type AppSettings, type SecretCodec } from './desktop/settings'
import { Webviews } from './desktop/connectors/social'
import { SOURCES, type Source } from './desktop/connectors/types'
import { checkOptions, isHttpsUrl, PROVIDERS, RECIPES, type ServicePatch } from './desktop/recipes'
import { createLlm, fetchModels, listModels, normalizeBaseUrl } from './agent/core/llm'
import { costOf, Prices } from './agent/core/pricing'
import { sample as systemSample } from './desktop/system-stats'
import type { RunStats } from './agent/core/agent_loop'
import type { GuardEvent, UsageRow } from './desktop/db'
import { checkRequest, type Verdict } from './agent/permissions/guardrail'
import { enableTracing, flushTraces } from './agent/core/trace'
import { runBench } from './agent/eval/bench'
import { generateTitle } from './agent/core/build_session_title'
import { parseAllowedUsers, TelegramBot, type BotStatus } from './agent/channels/telegram-bot'
import { makeFetch } from './desktop/net'
import { blockedReply, chat, validateImages, runAssistant, type AgentStep } from './agent/core/agent_loop'
import { BrowserControl } from './agent/browser/control'
import { HIDDEN_ARG, setAutoStart } from './desktop/autostart'
import { setAppMenu } from './desktop/menu'
import { Downloads } from './desktop/downloads'
import { AppLock } from './desktop/lock'
import { accountsUsed, Scheduler, type JobInput } from './agent/cron/scheduler'
import { BUILTIN_TEMPLATES, checkTemplate, type CronTemplate } from './agent/cron/templates'
import { parseSchedule } from './agent/cron/schedule'
import { MemoryStore, MEMORY_LIMITS, type MemoryTarget } from './agent/memory/store'
import { SkillLibrary } from './agent/skills'
import { Learning, REVIEW_MAX_TURNS } from './agent/learning/review'
import { cronPrompt } from './agent/instructions/build'
import { CRON_RUN_TOOLS, REVIEW_TOOLS } from './agent/tools'
import { Approvals, type Decision } from './agent/permissions/approvals'
import type { WriteRequest } from './agent/permissions/classify'
import { pausableDeadline } from './agent/cron/deadline'
import { events, procedure, router, send } from './ipc/trpc'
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

/** Sets the app up once Electron is ready; returns the IPC router so its type can be shared with the renderer. */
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
  const agentCtx = () => ({ db, browser, llm: createLlm(settings), memory, skills })

  // Every write on the user's accounts waits here for their answer; cron requests go out as notifications
  const CRON_APPROVAL_MS = Number(process.env.UBOX_APPROVAL_TTL_MS) || 30 * 60_000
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

  // What each agent run or title request cost, for the Dashboard; prices come from the provider's catalogue
  const prices = new Prices((providerId) => fetchModels(settings, providerId))
  const recordUsage = async (
    kind: UsageRow['kind'],
    ref: string | null,
    label: string,
    t: Pick<RunStats, 'inputTokens' | 'cachedTokens' | 'outputTokens' | 'ms'> & Partial<Pick<RunStats, 'requests' | 'toolCalls'>>,
    status: UsageRow['status'] = 'ok'
  ): Promise<void> => {
    const { llmProvider: provider, llmModel: model } = settings.get()
    // A self-hosted endpoint costs nothing per token: no cost, even if it lists prices
    const price = PROVIDERS.find((p) => p.id === provider)?.custom ? null : await prices.of(provider, model).catch(() => null)
    db.addUsage({
      ts: Date.now(),
      kind,
      ref,
      label,
      provider,
      model,
      requests: t.requests ?? 1,
      inputTokens: t.inputTokens,
      cachedTokens: t.cachedTokens,
      outputTokens: t.outputTokens,
      toolCalls: t.toolCalls ?? 0,
      ms: t.ms,
      status,
      costUsd: price ? costOf(price, t) : null
    })
  }

  /** The misuse policy check for one origin: its cost goes to the Dashboard, and so does each blocked request. */
  const guardFor =
    (origin: GuardEvent['origin'], ref: string | null, label: string) =>
    async (request: string, context = ''): Promise<Verdict> => {
      const verdict = await checkRequest(createLlm(settings), request, context, (u) => void recordUsage('guard', origin === 'chat' || origin === 'telegram' ? ref : null, label, u))
      if (verdict.block) db.addGuardEvent({ ts: Date.now(), origin, ref, label, request, reason: verdict.reason })
      return verdict
    }

  const scheduler = new Scheduler({
    db,
    // Each run drives its own hidden windows, so a job never takes over the user's screen
    runAgent: async (task, job) => {
      const hidden = new BrowserControl(webviews, db, null)
      // Waiting for the user's approval does not use up the job's working time
      const deadline = pausableDeadline(20 * 60_000)
      const approve = async (req: WriteRequest): Promise<Decision> => {
        deadline.pause()
        try {
          const origin = { kind: 'cron' as const, id: job.id, label: job.name, ...(job.deliver.channel === 'telegram' && { telegram: null }) }
          return await approvals.request(req, origin, CRON_APPROVAL_MS)
        } finally {
          deadline.resume()
        }
      }
      const steps: AgentStep[] = []
      let partial = false
      let stats: RunStats | undefined
      let status: UsageRow['status'] = 'error'
      try {
        const reply = await runAssistant([{ role: 'user', content: task }], { ...agentCtx(), browser: hidden }, {
          extraInstructions: cronPrompt(),
          trace: { workflow: 'Ubox cron', sessionId: `cron-${job.id}`, tags: ['cron'], metadata: { job: job.name } },
          tools: CRON_RUN_TOOLS,
          signal: deadline.signal,
          guard: guardFor('cron', job.id, job.name),
          approve,
          onStep: (s) => steps.push(s),
          onUsage: (s) => {
            stats = s
            partial = s.limited
          }
        })
        status = partial ? 'partial' : 'ok'
        return { reply, partial, steps }
      } finally {
        deadline.clear()
        hidden.dispose()
        if (stats) void recordUsage('cron', job.id, job.name, stats, status)
      }
    },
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

  const learning = new Learning({
    db,
    run: (history, signal, conversationId) =>
      runAssistant(history, agentCtx(), {
        tools: REVIEW_TOOLS,
        maxTurns: REVIEW_MAX_TURNS,
        signal,
        trace: { workflow: 'Ubox review', sessionId: conversationId, tags: ['review'] },
        onUsage: (s) => void recordUsage('review', conversationId, '', s, signal.aborted ? 'stopped' : 'ok')
      }),
    onDone: (conversationId, summary) => {
      db.setSetting('learning:last', JSON.stringify({ at: Date.now(), conversationId, summary }))
      send('memory:changed')
    },
    every: Number(process.env.UBOX_REVIEW_EVERY) || undefined
  })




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

  /**
   * Hidden windows of one app conversation. They outlive the turn by CHAT_BROWSER_IDLE_MS, so a follow-up such as
   * "now send it" finds the page as the last turn left it; then they close.
   */
  const CHAT_BROWSER_IDLE_MS = 15 * 60_000
  const chatBrowsers = new Map<string, { browser: BrowserControl; timer?: NodeJS.Timeout }>()
  const holdChatBrowser = (conversationId: string): BrowserControl => {
    let e = chatBrowsers.get(conversationId)
    if (!e) chatBrowsers.set(conversationId, (e = { browser: new BrowserControl(webviews, db, null, true) }))
    clearTimeout(e.timer)
    return e.browser
  }
  const releaseChatBrowser = (conversationId: string, after = CHAT_BROWSER_IDLE_MS): void => {
    const e = chatBrowsers.get(conversationId)
    if (!e) return
    clearTimeout(e.timer)
    e.timer = setTimeout(() => {
      e.browser.dispose()
      chatBrowsers.delete(conversationId)
    }, after)
  }

  /** One chat turn, from the app or the Telegram bot: a new conversation is named in parallel with the answer. */
  const runConversation = async (
    conversationId: string | null,
    text: string,
    pictures: string[],
    h: { signal: AbortSignal; onStep: (s: AgentStep) => void; onText: (t: string, fresh: boolean) => void; telegramChatId?: number },
    channel?: string
  ): Promise<{ conversationId: string; reply: string }> => {
    const ctx = { ...agentCtx(), jobs: scheduler }
    let id = conversationId
    if (!id) {
      // Created up front with a temporary title, so a generated one can replace it while the answer streams
      const conversationId = db.createConversation(text.replace(/\s+/g, ' ').trim().slice(0, 60) || t('Ảnh'), channel).id
      id = conversationId
      send('chat:started', { conversationId, channel })
      void generateTitle(ctx.llm, ctx.llm.model, text, pictures.length, (u) => void recordUsage('title', conversationId, '', u)).then((title) => {
        if (title && db.renameConversation(conversationId, title, false)) send('chat:titled', { conversationId, title })
      })
    }
    // Jobs made in this chat report back here: to the bot for Telegram, into this conversation in the app
    const origin: Delivery = channel === 'telegram' ? { channel: 'telegram', conversationId: null } : { channel: 'chat', conversationId: id }
    learning.beforeTurn(id)
    const conv = id
    const label = db.listConversations().find((c) => c.id === conv)?.title ?? ''
    // Asked in the app, and in the Telegram chat when the turn came from the bot; Stop denies what is still waiting
    const approve = (req: WriteRequest): Promise<Decision> =>
      approvals.request(req, { kind: 'chat', id: conv, label, ...(h.telegramChatId !== undefined && { telegram: h.telegramChatId }) })
    h.signal.addEventListener('abort', () => approvals.cancel(conv), { once: true })
    // App chats work in hidden windows, so the user keeps their view; the Telegram bot still drives the visible webview
    const hidden = channel === 'telegram' ? undefined : holdChatBrowser(conv)
    let stats: RunStats | undefined
    let status: UsageRow['status'] = 'error'
    try {
      const turn = await chat(
        id,
        text,
        { ...ctx, origin, ...(hidden && { browser: hidden }) },
        { ...h, approve, guard: guardFor(channel === 'telegram' ? 'telegram' : 'chat', conv, label), effort: settings.get().llmEffort || undefined, onUsage: (s) => (stats = s) },
        pictures
      )
      status = stats?.limited ? 'partial' : 'ok'
      learning.afterTurn(turn.conversationId)
      return turn
    } catch (err) {
      if (h.signal.aborted) status = 'stopped'
      throw err
    } finally {
      if (hidden) releaseChatBrowser(conv)
      if (stats) void recordUsage('chat', conv, label, stats, status)
    }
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
        const r = await runConversation(conversationId, text, validateImages(images), h, 'telegram')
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

  const jobView = (j: ReturnType<typeof db.listJobs>[number]): typeof j & { running: boolean } => ({
    ...j,
    running: scheduler.isRunning(j.id)
  })
  const userTemplates = (): CronTemplate[] => JSON.parse(db.getSetting('cron:templates') ?? '[]') as CronTemplate[]
  // A job's task is checked when it is written in the form; jobs the agent makes come from a chat turn already checked
  const guardJob = async (name: unknown, prompt: unknown, ref: string | null): Promise<void> => {
    if (typeof prompt !== 'string' || !prompt.trim()) return
    const v = await guardFor('cron-form', ref, String(name ?? ''))(prompt)
    if (v.block) throw new Error(blockedReply(v.reason))
  }
  powerMonitor.on('resume', () => scheduler.tick())

  const isTarget = (x: unknown): x is MemoryTarget => x === 'memory' || x === 'user'

  const id = z.string()
  /** An object whose fields the handler checks itself, as before */
  const fields = <T>() => z.custom<T>((v) => typeof v === 'object' && v !== null && !Array.isArray(v), { message: t('Dữ liệu không hợp lệ') })

  const appRouter = router({
    events,
    settings: router({
      get: procedure.query(() => ({
        settings: settings.get(),
        secrets: {
          llmApiKeys: Object.fromEntries(PROVIDERS.map((p) => [p.id, Boolean(settings.llmKey(p.id))])),
          telegramBotToken: settings.hasSecret('telegramBotToken')
        }
      })),
      update: procedure
        .input(z.object({ patch: fields<Partial<AppSettings>>(), secrets: z.object({ llmApiKey: z.string().optional(), telegramBotToken: z.string().optional() }).optional() }))
        .mutation(async ({ input: { patch, secrets = {} } }) => {
          if (patch.telegramBotUsers !== undefined && String(patch.telegramBotUsers).length > 200) throw new Error(t('Danh sách user ID quá dài'))
          if (secrets.telegramBotToken && !/^\d{5,15}:[\w-]{30,}$/.test(secrets.telegramBotToken.trim()))
            throw new Error(t('Bot token không đúng dạng 123456789:ABC… (lấy từ @BotFather)'))
          if (patch.llmBaseUrl !== undefined && patch.llmBaseUrl.trim()) {
            const url = normalizeBaseUrl(String(patch.llmBaseUrl))
            if (!url) throw new Error(t('Base URL cần dạng http(s)://máy:cổng/v1'))
            patch = { ...patch, llmBaseUrl: url }
          }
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
        })
    }),
    telegramBot: router({ status: procedure.query(() => telegramStatus) }),
    ai: router({
      models: procedure
        .input(z.object({ providerId: z.string(), baseUrl: z.string().optional() }))
        .query(({ input }) => listModels(settings, input.providerId, input.baseUrl))
    }),
    chat: router({
      list: procedure.input(z.number().int().positive().optional()).query(({ input }) => db.listConversations(input)),
      rename: procedure.input(z.object({ id, title: z.string() })).mutation(({ input }) => {
        const name = input.title.replace(/\s+/g, ' ').trim()
        if (!name || name.length > 100) throw new Error(t('Tên cuộc trò chuyện cần 1–100 ký tự'))
        db.renameConversation(input.id, name, true)
      }),
      get: procedure.input(id).query(({ input }) => db.getChat(input)),
      remove: procedure.input(id).mutation(({ input }) => {
        releaseChatBrowser(input, 0)
        db.deleteConversation(input)
      }),
      send: procedure
        .input(z.object({ conversationId: z.string().nullable(), text: z.string(), images: z.unknown().optional() }))
        .mutation(async ({ input }) => {
          const pictures = validateImages(input.images)
          if (!input.text.trim() && !pictures.length) throw new Error(t('Tin nhắn trống'))
          running = new AbortController()
          browser.touched = false
          try {
            return await runConversation(input.conversationId || null, input.text, pictures, {
              signal: running.signal,
              onStep: (step) => send('agent:step', step),
              onText: (text, fresh) => send('chat:delta', { text, fresh })
            })
          } finally {
            running = null
            // The agent switched to a service to work in it; bring the user back to read the answer
            if (browser.touched) send('navigate', { view: 'assistant' })
          }
        }),
      stop: procedure.mutation(() => running?.abort())
    }),
    services: router({
      list: procedure.query(() => db.listServices()),
      add: procedure
        .input(z.object({ recipe: z.string(), name: z.string(), workspaceId: z.string().nullish(), url: z.string().optional(), icon: z.string().optional() }))
        .mutation(async ({ input: { name, workspaceId, url, icon, ...rest } }) => {
          const recipe = rest.recipe as Source
          if (!SOURCES.includes(recipe)) throw new Error(t('Nền tảng không hợp lệ'))
          if (recipe === 'custom' && !isHttpsUrl(String(url))) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
          if (icon) checkOptions({ icon })
          let svc = db.addService({
            recipe,
            name: name.trim() || (recipe === 'custom' ? new URL(String(url)).hostname : recipeName(recipe)),
            workspaceId: workspaceId ?? null,
            url: recipe === 'custom' ? String(url) : null
          })
          if (icon) {
            db.updateService(svc.id, { options: { icon } })
            svc = db.getService(svc.id)!
          }
          await webviews.configure(svc)
          return svc
        }),
      update: procedure.input(z.object({ id, patch: fields<ServicePatch>() })).mutation(async ({ input: { id, patch } }) => {
        if (patch.url && !isHttpsUrl(patch.url)) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
        if ('url' in patch && !patch.url && db.getService(id)?.recipe === 'custom') throw new Error(t('Web app tuỳ chỉnh phải có URL'))
        if (patch.options) checkOptions(patch.options)
        db.updateService(id, patch)
        const svc = db.getService(id)
        if (svc) await webviews.configure(svc)
      }),
      remove: procedure.input(id).mutation(async ({ input }) => {
        db.removeService(input)
        await webviews.remove(input)
      }),
      reorder: procedure.input(z.array(z.string())).mutation(({ input }) => db.reorderServices(input))
    }),
    customApps: router({
      list: procedure.query(() => db.listCustomApps()),
      add: procedure.input(z.object({ name: z.string(), url: z.string(), icon: z.string() })).mutation(({ input }) => {
        const n = input.name.replace(/\s+/g, ' ').trim()
        if (!n || n.length > 40) throw new Error(t('Tên cần 1–40 ký tự'))
        if (!isHttpsUrl(input.url)) throw new Error(t('URL phải là địa chỉ https:// hợp lệ'))
        if (input.icon) checkOptions({ icon: input.icon })
        return db.addCustomApp({ name: n, url: input.url, icon: input.icon })
      }),
      remove: procedure.input(id).mutation(({ input }) => db.removeCustomApp(input))
    }),
    workspaces: router({
      list: procedure.query(() => db.listWorkspaces()),
      add: procedure.input(z.string()).mutation(({ input }) => db.addWorkspace(input.trim() || 'Workspace')),
      rename: procedure.input(z.object({ id, name: z.string() })).mutation(({ input }) => db.renameWorkspace(input.id, input.name)),
      setIcon: procedure.input(z.object({ id, icon: z.string() })).mutation(({ input }) => {
        checkOptions({ icon: input.icon })
        db.setWorkspaceIcon(input.id, input.icon)
      }),
      remove: procedure.input(id).mutation(({ input }) => db.removeWorkspace(input))
    }),
    // Dashboard: resources, cron jobs, LLM usage and agent sessions
    dashboard: router({
      system: procedure.query(() => systemSample()),
      cron: procedure.query(() => {
        const totals = db.jobTotals()
        const services = db.listServices()
        return db.listJobs().map((j) => ({
          ...j,
          running: scheduler.isRunning(j.id),
          runCount: totals.get(j.id)?.runCount ?? 0,
          firstRunAt: totals.get(j.id)?.firstRunAt ?? null,
          accounts: accountsUsed(db.listJobRuns(j.id, 50), services)
        }))
      }),
      usage: procedure.query(() => {
        const now = new Date()
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
        // Rows keep the label they had when recorded; show the current conversation title or job name instead
        const titles = new Map<string, string>([...db.listConversations().map((c) => [c.id, c.title] as const), ...db.listJobs().map((j) => [j.id, j.name] as const)])
        return {
          provider: settings.get().llmProvider,
          today: db.usageSince(today),
          week: db.usageSince(Date.now() - 7 * 86_400_000),
          month: db.usageSince(Date.now() - 30 * 86_400_000),
          recent: db.recentUsage(50).map((r) => ({ ...r, label: (r.ref && titles.get(r.ref)) || r.label }))
        }
      }),
      searchReports: procedure.input(z.string()).query(({ input }) => db.searchMemory(input.slice(0, 200), 20).filter((h) => h.kind === 'report')),
      guard: procedure.query(() => db.recentGuardEvents(50))
    }),
    approvals: router({
      list: procedure.query(() => approvals.list()),
      decide: procedure
        .input(z.object({ id, decision: z.object({ allow: z.boolean(), session: z.boolean().optional(), note: z.string().optional() }) }))
        .mutation(({ input: { id, decision: d } }) => approvals.decide(id, { allow: d.allow, session: d.session === true, note: d.note }))
    }),
    // Memory page: the two memory files, editable by the user, and what the last background review saved
    memory: router({
      get: procedure.query(() => ({
        memory: memory.text('memory'),
        user: memory.text('user'),
        limits: MEMORY_LIMITS,
        last: JSON.parse(db.getSetting('learning:last') ?? 'null') as { at: number; summary: string } | null,
        skills: skills.list().map((s) => ({ name: s.name, recipe: s.recipe, description: s.description, origin: s.origin }))
      })),
      set: procedure.input(z.object({ target: z.string(), text: z.string() })).mutation(({ input }) => {
        if (!isTarget(input.target)) throw new Error(t('Kho bộ nhớ không hợp lệ'))
        memory.setText(input.target, input.text)
      })
    }),
    // Cron templates: the built-in ones, then the user's own (kept in settings)
    cronTemplates: router({
      list: procedure.query(() => [...BUILTIN_TEMPLATES, ...userTemplates()]),
      save: procedure.input(fields<Partial<CronTemplate>>()).mutation(({ input }) => {
        const tpl = checkTemplate({ ...input })
        parseSchedule(tpl.schedule) // throws a readable message for a schedule the scheduler would refuse
        const list = [...userTemplates(), tpl].slice(-50)
        db.setSetting('cron:templates', JSON.stringify(list))
        return tpl
      }),
      remove: procedure.input(id).mutation(({ input }) => db.setSetting('cron:templates', JSON.stringify(userTemplates().filter((x) => x.id !== input))))
    }),
    jobs: router({
      list: procedure.query(() => ({ jobs: db.listJobs().map(jobView), lastTickAt: scheduler.lastTickAt })),
      runs: procedure.input(id).query(({ input }) => db.listJobRuns(input, 20)),
      create: procedure.input(fields<JobInput>()).mutation(async ({ input }) => {
        await guardJob(input.name, input.prompt, null)
        return jobView(scheduler.create(input))
      }),
      update: procedure.input(z.object({ id, patch: fields<Partial<JobInput>>() })).mutation(async ({ input: { id, patch } }) => {
        await guardJob(patch.name ?? db.getJob(id)?.name, patch.prompt, id)
        return jobView(scheduler.update(id, patch))
      }),
      remove: procedure.input(id).mutation(({ input }) => {
        approvals.cancel(input)
        scheduler.remove(input)
      }),
      run: procedure.input(id).mutation(({ input }) => void scheduler.runNow(input))
    }),
    // Only files this app downloaded: the renderer names a download, never a path
    downloads: router({
      show: procedure.input(id).mutation(({ input }) => {
        const d = downloads.find(input)
        if (d?.savePath) shell.showItemInFolder(d.savePath)
      }),
      open: procedure.input(id).mutation(async ({ input }) => {
        const d = downloads.find(input)
        if (d?.state !== 'completed' || !d.savePath) return
        const err = await shell.openPath(d.savePath)
        if (err) throw new Error(err)
      }),
      chooseDir: procedure.mutation(async () => {
        const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
        return r.canceled ? null : (r.filePaths[0] ?? null)
      })
    }),
    lock: router({
      status: procedure.query(() => ({ enabled: lock.enabled, locked: lock.locked })),
      now: procedure.mutation(lockNow),
      set: procedure.input(z.object({ next: z.string(), current: z.string() })).mutation(({ input }) => lock.setPassword(input.next, input.current)),
      unlock: procedure.input(z.string()).mutation(async ({ input }) => {
        const ok = lock.unlock(input)
        if (!ok) await new Promise((r) => setTimeout(r, 500)) // slows guessing at the keyboard
        return ok
      }),
      recover: procedure.input(z.object({ code: z.string(), next: z.string() })).mutation(async ({ input }) => {
        const newCode = lock.recover(input.code, input.next)
        if (!newCode) await new Promise((r) => setTimeout(r, 500))
        return newCode
      })
    })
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
      void runBench(process.env.UBOX_BENCH!, { ...agentCtx() })
        .catch((err) => console.error('[bench]', err))
        .finally(() => flushTraces().finally(() => app.exit(0)))
    }, 10_000)

  app.on('before-quit', () => {
    telegramBot?.stop()
    void flushTraces()
  })
  app.on('will-quit', () => db.close())
  return appRouter
}
void app.whenReady().then(start)

export type AppRouter = Awaited<ReturnType<typeof start>>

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
