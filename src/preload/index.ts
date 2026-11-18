import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Item, Source, ConnectorStatus } from '../main/connectors/types'
import type { ChatMessage, Conversation, Job, JobRun, ListFilter } from '../main/db'
import type { JobInput } from '../main/agent/scheduler'
import type { AppSettings } from '../main/settings'
import type { PendingAction } from '../main/ai/pending'
import type { AgentStep } from '../main/ai/assistant'
import type { Service, ServicePatch, Workspace } from '../main/recipes'
import type { Download } from '../main/downloads'
import type { BotStatus } from '../main/channels/telegram-bot'

type Unsubscribe = () => void

function on<A extends unknown[]>(channel: string, cb: (...args: A) => void): Unsubscribe {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args)

const api = {
  items: {
    list: (f: ListFilter) => invoke<Item[]>('items:list', f),
    search: (q: string) => invoke<Item[]>('items:search', q),
    thread: (source: Source, threadId: string) => invoke<Item[]>('items:thread', source, threadId),
    markRead: (ids: string[]) => invoke<void>('items:markRead', ids),
    markThreadRead: (source: Source, threadId: string) => invoke<void>('items:markThreadRead', source, threadId),
    counts: () => invoke<Record<string, number>>('items:counts'),
    onNew: (cb: (items: Item[]) => void) => on('items:new', cb),
    onUpdated: (cb: () => void) => on('items:updated', cb)
  },
  settings: {
    get: () =>
      invoke<{ settings: AppSettings; secrets: { llmApiKeys: Record<string, boolean>; telegramApiHash: boolean; telegramBotToken: boolean } }>(
        'settings:get'
      ),
    update: (patch: Partial<AppSettings>, secrets?: { llmApiKey?: string; telegramApiHash?: string; telegramBotToken?: string }) =>
      invoke<AppSettings>('settings:update', patch, secrets),
    onChanged: (cb: (s: AppSettings) => void) => on('settings:changed', cb)
  },
  connectors: {
    status: () => invoke<Partial<Record<Source, ConnectorStatus>>>('connectors:status'),
    onStatus: (cb: (source: Source, status: ConnectorStatus) => void) => on('connector:status', cb)
  },
  telegram: {
    login: (phone: string) => invoke<void>('telegram:login', phone),
    submitCode: (code: string) => invoke<void>('telegram:code', code),
    submitPassword: (pw: string) => invoke<void>('telegram:password', pw),
    logout: () => invoke<void>('telegram:logout')
  },
  telegramBot: {
    status: () => invoke<BotStatus>('telegramBot:status'),
    onStatus: (cb: (s: BotStatus) => void) => on('telegramBot:status', cb)
  },
  ai: {
    draft: (itemId: string, instruction?: string) => invoke<string>('ai:draft', itemId, instruction),
    models: (providerId: string) => invoke<string[]>('ai:models', providerId),
    classifyNow: () => invoke<void>('ai:classifyNow'),
    onError: (cb: (message: string) => void) => on('ai:error', cb)
  },
  actions: {
    list: () => invoke<PendingAction[]>('actions:list'),
    approve: (id: string) => invoke<void>('actions:approve', id),
    reject: (id: string) => invoke<void>('actions:reject', id),
    onChanged: (cb: (list: PendingAction[]) => void) => on('actions:changed', cb)
  },
  sendDirect: (source: Source, threadId: string, text: string) => invoke<void>('send:direct', source, threadId, text),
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
    add: (recipe: Source, name: string, workspaceId?: string | null, url?: string) =>
      invoke<Service>('services:add', recipe, name, workspaceId, url),
    update: (id: string, patch: ServicePatch) =>
      invoke<void>('services:update', id, patch),
    remove: (id: string) => invoke<void>('services:remove', id),
    reorder: (ids: string[]) => invoke<void>('services:reorder', ids),
    onCrashed: (cb: (id: string, reason: string) => void) => on('service:crashed', cb)
  },
  workspaces: {
    list: () => invoke<Workspace[]>('workspaces:list'),
    add: (name: string) => invoke<Workspace>('workspaces:add', name),
    rename: (id: string, name: string) => invoke<void>('workspaces:rename', id, name),
    remove: (id: string) => invoke<void>('workspaces:remove', id)
  },
  activity: {
    log: (entry: { serviceId: string; url: string; title: string; dwellMs: number }) => invoke<void>('activity:log', entry),
    learn: () => invoke<string>('activity:learn'),
    clear: () => invoke<void>('activity:clear'),
    stats: () =>
      invoke<{ count: number; suggestions: { serviceId: string; service: string; url: string; title: string; days: number; visits: number }[] }>(
        'activity:stats'
      )
  },
  jobs: {
    list: () => invoke<{ jobs: (Job & { running: boolean; feedbackPending: number })[]; lastTickAt: number }>('jobs:list'),
    runs: (id: string) => invoke<JobRun[]>('jobs:runs', id),
    create: (input: JobInput) => invoke<Job>('jobs:create', input),
    update: (id: string, patch: Partial<JobInput>) => invoke<Job>('jobs:update', id, patch),
    remove: (id: string) => invoke<void>('jobs:remove', id),
    run: (id: string) => invoke<void>('jobs:run', id),
    feedback: (runId: number, verdict: 1 | -1 | null, note: string) => invoke<void>('jobs:feedback', runId, verdict, note),
    review: (id: string) => invoke<{ proposed: boolean; reason: string }>('jobs:review', id),
    decide: (id: string, approve: boolean) => invoke<Job>('jobs:decide', id, approve),
    onChanged: (cb: () => void) => on('jobs:changed', cb)
  },
  downloads: {
    list: () => invoke<Download[]>('downloads:list'),
    cancel: (id: string) => invoke<void>('downloads:cancel', id),
    clear: () => invoke<void>('downloads:clear'),
    show: (id: string) => invoke<void>('downloads:show', id),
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
