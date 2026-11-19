import { t } from '../i18n'
import type { AgentStep } from '../ai/assistant'
import type { PendingAction } from '../ai/pending'
import { describeStep } from '../ai/steps'
import { escapeHtml, MAX_CHUNK, splitMarkdown, toTelegramHtml } from './telegram-format'

/**
 * Chat with the Ubox agent from Telegram through a bot, in the spirit of Hermes Agent's Telegram gateway, cut down
 * to what one person needs: long polling (no public URL), an allowlist of user ids, replies streamed by editing one
 * message, HTML formatting with a plain-text fallback, and inline buttons to approve proposed sends.
 */

const API = 'https://api.telegram.org'
const POLL_SECONDS = 30
/** Telegram allows about one edit per second per chat; streaming slower than that avoids 429s */
const EDIT_EVERY_MS = 1500
const TYPING_EVERY_MS = 4500
const MAX_PHOTO_BYTES = 5 * 1024 * 1024

export type BotState = 'off' | 'connecting' | 'connected' | 'error'
export interface BotStatus {
  state: BotState
  username?: string
  error?: string
}

export class BotApiError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly retryAfter?: number
  ) {
    super(message)
  }
}

/** "123, 456 789" → the numeric user ids allowed to use the bot. */
export const parseAllowedUsers = (s: string): Set<number> =>
  new Set(
    s
      .split(/[\s,;]+/)
      .filter((x) => /^\d{1,15}$/.test(x))
      .map(Number)
  )

interface TgUser {
  id: number
}
interface TgMessage {
  message_id: number
  from?: TgUser
  chat: { id: number; type: string }
  text?: string
  caption?: string
  photo?: { file_id: string; file_size?: number }[]
}
interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number }; text?: string } }
}

export interface TurnHandlers {
  signal: AbortSignal
  onStep: (step: AgentStep) => void
  onText: (delta: string, fresh: boolean) => void
}

export interface BotDeps {
  token: string
  allowed: Set<number>
  fetch: typeof fetch
  /** Runs one chat turn in the conversation bound to this Telegram chat ('' = start a new one) */
  chat: (conversationId: string | null, text: string, images: string[], h: TurnHandlers) => Promise<{ conversationId: string; reply: string }>
  /** Which conversation a Telegram chat continues; null = none yet or started over */
  conversationOf: (chatId: number) => string | null
  bindConversation: (chatId: number, conversationId: string | null) => void
  /** Approve (true) or cancel a proposed send; returns a short result line */
  decide: (actionId: string, approve: boolean) => Promise<string>
  onStatus: (s: BotStatus) => void
}

const help = (): string => t(`Đây là Trợ lý Ubox trên Telegram. Nhắn như khi chat trong app: hỏi về tin nhắn, thông báo, nhờ theo dõi group hay bài viết, nhờ thao tác trên các dịch vụ đã đăng nhập (máy chạy Ubox phải đang bật).
/new – bắt đầu cuộc trò chuyện mới
/stop – dừng câu trả lời đang chạy
/help – xem hướng dẫn này`)

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((r) => {
    const t = setTimeout(r, ms)
    signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true })
  })

export class TelegramBot {
  private abort = new AbortController()
  private running = new Map<number, AbortController>()
  /** Telegram message showing each proposed send, so it can be updated when decided anywhere */
  private offered = new Map<string, { chatId: number; messageId: number; text: string }>()

  constructor(private d: BotDeps) {}

  /** Bot API call. Errors never include the URL, which holds the token. */
  async call<T>(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    let res: Response
    try {
      res = await this.d.fetch(`${API}/bot${this.d.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: signal ?? AbortSignal.timeout(30_000)
      })
    } catch (err) {
      if (signal?.aborted) throw err
      throw new BotApiError(0, t('Không kết nối được tới Telegram (mạng hoặc proxy)'))
    }
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } }
    if (!body.ok) throw new BotApiError(body.error_code ?? res.status, body.description ?? `HTTP ${res.status}`, body.parameters?.retry_after)
    return body.result as T
  }

  async start(): Promise<void> {
    this.d.onStatus({ state: 'connecting' })
    try {
      const me = await this.call<{ username: string }>('getMe')
      this.d.onStatus({ state: 'connected', username: me.username })
    } catch (err) {
      this.d.onStatus({ state: 'error', error: err instanceof BotApiError && err.code === 401 ? t('Bot token không hợp lệ') : String((err as Error).message) })
      return
    }
    void this.poll()
  }

  stop(): void {
    this.abort.abort()
    for (const c of this.running.values()) c.abort()
  }

  private async poll(): Promise<void> {
    let offset = 0
    let backoff = 1000
    const signal = this.abort.signal
    while (!signal.aborted) {
      try {
        const updates = await this.call<TgUpdate[]>(
          'getUpdates',
          { offset, timeout: POLL_SECONDS, allowed_updates: ['message', 'callback_query'] },
          AbortSignal.any([signal, AbortSignal.timeout((POLL_SECONDS + 15) * 1000)])
        )
        if (backoff > 1000) this.d.onStatus({ state: 'connected' })
        backoff = 1000
        for (const u of updates) {
          offset = u.update_id + 1
          void this.handle(u).catch((err) => console.warn('telegram bot:', err instanceof Error ? err.message : err))
        }
      } catch (err) {
        if (signal.aborted) return
        const e = err as BotApiError
        if (e.code === 401) return this.d.onStatus({ state: 'error', error: t('Bot token không hợp lệ') })
        this.d.onStatus({
          state: 'error',
          error: e.code === 409 ? t('Bot đang được một chương trình khác đọc tin (getUpdates trùng); tắt chương trình đó') : e.message
        })
        await sleep(backoff, signal)
        backoff = Math.min(backoff * 2, 60_000)
      }
    }
  }

  private allowed(user?: TgUser): boolean {
    return Boolean(user && this.d.allowed.has(user.id))
  }

  private async handle(u: TgUpdate): Promise<void> {
    if (u.callback_query) return this.handleCallback(u.callback_query)
    const m = u.message
    if (!m || m.chat.type !== 'private') return // groups could expose the agent to other people
    const text = (m.text ?? m.caption ?? '').trim()
    if (!this.allowed(m.from)) {
      // Only an answer to /start, so a stranger learns nothing but how the owner allows them
      if (text.startsWith('/start'))
        await this.send(
          m.chat.id,
          t('Bạn chưa được phép dùng bot này.\nUser ID của bạn: {id}\nNếu đây là bot của bạn, thêm ID này trong Ubox → Trợ lý → Kênh.', { id: `<code>${m.from?.id}</code>` }),
          true
        )
      return
    }
    const command = text.match(/^\/(\w+)/)?.[1]
    if (command === 'start' || command === 'help') return void (await this.send(m.chat.id, escapeHtml(help()), true))
    if (command === 'new') {
      this.d.bindConversation(m.chat.id, null)
      return void (await this.send(m.chat.id, t('Đã bắt đầu cuộc trò chuyện mới.'), true))
    }
    if (command === 'stop') {
      const c = this.running.get(m.chat.id)
      c?.abort()
      if (!c) await this.send(m.chat.id, t('Không có câu trả lời nào đang chạy.'), true)
      return
    }
    if (this.running.has(m.chat.id)) return void (await this.send(m.chat.id, t('Đang trả lời tin trước; gửi /stop để dừng.'), true))
    const images = m.photo?.length ? await this.photo(m.photo) : []
    if (!text && !images.length) return
    await this.turn(m.chat.id, text, images)
  }

  /** The largest size of a photo under the image limit, as a data URL the agent can see. */
  private async photo(sizes: NonNullable<TgMessage['photo']>): Promise<string[]> {
    const best = [...sizes].reverse().find((p) => !p.file_size || p.file_size <= MAX_PHOTO_BYTES)
    if (!best) return []
    const file = await this.call<{ file_path?: string }>('getFile', { file_id: best.file_id })
    if (!file.file_path) return []
    const res = await this.d.fetch(`${API}/file/bot${this.d.token}/${file.file_path}`, { signal: AbortSignal.timeout(30_000) })
    const bytes = Buffer.from(await res.arrayBuffer())
    if (!res.ok || bytes.length > MAX_PHOTO_BYTES) return []
    const ext = file.file_path.split('.').pop()?.toLowerCase()
    const mime = ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'jpeg'
    return [`data:image/${mime};base64,${bytes.toString('base64')}`]
  }

  /** One agent turn: a placeholder message that shows progress and the streamed text, replaced by the formatted answer. */
  private async turn(chatId: number, text: string, images: string[]): Promise<void> {
    const stop = new AbortController()
    this.running.set(chatId, stop)
    const live = new LiveReply(this, chatId)
    try {
      await live.begin()
      const { conversationId, reply } = await this.d.chat(this.d.conversationOf(chatId), text, images, {
        signal: stop.signal,
        onStep: (s) => live.step(describeStep(s)),
        onText: (delta, fresh) => live.text(delta, fresh)
      })
      this.d.bindConversation(chatId, conversationId)
      await live.finish(reply || t('(Không có nội dung trả lời)'))
    } catch (err) {
      if (stop.signal.aborted) await live.finish(live.partial(), t('⏹ Bạn đã dừng câu trả lời.'))
      else await live.finish('', `⚠️ ${t('Lỗi')}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      this.running.delete(chatId)
    }
  }

  /** Sends Markdown (or ready HTML), split under Telegram's limit; falls back to plain text when HTML is rejected. */
  async send(chatId: number, content: string, isHtml = false, extra: Record<string, unknown> = {}): Promise<number | undefined> {
    let last: number | undefined
    const parts = isHtml ? [content] : splitMarkdown(content)
    for (const [i, part] of parts.entries()) {
      const params = { chat_id: chatId, link_preview_options: { is_disabled: true }, ...(i === parts.length - 1 ? extra : {}) }
      try {
        last = (await this.call<{ message_id: number }>('sendMessage', { ...params, text: isHtml ? part : toTelegramHtml(part), parse_mode: 'HTML' })).message_id
      } catch (err) {
        if (!(err instanceof BotApiError) || err.code !== 400) throw err
        last = (await this.call<{ message_id: number }>('sendMessage', { ...params, text: part.slice(0, 4096) })).message_id
      }
    }
    return last
  }

  /** Replaces a message's text with formatted Markdown, or plain text if Telegram rejects the HTML. */
  async edit(chatId: number, messageId: number, md: string, extra: Record<string, unknown> = {}): Promise<void> {
    const base = { chat_id: chatId, message_id: messageId, link_preview_options: { is_disabled: true }, ...extra }
    try {
      await this.call('editMessageText', { ...base, text: toTelegramHtml(md), parse_mode: 'HTML' })
    } catch (err) {
      if (err instanceof BotApiError && /not modified/i.test(err.message)) return
      if (!(err instanceof BotApiError) || err.code !== 400) throw err
      await this.call('editMessageText', { ...base, text: md.slice(0, 4096) }).catch(() => {})
    }
  }

  /** Background report from a job, to every allowed user who has started the bot. */
  async notify(title: string, body: string): Promise<void> {
    const html = `<b>${escapeHtml(title)}</b>\n${escapeHtml(body).slice(0, 3500)}`
    await Promise.allSettled([...this.d.allowed].map((id) => this.send(id, html, true)))
  }

  /** Shows a proposed send with Duyệt & gửi / Huỷ buttons. */
  async offer(a: PendingAction): Promise<void> {
    const text = `📤 ${t('Đề xuất gửi tới {name}', { name: `<b>${escapeHtml(a.threadTitle)}</b>` })} (${escapeHtml(a.source)}):\n\n${escapeHtml(a.text).slice(0, 3000)}`
    const keyboard = { inline_keyboard: [[{ text: t('Duyệt & gửi'), callback_data: `ap:${a.id}` }, { text: t('Huỷ'), callback_data: `rj:${a.id}` }]] }
    // shortcut: with several allowed users only the last one's message is updated once decided; fine for one owner
    for (const chatId of this.d.allowed) {
      const messageId = await this.send(chatId, text, true, { reply_markup: keyboard }).catch(() => undefined)
      if (messageId) this.offered.set(a.id, { chatId, messageId, text })
    }
  }

  /** A proposal handled elsewhere (in the app): drop its buttons and say so. */
  async settled(actionId: string, outcome: string): Promise<void> {
    const o = this.offered.get(actionId)
    this.offered.delete(actionId)
    if (o) await this.closeOffer(o, outcome)
  }

  private async closeOffer(o: { chatId: number; messageId: number; text: string }, outcome: string): Promise<void> {
    // Editing without reply_markup also removes the buttons
    await this.call('editMessageText', { chat_id: o.chatId, message_id: o.messageId, text: `${o.text}\n\n— ${escapeHtml(outcome)}`, parse_mode: 'HTML' }).catch(() => {})
  }

  isOffered(actionId: string): boolean {
    return this.offered.has(actionId)
  }

  private async handleCallback(q: NonNullable<TgUpdate['callback_query']>): Promise<void> {
    const m = q.data?.match(/^(ap|rj):(.+)$/)
    if (!this.allowed(q.from) || !m) {
      await this.call('answerCallbackQuery', { callback_query_id: q.id, text: t('Không có quyền.') }).catch(() => {})
      return
    }
    // Taken out first: deciding fires the app's "pending changed", which would report it as handled in the app
    const o = this.offered.get(m[2])
    this.offered.delete(m[2])
    let outcome: string
    try {
      outcome = await this.d.decide(m[2], m[1] === 'ap')
    } catch (err) {
      outcome = `${t('Lỗi')}: ${err instanceof Error ? err.message : String(err)}`
    }
    await this.call('answerCallbackQuery', { callback_query_id: q.id, text: outcome.slice(0, 190) }).catch(() => {})
    if (o) await this.closeOffer(o, outcome)
  }
}

/** A reply that grows in one Telegram message while the agent works, then becomes the formatted answer. */
class LiveReply {
  private messageId?: number
  private body = ''
  private status = ''
  private lastEdit = 0
  private timer?: NodeJS.Timeout
  private typing?: NodeJS.Timeout
  private shown = ''

  constructor(
    private bot: TelegramBot,
    private chatId: number
  ) {}

  async begin(): Promise<void> {
    const ping = (): void => void this.bot.call('sendChatAction', { chat_id: this.chatId, action: 'typing' }).catch(() => {})
    ping()
    this.typing = setInterval(ping, TYPING_EVERY_MS)
    this.messageId = await this.bot.send(this.chatId, `⏳ ${t('Đang suy nghĩ…')}`, true)
  }

  step(desc: string): void {
    this.status = desc
    this.schedule()
  }

  text(delta: string, fresh: boolean): void {
    this.body = fresh ? '' : this.body + delta
    this.schedule()
  }

  partial(): string {
    return this.body
  }

  private schedule(): void {
    if (this.timer) return
    const wait = Math.max(0, this.lastEdit + EDIT_EVERY_MS - Date.now())
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, wait)
  }

  /** Plain text while streaming: half-written Markdown is often not valid HTML yet */
  private async flush(): Promise<void> {
    if (!this.messageId) return
    const view = (this.body ? this.body.slice(-MAX_CHUNK) + ' ▍' : `⏳ ${this.status || t('Đang suy nghĩ…')}`).slice(0, 4000)
    if (view === this.shown) return
    this.shown = view
    this.lastEdit = Date.now()
    await this.bot.call('editMessageText', { chat_id: this.chatId, message_id: this.messageId, text: view }).catch(() => {})
  }

  async finish(md: string, footer = ''): Promise<void> {
    clearTimeout(this.timer)
    clearInterval(this.typing)
    this.timer = this.typing = undefined
    const full = [md.trim(), footer].filter(Boolean).join('\n\n') || footer
    const [first, ...rest] = splitMarkdown(full)
    if (this.messageId && first) await this.bot.edit(this.chatId, this.messageId, first)
    else if (first) await this.bot.send(this.chatId, first)
    for (const part of rest) await this.bot.send(this.chatId, part)
  }
}
