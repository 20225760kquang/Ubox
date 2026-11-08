/** Every platform in scope; also the value of `items.source`. Details live in `recipes.ts`. */
export const SOURCES = [
  'facebook',
  'instagram',
  'threads',
  'linkedin',
  'gmail',
  'outlook',
  'zalo',
  'messenger',
  'telegram',
  'discord',
  'teams',
  'slack',
  'custom'
] as const
export type Source = (typeof SOURCES)[number]

export type Priority = 'urgent' | 'needs_reply' | 'fyi' | 'noise'

/** One unit in the unified inbox: a chat message or a platform notification. */
export interface Item {
  /** Globally unique: `${source}:${accountId}:${nativeId}` */
  id: string
  source: Source
  accountId: string
  kind: 'message' | 'notification'
  threadId: string
  threadTitle: string
  sender: string
  /** True when the user sent it (outgoing messages give the AI thread context). */
  fromMe: boolean
  text: string
  /** Unix epoch milliseconds */
  ts: number
  unread: boolean
  priority: Priority | null
  priorityReason: string | null
  needsReply: boolean
}

export type NewItem = Omit<Item, 'priority' | 'priorityReason' | 'needsReply'>

export type ConnectorState = 'disconnected' | 'connecting' | 'awaiting_code' | 'awaiting_password' | 'connected' | 'error'

export interface ConnectorStatus {
  state: ConnectorState
  account?: string
  error?: string
}

/**
 * A source of items reached through an API. Only these can `send`;
 * webview-backed services have no connector and writes there stay manual.
 */
export interface Connector {
  readonly source: Source
  status(): ConnectorStatus
  start(): Promise<void>
  stop(): Promise<void>
  send?(threadId: string, text: string, replyToNativeId?: string): Promise<void>
}

export function makeItemId(source: Source, accountId: string, nativeId: string): string {
  return `${source}:${accountId}:${nativeId}`
}
