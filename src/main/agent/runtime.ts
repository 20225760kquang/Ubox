import type { Db, Delivery, GuardEvent, Job, UsageRow } from '../desktop/db'
import type { SettingsStore } from '../desktop/settings'
import type { Webviews } from '../desktop/connectors/social'
import type { send } from '../ipc/trpc'
import { t } from '../../shared/i18n'
import { PROVIDERS } from '../../shared/providers'
import { chat, runAssistant, type AgentStep, type RunStats } from './agent_loop'
import { generateTitle } from './build_session_title'
import { fetchModels, type Llm } from './llm'
import { costOf, Prices } from './pricing'
import { Learning, REVIEW_MAX_TURNS } from './learning'
import type { MemoryStore } from './memory'
import type { SkillLibrary } from './skills'
import { BrowserControl } from './browser/control'
import { pausableDeadline } from './cron/deadline'
import type { AgentRun, Scheduler } from './cron/scheduler'
import { cronPrompt } from './instructions/build'
import type { Approvals, Decision } from './permissions/approvals'
import type { WriteRequest } from './permissions/classify'
import { checkRequest, type Verdict } from './permissions/guardrail'
import { CRON_RUN_TOOLS, REVIEW_TOOLS } from './tools'

export interface RuntimeDeps {
  db: Db
  settings: SettingsStore
  webviews: Webviews
  /** The visible-webview browser: the Telegram bot and the benchmark drive it */
  browser: BrowserControl
  memory: MemoryStore
  skills: SkillLibrary
  approvals: Approvals
  jobs: Scheduler
  /** The model of the current settings; a fake one in tests */
  llm: () => Llm
  emit: typeof send
}

const CRON_APPROVAL_MS = Number(process.env.UBOX_APPROVAL_TTL_MS) || 30 * 60_000

/**
 * Runs the agent for every channel: an app or Telegram chat turn, a cron job, the background review.
 * Each run gets the policy check, write approvals and its hidden windows here, and its token cost goes to the Dashboard.
 */
export function createAgentRuntime(deps: RuntimeDeps) {
  const { db, settings, webviews, browser, memory, skills, approvals, jobs, llm, emit } = deps
  const agentCtx = () => ({ db, browser, llm: llm(), memory, skills })

  // What each agent run or title request cost, for the Dashboard; prices come from the provider's catalogue
  const prices = new Prices((providerId) => fetchModels(settings, providerId))
  const recordUsage = async (
    kind: UsageRow['kind'],
    ref: string | null,
    label: string,
    t: Pick<RunStats, 'inputTokens' | 'cachedTokens' | 'outputTokens' | 'ms'> & Partial<Pick<RunStats, 'requests' | 'toolCalls'>>,
    status: UsageRow['status'] = 'ok'
  ): Promise<void> => {
    const { llmProvider: provider, llmModel: model } = settings.get()
    // A self-hosted endpoint costs nothing per token: no cost, even if it lists prices
    const price = PROVIDERS.find((p) => p.id === provider)?.custom ? null : await prices.of(provider, model).catch(() => null)
    db.addUsage({
      ts: Date.now(),
      kind,
      ref,
      label,
      provider,
      model,
      requests: t.requests ?? 1,
      inputTokens: t.inputTokens,
      cachedTokens: t.cachedTokens,
      outputTokens: t.outputTokens,
      toolCalls: t.toolCalls ?? 0,
      ms: t.ms,
      status,
      costUsd: price ? costOf(price, t) : null
    })
  }

  /** The misuse policy check for one origin: its cost goes to the Dashboard, and so does each blocked request. */
  const guardFor =
    (origin: GuardEvent['origin'], ref: string | null, label: string) =>
    async (request: string, context = ''): Promise<Verdict> => {
      const verdict = await checkRequest(llm(), request, context, (u) => void recordUsage('guard', origin === 'chat' || origin === 'telegram' ? ref : null, label, u))
      if (verdict.block) db.addGuardEvent({ ts: Date.now(), origin, ref, label, request, reason: verdict.reason })
      return verdict
    }

  /** One cron run, in its own hidden windows so a job never takes over the user's screen */
  const runJob = async (task: string, job: Job): Promise<AgentRun> => {
    const hidden = new BrowserControl(webviews, db, null)
    // Waiting for the user's approval does not use up the job's working time
    const deadline = pausableDeadline(20 * 60_000)
    const approve = async (req: WriteRequest): Promise<Decision> => {
      deadline.pause()
      try {
        const origin = { kind: 'cron' as const, id: job.id, label: job.name, ...(job.deliver.channel === 'telegram' && { telegram: null }) }
        return await approvals.request(req, origin, CRON_APPROVAL_MS)
      } finally {
        deadline.resume()
      }
    }
    const steps: AgentStep[] = []
    let partial = false
    let stats: RunStats | undefined
    let status: UsageRow['status'] = 'error'
    try {
      const reply = await runAssistant([{ role: 'user', content: task }], { ...agentCtx(), browser: hidden }, {
        extraInstructions: cronPrompt(),
        trace: { workflow: 'Ubox cron', sessionId: `cron-${job.id}`, tags: ['cron'], metadata: { job: job.name } },
        tools: CRON_RUN_TOOLS,
        signal: deadline.signal,
        guard: guardFor('cron', job.id, job.name),
        approve,
        onStep: (s) => steps.push(s),
        onUsage: (s) => {
          stats = s
          partial = s.limited
        }
      })
      status = partial ? 'partial' : 'ok'
      return { reply, partial, steps }
    } finally {
      deadline.clear()
      hidden.dispose()
      if (stats) void recordUsage('cron', job.id, job.name, stats, status)
    }
  }

  const learning = new Learning({
    db,
    run: (history, signal, conversationId) =>
      runAssistant(history, agentCtx(), {
        tools: REVIEW_TOOLS,
        maxTurns: REVIEW_MAX_TURNS,
        signal,
        trace: { workflow: 'Ubox review', sessionId: conversationId, tags: ['review'] },
        onUsage: (s) => void recordUsage('review', conversationId, '', s, signal.aborted ? 'stopped' : 'ok')
      }),
    onDone: (conversationId, summary) => {
      db.setSetting('learning:last', JSON.stringify({ at: Date.now(), conversationId, summary }))
      emit('memory:changed')
    },
    every: Number(process.env.UBOX_REVIEW_EVERY) || undefined
  })

  /**
   * Hidden windows of one app conversation. They outlive the turn by CHAT_BROWSER_IDLE_MS, so a follow-up such as
   * "now send it" finds the page as the last turn left it; then they close.
   */
  const CHAT_BROWSER_IDLE_MS = 15 * 60_000
  const chatBrowsers = new Map<string, { browser: BrowserControl; timer?: NodeJS.Timeout }>()
  const holdChatBrowser = (conversationId: string): BrowserControl => {
    let e = chatBrowsers.get(conversationId)
    if (!e) chatBrowsers.set(conversationId, (e = { browser: new BrowserControl(webviews, db, null, true) }))
    clearTimeout(e.timer)
    return e.browser
  }
  const releaseChatBrowser = (conversationId: string, after = CHAT_BROWSER_IDLE_MS): void => {
    const e = chatBrowsers.get(conversationId)
    if (!e) return
    clearTimeout(e.timer)
    e.timer = setTimeout(() => {
      e.browser.dispose()
      chatBrowsers.delete(conversationId)
    }, after)
  }

  /** One chat turn, from the app or the Telegram bot: a new conversation is named in parallel with the answer. */
  const runConversation = async (
    conversationId: string | null,
    text: string,
    pictures: string[],
    h: { signal: AbortSignal; onStep: (s: AgentStep) => void; onText: (t: string, fresh: boolean) => void; telegramChatId?: number },
    channel?: string
  ): Promise<{ conversationId: string; reply: string }> => {
    const ctx = { ...agentCtx(), jobs }
    let id = conversationId
    if (!id) {
      // Created up front with a temporary title, so a generated one can replace it while the answer streams
      const conversationId = db.createConversation(text.replace(/\s+/g, ' ').trim().slice(0, 60) || t('Ảnh'), channel).id
      id = conversationId
      emit('chat:started', { conversationId, channel })
      void generateTitle(ctx.llm, ctx.llm.model, text, pictures.length, (u) => void recordUsage('title', conversationId, '', u)).then((title) => {
        if (title && db.renameConversation(conversationId, title, false)) emit('chat:titled', { conversationId, title })
      })
    }
    // Jobs made in this chat report back here: to the bot for Telegram, into this conversation in the app
    const origin: Delivery = channel === 'telegram' ? { channel: 'telegram', conversationId: null } : { channel: 'chat', conversationId: id }
    learning.beforeTurn(id)
    const conv = id
    const label = db.listConversations().find((c) => c.id === conv)?.title ?? ''
    // Asked in the app, and in the Telegram chat when the turn came from the bot; Stop denies what is still waiting
    const approve = (req: WriteRequest): Promise<Decision> =>
      approvals.request(req, { kind: 'chat', id: conv, label, ...(h.telegramChatId !== undefined && { telegram: h.telegramChatId }) })
    h.signal.addEventListener('abort', () => approvals.cancel(conv), { once: true })
    // App chats work in hidden windows, so the user keeps their view; the Telegram bot still drives the visible webview
    const hidden = channel === 'telegram' ? undefined : holdChatBrowser(conv)
    let stats: RunStats | undefined
    let status: UsageRow['status'] = 'error'
    try {
      const turn = await chat(
        id,
        text,
        { ...ctx, origin, ...(hidden && { browser: hidden }) },
        { ...h, approve, guard: guardFor(channel === 'telegram' ? 'telegram' : 'chat', conv, label), effort: settings.get().llmEffort || undefined, onUsage: (s) => (stats = s) },
        pictures
      )
      status = stats?.limited ? 'partial' : 'ok'
      learning.afterTurn(turn.conversationId)
      return turn
    } catch (err) {
      if (h.signal.aborted) status = 'stopped'
      throw err
    } finally {
      if (hidden) releaseChatBrowser(conv)
      if (stats) void recordUsage('chat', conv, label, stats, status)
    }
  }

  /**
   * "Tell Ubox what to change" on the Memory page: the agent edits one memory file with the memory tool only, the
   * same tool and content checks as when it writes memory itself. Returns its one-line answer.
   */
  const changeMemory = async (target: 'user' | 'memory', request: string): Promise<string> => {
    const file = target === 'user' ? 'USER.md' : 'MEMORY.md'
    let stats: RunStats | undefined
    try {
      return await runAssistant(
        [
          {
            role: 'user',
            content: `Người dùng yêu cầu sửa ${file} (target "${target}"): ${request}\nDùng tool memory để thêm, sửa hoặc xoá đúng mục được nói tới, chỉ trong ${file}. Xong thì trả lời một câu ngắn nói đã đổi gì; không làm được thì nói lý do.`
          }
        ],
        agentCtx(),
        { tools: ['memory'], maxTurns: 6, trace: { workflow: 'Ubox memory edit', tags: ['memory'] }, onUsage: (s) => (stats = s) }
      )
    } finally {
      emit('memory:changed')
      if (stats) void recordUsage('review', null, `Sửa ${file}`, stats)
    }
  }

  return { chat: runConversation, runJob, guard: guardFor, releaseChat: releaseChatBrowser, context: agentCtx, changeMemory }
}

export type AgentRuntime = ReturnType<typeof createAgentRuntime>
