export type Source = 'telegram' | 'facebook' | 'instagram' | 'threads' | 'linkedin'

export const SOCIAL_SOURCES = ['facebook', 'instagram', 'threads', 'linkedin'] as const
export type SocialSource = (typeof SOCIAL_SOURCES)[number]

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
 * A source of items. Message platforms implement `send`; webview-backed
 * social sources do not, because writes there stay manual.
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
