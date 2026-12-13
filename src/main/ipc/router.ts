import { z } from 'zod'
import { dialog, shell, type BrowserWindow } from 'electron'
import { setLang, t } from '../../shared/i18n'
import { checkOptions, isHttpsUrl, RECIPES, SOURCES, type ServicePatch, type Source } from '../../shared/recipes'
import { PROVIDERS } from '../../shared/providers'
import { BUILTIN_TEMPLATES, checkTemplate, type CronTemplate } from '../../shared/cron-templates'
import type { Db, GuardEvent } from '../desktop/db'
import type { AppSettings, SettingsStore } from '../desktop/settings'
import type { Webviews } from '../desktop/connectors/social'
import type { Downloads } from '../desktop/downloads'
import { setAutoStart } from '../desktop/autostart'
import { sample as systemSample } from '../desktop/system-stats'
import { listModels, normalizeBaseUrl } from '../agent/llm'
import { blockedReply, validateImages, type AgentStep } from '../agent/agent_loop'
import type { BrowserControl } from '../agent/browser/control'
import type { BotStatus } from '../agent/channels/telegram-bot'
import { accountsUsed, servicesUsed, type JobInput, type Scheduler } from '../agent/cron/scheduler'
import { parseSchedule } from '../agent/cron/schedule'
import { MEMORY_LIMITS, type MemoryStore, type MemoryTarget } from '../agent/memory'
import type { Approvals } from '../agent/permissions/approvals'
import type { Verdict } from '../agent/permissions/guardrail'
import { events, procedure, router, send } from './trpc'

/** What the IPC router needs from the running app; main/index.ts builds these once at startup. */
export interface RouterDeps {
  db: Db
  settings: SettingsStore
  webviews: Webviews
  /** The visible-webview browser of app chats; `touched` tells whether the agent switched service */
  browser: BrowserControl
  scheduler: Scheduler
  approvals: Approvals
  memory: MemoryStore
  downloads: Downloads
  window: () => BrowserWindow | null
  telegramStatus: () => BotStatus
  startTelegramBot: () => void
  runConversation: (
    conversationId: string | null,
    text: string,
    pictures: string[],
    h: { signal: AbortSignal; onStep: (s: AgentStep) => void; onText: (t: string, fresh: boolean) => void }
  ) => Promise<{ conversationId: string; reply: string }>
  releaseChatBrowser: (conversationId: string, after?: number) => void
  /** The agent edits one memory file on the user's request (Memory page) */
  changeMemory: (target: MemoryTarget, request: string) => Promise<string>
  guardFor: (origin: GuardEvent['origin'], ref: string | null, label: string) => (request: string, context?: string) => Promise<Verdict>
  /** Menus are built from translated labels, so they are rebuilt when the language changes */
  languageChanged: () => void
}

/** The app window's whole IPC surface. Handlers validate their input; the renderer only sees the type. */
export function createRouter(deps: RouterDeps) {
  const { db, settings, webviews, browser, scheduler, approvals, memory, downloads, window, telegramStatus } = deps
  const { startTelegramBot, runConversation, releaseChatBrowser, guardFor, languageChanged, changeMemory } = deps
  // One agent run at a time; the chat UI disables sending while busy
  let running: AbortController | null = null

  /** Services a job works on, so its row shows their logos: from its runs, else named in its name or task (never run yet) */
  const jobServices = (j: ReturnType<typeof db.listJobs>[number], services = db.listServices()): string[] => {
    const used = servicesUsed(db.listJobRuns(j.id, 20), services)
    if (used.length) return used.map((s) => s.id)
    const text = `${j.name} ${j.prompt ?? ''}`.toLowerCase()
    const named = services.find((s) => text.includes(s.name.toLowerCase())) ?? RECIPES.map((r) => services.find((s) => s.recipe === r.id && text.includes(r.name.toLowerCase()))).find(Boolean)
    return named ? [named.id] : []
  }
  const jobView = (j: ReturnType<typeof db.listJobs>[number], services?: ReturnType<typeof db.listServices>): typeof j & { running: boolean; services: string[] } => ({
    ...j,
    running: scheduler.isRunning(j.id),
    services: jobServices(j, services)
  })
  const userTemplates = (): CronTemplate[] => JSON.parse(db.getSetting('cron:templates') ?? '[]') as CronTemplate[]
  // A job's task is checked when it is written in the form; jobs the agent makes come from a chat turn already checked
  const guardJob = async (name: unknown, prompt: unknown, ref: string | null): Promise<void> => {
    if (typeof prompt !== 'string' || !prompt.trim()) return
    const v = await guardFor('cron-form', ref, String(name ?? ''))(prompt)
    if (v.block) throw new Error(blockedReply(v.reason))
  }
  const isTarget = (x: unknown): x is MemoryTarget => x === 'memory' || x === 'user'

  const id = z.string()
  /** An object whose fields the handler checks itself, as before */
  const fields = <T>() => z.custom<T>((v) => typeof v === 'object' && v !== null && !Array.isArray(v), { message: t('Dữ liệu không hợp lệ') })

  return router({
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
          await Promise.all(db.listServices().map((svc) => webviews.configure(svc)))
          // The key belongs to the provider being saved alongside it
          if (secrets.llmApiKey !== undefined) await settings.setSecret(`llmApiKey:${next.llmProvider}`, secrets.llmApiKey)
          if (secrets.telegramBotToken !== undefined) await settings.setSecret('telegramBotToken', secrets.telegramBotToken.trim())
          // A running gateway picks up a new token or user list; a stopped one stays stopped until the user connects it
          if (next.telegramBotEnabled && (secrets.telegramBotToken !== undefined || ['telegramBotUsers', 'httpProxy'].some((k) => k in patch))) startTelegramBot()
          if (patch.language !== undefined) {
            setLang(next.language)
            languageChanged()
          }
          send('settings:changed', next)
          return next
        })
    }),
    // The Telegram gateway runs only when the user connects it; the choice is kept, so it comes back after a restart
    telegramBot: router({
      status: procedure.query(() => telegramStatus()),
      start: procedure.mutation(() => {
        if (!settings.getSecret('telegramBotToken')) throw new Error(t('Chưa có bot token: nhập và lưu token trước.'))
        settings.update({ telegramBotEnabled: true })
        startTelegramBot()
      }),
      stop: procedure.mutation(() => {
        settings.update({ telegramBotEnabled: false })
        startTelegramBot() // with the gateway off this stops the bot and reports "off"
      })
    }),
    ai: router({
      models: procedure
        .input(z.object({ providerId: z.string(), baseUrl: z.string().optional() }))
        .query(({ input }) => listModels(settings, input.providerId, input.baseUrl))
    }),
    chat: router({
      list: procedure.input(z.number().int().positive().optional()).query(({ input }) => db.listConversations(input)),
      // Each cron job's own conversation, where all its reports land
      cron: procedure.query(() => db.listConversations(100, true)),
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
          days: db.usageByDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime()),
          recent: db.recentUsage(50).map((r) => ({ ...r, label: (r.ref && titles.get(r.ref)) || r.label }))
        }
      }),
      searchReports: procedure.input(z.string()).query(({ input }) => db.searchMemory(input.slice(0, 200), 20).filter((h) => h.kind === 'report'))
    }),
    approvals: router({
      list: procedure.query(() => approvals.list()),
      decide: procedure
        .input(z.object({ id, decision: z.object({ allow: z.boolean(), session: z.boolean().optional(), note: z.string().optional() }) }))
        .mutation(({ input: { id, decision: d } }) => approvals.decide(id, { allow: d.allow, session: d.session === true, note: d.note }))
    }),
    // Memory page: the entries of the two memory files, when each changed, and how full it is
    memory: router({
      get: procedure.query(() => ({
        user: { entries: memory.entries('user'), size: memory.text('user').length, updatedAt: memory.updatedAt('user') },
        memory: { entries: memory.entries('memory'), size: memory.text('memory').length, updatedAt: memory.updatedAt('memory') },
        limits: MEMORY_LIMITS
      })),
      remove: procedure.input(z.object({ target: z.string(), entry: z.string() })).mutation(({ input }) => {
        if (!isTarget(input.target)) throw new Error(t('Kho bộ nhớ không hợp lệ'))
        memory.removeEntry(input.target, input.entry)
      }),
      change: procedure.input(z.object({ target: z.string(), request: z.string().min(1).max(1000) })).mutation(({ input }) => {
        if (!isTarget(input.target)) throw new Error(t('Kho bộ nhớ không hợp lệ'))
        return changeMemory(input.target, input.request)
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
      list: procedure.query(() => {
        const services = db.listServices()
        return { jobs: db.listJobs().map((j) => jobView(j, services)), lastTickAt: scheduler.lastTickAt }
      }),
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
        const r = await dialog.showOpenDialog(window()!, { properties: ['openDirectory', 'createDirectory'] })
        return r.canceled ? null : (r.filePaths[0] ?? null)
      })
    })
  })
}

export type AppRouter = ReturnType<typeof createRouter>

const recipeName = (id: Source): string => RECIPES.find((r) => r.id === id)?.name ?? id
