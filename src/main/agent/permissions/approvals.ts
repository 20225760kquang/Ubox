import { randomUUID } from 'node:crypto'
import type { WriteRequest } from './classify'

export interface Decision {
  allow: boolean
  /** Allow this kind of action on this service for the rest of the conversation */
  session?: boolean
  /** Why the user said no; sent to the agent */
  note?: string
}

/** Who is waiting: a chat turn (the user is there) or a cron run (nobody is; the request goes out as a notification). */
export interface ApprovalOrigin {
  kind: 'chat' | 'cron'
  /** Conversation id for chat, job id for cron */
  id: string
  /** Conversation title or job name, shown on the card */
  label: string
  /** Also asked in this Telegram chat (a turn from the bot); null for a cron job reporting to Telegram = every allowed user */
  telegram?: number | null
}

export interface PendingApproval {
  id: string
  request: WriteRequest
  origin: ApprovalOrigin
  at: number
  /** null = waits until the user answers or stops the turn */
  expiresAt: number | null
}

/**
 * Every write on the user's accounts waits here for their answer (Claude Code's permission prompt). There is no
 * mode that skips it; "Allow for this session" only covers the same action on the same service in one conversation.
 */
export class Approvals {
  private pending = new Map<string, { p: PendingApproval; resolve: (d: Decision) => void; timer?: NodeJS.Timeout }>()
  private session = new Map<string, Set<string>>()

  constructor(
    /** Called on every change, so the UI and the Telegram bot can show what is waiting */
    private changed: (added?: PendingApproval) => void,
    private now: () => number = Date.now
  ) {}

  request(request: WriteRequest, origin: ApprovalOrigin, ttlMs: number | null = null): Promise<Decision> {
    if (origin.kind === 'chat' && this.session.get(origin.id)?.has(request.key)) return Promise.resolve({ allow: true })
    return new Promise((resolve) => {
      const id = randomUUID()
      const p: PendingApproval = { id, request, origin, at: this.now(), expiresAt: ttlMs === null ? null : this.now() + ttlMs }
      const timer = ttlMs === null ? undefined : setTimeout(() => this.decide(id, { allow: false, note: 'Hết thời gian chờ duyệt.' }), ttlMs)
      this.pending.set(id, { p, resolve, timer })
      this.changed(p)
    })
  }

  list(): PendingApproval[] {
    return [...this.pending.values()].map((e) => e.p)
  }

  /** false when the request is no longer waiting (answered elsewhere, expired, or the turn stopped). */
  decide(id: string, d: Decision): boolean {
    const e = this.pending.get(id)
    if (!e) return false
    this.pending.delete(id)
    clearTimeout(e.timer)
    if (d.allow && d.session && e.p.origin.kind === 'chat') {
      const keys = this.session.get(e.p.origin.id) ?? new Set<string>()
      keys.add(e.p.request.key)
      this.session.set(e.p.origin.id, keys)
    }
    e.resolve({ allow: d.allow, session: d.session, note: d.note?.trim().slice(0, 500) || undefined })
    this.changed()
    return true
  }

  /** The turn or job that asked is gone (Stop, job removed): its requests are denied. */
  cancel(originId: string): void {
    for (const e of this.list()) if (e.origin.id === originId) this.decide(e.id, { allow: false, note: 'Người dùng đã dừng.' })
  }
}
