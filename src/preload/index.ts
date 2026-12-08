import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Source } from '../main/desktop/connectors/types'
import type { ChatMessage, Conversation, GuardEvent, Job, JobRun, UsageRow, UsageTotal } from '../main/desktop/db'
import type { SystemSample } from '../main/desktop/system-stats'

type UsageSummary = { total: UsageTotal; byModel: (UsageTotal & { provider: string; model: string })[] }
import type { JobInput } from '../main/agent/cron/scheduler'
import type { CronTemplate } from '../main/agent/cron/templates'
import type { AppSettings } from '../main/desktop/settings'
import type { AgentStep } from '../main/agent/core/agent_loop'
import type { CustomApp, Service, ServicePatch, Workspace } from '../main/desktop/recipes'
import type { Download } from '../main/desktop/downloads'
import type { BotStatus } from '../main/agent/channels/telegram-bot'
import type { Decision, PendingApproval } from '../main/agent/permissions/approvals'

type Unsubscribe = () => void

function on<A extends unknown[]>(channel: string, cb: (...args: A) => void): Unsubscribe {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args)

const api = {
  settings: {
    get: () =>
      invoke<{ settings: AppSettings; secrets: { llmApiKeys: Record<string, boolean>; telegramBotToken: boolean } }>(
        'settings:get'
      ),
    update: (patch: Partial<AppSettings>, secrets?: { llmApiKey?: string; telegramBotToken?: string }) =>
      invoke<AppSettings>('settings:update', patch, secrets),
    onChanged: (cb: (s: AppSettings) => void) => on('settings:changed', cb)
  },
  telegramBot: {
    status: () => invoke<BotStatus>('telegramBot:status'),
    onStatus: (cb: (s: BotStatus) => void) => on('telegramBot:status', cb)
  },
  ai: {
    models: (providerId: string, baseUrl?: string) => invoke<string[]>('ai:models', providerId, baseUrl),
  },
  chat: {
    list: (limit?: number) => invoke<Conversation[]>('chat:list', limit),
    rename: (id: string, title: string) => invoke<void>('chat:rename', id, title),
    get: (id: string) => invoke<ChatMessage[]>('chat:get', id),
    remove: (id: string) => invoke<void>('chat:delete', id),
    send: (conversationId: string | null, text: string, images: string[] = []) =>
      invoke<{ conversationId: string; reply: string }>('chat:send', conversationId, text, images),
    stop: () => invoke<void>('chat:stop'),
    onStep: (cb: (step: AgentStep) => void) => on('agent:step', cb),
    onDelta: (cb: (d: { text: string; fresh: boolean }) => void) => on('chat:delta', cb),
    onStarted: (cb: (d: { conversationId: string; channel?: string }) => void) => on('chat:started', cb),
    /** A turn finished outside this window (the Telegram bot) */
    onUpdated: (cb: (d: { conversationId: string }) => void) => on('chat:updated', cb),
    onTitled: (cb: (d: { conversationId: string; title: string }) => void) => on('chat:titled', cb)
  },
  services: {
    list: () => invoke<Service[]>('services:list'),
    add: (recipe: Source, name: string, workspaceId?: string | null, url?: string, icon?: string) =>
      invoke<Service>('services:add', recipe, name, workspaceId, url, icon),
    update: (id: string, patch: ServicePatch) =>
      invoke<void>('services:update', id, patch),
    remove: (id: string) => invoke<void>('services:remove', id),
    reorder: (ids: string[]) => invoke<void>('services:reorder', ids),
    onCrashed: (cb: (id: string, reason: string) => void) => on('service:crashed', cb),
    /** Changed by the app itself, e.g. an account picture read from the page */
    onChanged: (cb: () => void) => on('services:changed', cb)
  },
  customApps: {
    list: () => invoke<CustomApp[]>('customApps:list'),
    add: (name: string, url: string, icon: string) => invoke<CustomApp>('customApps:add', name, url, icon),
    remove: (id: string) => invoke<void>('customApps:remove', id)
  },
  workspaces: {
    list: () => invoke<Workspace[]>('workspaces:list'),
    add: (name: string) => invoke<Workspace>('workspaces:add', name),
    rename: (id: string, name: string) => invoke<void>('workspaces:rename', id, name),
    setIcon: (id: string, icon: string) => invoke<void>('workspaces:setIcon', id, icon),
    remove: (id: string) => invoke<void>('workspaces:remove', id)
  },
  dashboard: {
    system: () => invoke<SystemSample>('dashboard:system'),
    cron: () => invoke<(Job & { running: boolean; runCount: number; firstRunAt: number | null; accounts: string[] })[]>('dashboard:cron'),
    usage: () =>
      invoke<{
        provider: string
        today: UsageSummary
        week: UsageSummary
        month: UsageSummary
        recent: UsageRow[]
      }>('dashboard:usage'),
    searchReports: (q: string) => invoke<{ kind: 'report' | 'chat'; title: string; text: string; ts: number }[]>('dashboard:searchReports', q),
    guard: () => invoke<GuardEvent[]>('dashboard:guard')
  },
  approvals: {
    list: () => invoke<PendingApproval[]>('approvals:list'),
    decide: (id: string, d: Decision) => invoke<boolean>('approvals:decide', id, d),
    onChanged: (cb: () => void) => on('approvals:changed', cb)
  },
  memory: {
    get: () =>
      invoke<{
        memory: string
        user: string
        limits: { memory: number; user: number }
        last: { at: number; summary: string } | null
        skills: { name: string; recipe: string; description: string; origin: 'bundled' | 'user' }[]
      }>('memory:get'),
    set: (target: 'memory' | 'user', text: string) => invoke<void>('memory:set', target, text),
    onChanged: (cb: () => void) => on('memory:changed', cb)
  },
  cronTemplates: {
    list: () => invoke<CronTemplate[]>('cronTemplates:list'),
    save: (t: Partial<CronTemplate>) => invoke<CronTemplate>('cronTemplates:save', t),
    remove: (id: string) => invoke<void>('cronTemplates:remove', id)
  },
  jobs: {
    list: () => invoke<{ jobs: (Job & { running: boolean })[]; lastTickAt: number }>('jobs:list'),
    runs: (id: string) => invoke<JobRun[]>('jobs:runs', id),
    create: (input: JobInput) => invoke<Job>('jobs:create', input),
    update: (id: string, patch: Partial<JobInput>) => invoke<Job>('jobs:update', id, patch),
    remove: (id: string) => invoke<void>('jobs:remove', id),
    run: (id: string) => invoke<void>('jobs:run', id),
    onChanged: (cb: () => void) => on('jobs:changed', cb)
  },
  downloads: {
    show: (id: string) => invoke<void>('downloads:show', id),
    open: (id: string) => invoke<void>('downloads:open', id),
    chooseDir: () => invoke<string | null>('downloads:chooseDir'),
    onChanged: (cb: (list: Download[]) => void) => on('downloads:changed', cb)
  },
  lock: {
    status: () => invoke<{ enabled: boolean; locked: boolean }>('lock:status'),
    now: () => invoke<void>('lock:now'),
    set: (next: string, current: string) => invoke<string | null>('lock:set', next, current),
    recover: (code: string, next: string) => invoke<string | null>('lock:recover', code, next),
    unlock: (password: string) => invoke<boolean>('lock:unlock', password),
    onChanged: (cb: (locked: boolean) => void) => on('lock:changed', cb)
  },
  onCommand: (cb: (name: string) => void) => on('command', cb),
  onNavigate: (cb: (target: { view: string; itemId?: string }) => void) => on('navigate', cb)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
