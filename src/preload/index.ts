import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Item, Source, ConnectorStatus } from '../main/connectors/types'
import type { ListFilter } from '../main/db'
import type { AppSettings } from '../main/settings'
import type { ChatTurn } from '../main/ai/assistant'
import type { PendingAction } from '../main/ai/pending'
import type { SocialService } from '../main/connectors/social'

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
    get: () => invoke<{ settings: AppSettings; secrets: { llmApiKey: boolean; telegramApiHash: boolean } }>('settings:get'),
    update: (patch: Partial<AppSettings>, secrets?: { llmApiKey?: string; telegramApiHash?: string }) =>
      invoke<AppSettings>('settings:update', patch, secrets)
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
  ai: {
    draft: (itemId: string, instruction?: string) => invoke<string>('ai:draft', itemId, instruction),
    chat: (history: ChatTurn[]) => invoke<string>('ai:chat', history),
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
  social: {
    services: () => invoke<(SocialService & { partition: string })[]>('social:services')
  },
  onNavigate: (cb: (target: { view: string; itemId?: string }) => void) => on('navigate', cb)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
