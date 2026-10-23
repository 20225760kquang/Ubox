import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { Source } from '../connectors/types'

/** A write the assistant proposed. Nothing is sent until the user approves it in the UI. */
export interface PendingAction {
  id: string
  type: 'send_message'
  source: Source
  threadId: string
  threadTitle: string
  text: string
  createdAt: number
}

export class PendingStore extends EventEmitter<{ changed: [PendingAction[]] }> {
  private actions = new Map<string, PendingAction>()

  add(a: Omit<PendingAction, 'id' | 'createdAt' | 'type'>): PendingAction {
    const action: PendingAction = { ...a, type: 'send_message', id: randomUUID(), createdAt: Date.now() }
    this.actions.set(action.id, action)
    this.emit('changed', this.list())
    return action
  }

  take(id: string): PendingAction | undefined {
    const a = this.actions.get(id)
    if (a) {
      this.actions.delete(id)
      this.emit('changed', this.list())
    }
    return a
  }

  list(): PendingAction[] {
    return [...this.actions.values()]
  }
}
