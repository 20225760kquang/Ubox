import { t } from '../i18n'
import { EventEmitter } from 'node:events'
import type { Db } from '../db'
import type { Connector, ConnectorStatus, NewItem, Source, Item } from './types'

interface RegistryEvents {
  items: [Item[]]
  status: [Source, ConnectorStatus]
}

/** Owns connector lifecycles and is the single path for new items into the database. */
export class Registry extends EventEmitter<RegistryEvents> {
  private connectors = new Map<Source, Connector>()

  constructor(private db: Db) {
    super()
  }

  register(c: Connector): void {
    this.connectors.set(c.source, c)
  }

  get(source: Source): Connector | undefined {
    return this.connectors.get(source)
  }

  /** Connectors call this for every message/notification they observe. */
  ingest(items: NewItem[]): Item[] {
    const inserted = this.db.insertItems(items)
    if (inserted.length) this.emit('items', inserted)
    return inserted
  }

  reportStatus(source: Source, status: ConnectorStatus): void {
    this.emit('status', source, status)
  }

  statuses(): Partial<Record<Source, ConnectorStatus>> {
    return Object.fromEntries([...this.connectors].map(([s, c]) => [s, c.status()]))
  }

  canSend(source: Source): boolean {
    const c = this.connectors.get(source)
    return Boolean(c?.send) && c?.status().state === 'connected'
  }

  async send(source: Source, threadId: string, text: string): Promise<void> {
    const c = this.connectors.get(source)
    if (!c?.send) throw new Error(t('Không thể gửi tự động qua {source}; hãy mở ứng dụng và gửi thủ công.', { source }))
    if (c.status().state !== 'connected') throw new Error(t('{source} chưa kết nối.', { source }))
    await c.send(threadId, text)
  }

  async stopAll(): Promise<void> {
    await Promise.allSettled([...this.connectors.values()].map((c) => c.stop()))
  }
}
