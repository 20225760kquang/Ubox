import type { ChatMessage, Db } from '../../desktop/db'
import type { ChatTurn } from '../core/agent_loop'
import { reviewPrompt } from '../instructions/build'

/**
 * Self-improvement in the shape of Hermes Agent's background review (agent/background_review.py): after enough
 * conversation, a forked run replays it with the review prompt and may write memory (MEMORY.md, USER.md) and skills.
 * Nothing is trained; what changes is the context the next sessions start with.
 * shortcut: counters live in memory, so they restart from zero with the app; persist them if reviews come too rarely.
 */
export const MEMORY_EVERY = 10 // user turns (Hermes memory.nudge_interval)
export const SKILL_EVERY = 10 // tool calls (Hermes skills.creation_nudge_interval)
export const REVIEW_MAX_TURNS = 16 // Hermes _REVIEW_MAX_ITERATIONS

export interface LearningDeps {
  db: Db
  /** Runs the fork: same system prompt as the chat (shared prefix cache), writing tools only */
  run: (history: ChatTurn[], signal: AbortSignal, conversationId: string) => Promise<string>
  /** The review's one-line summary of what it saved, for the Memory page */
  onDone: (conversationId: string, summary: string) => void
  /** Dev override of both thresholds (UBOX_REVIEW_EVERY) */
  every?: number
}

/** The conversation as the reviewer sees it: each reply followed by the log of its tool calls. */
export function replay(messages: ChatMessage[]): ChatTurn[] {
  return messages
    .filter((m) => !(m.stopped && !m.content))
    .map((m) => {
      if (m.role === 'user') return { role: 'user', content: m.content || '(ảnh)' }
      const log = (m.steps ?? []).map((s) => `- ${s.tool} ${JSON.stringify(s.args).slice(0, 300)}${s.result ? ` → ${s.result}` : ''}`)
      return { role: 'assistant', content: m.content + (log.length ? `\n\n[Các bước đã làm]\n${log.join('\n')}` : '') }
    })
}

export class Learning {
  private counters = new Map<string, { turns: number; tools: number }>()
  private running = new Map<string, AbortController>()

  constructor(private d: LearningDeps) {}

  /** A new turn takes priority over learning: a review still running on this conversation is cancelled. */
  beforeTurn(conversationId: string): void {
    this.running.get(conversationId)?.abort()
  }

  /** Counts the turn just stored; when a threshold is reached, starts a review in the background. */
  afterTurn(conversationId: string): void {
    const last = this.d.db.getChat(conversationId, 1).at(-1)
    if (last?.role !== 'assistant') return
    const steps = last.steps ?? []
    const c = this.counters.get(conversationId) ?? { turns: 0, tools: 0 }
    c.turns++
    c.tools += steps.length
    // The agent saved something itself this turn: that kind of learning starts counting again
    if (steps.some((s) => s.tool === 'memory')) c.turns = 0
    if (steps.some((s) => s.tool === 'skill_manage')) c.tools = 0
    const due = c.turns >= (this.d.every ?? MEMORY_EVERY) || c.tools >= (this.d.every ?? SKILL_EVERY)
    this.counters.set(conversationId, due ? { turns: 0, tools: 0 } : c)
    if (due) void this.review(conversationId)
  }

  /** One review per conversation at a time; resolves with the summary ('' when cancelled or failed). */
  async review(conversationId: string): Promise<string> {
    if (this.running.has(conversationId)) return ''
    const ac = new AbortController()
    this.running.set(conversationId, ac)
    try {
      const history = [...replay(this.d.db.getChat(conversationId, 20)), { role: 'user' as const, content: reviewPrompt() }]
      const summary = (await this.d.run(history, ac.signal, conversationId)).trim()
      if (!ac.signal.aborted) this.d.onDone(conversationId, summary)
      return summary
    } catch (err) {
      if (!ac.signal.aborted) console.warn('background review failed:', err instanceof Error ? err.message : err)
      return ''
    } finally {
      this.running.delete(conversationId)
    }
  }
}
