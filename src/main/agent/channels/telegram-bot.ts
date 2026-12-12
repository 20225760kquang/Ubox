import { t } from '../../../shared/i18n'
import type { AgentStep } from '../core/agent_loop'
import { describeStep } from '../../../shared/steps'
import type { Decision, PendingApproval } from '../permissions/approvals'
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
  /** A tap on an inline button (approval cards) */
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number } } }
}

export interface TurnHandlers {
  signal: AbortSignal
  onStep: (step: AgentStep) => void
  onText: (delta: string, fresh: boolean) => void
  /** The Telegram chat this turn runs in, where its approval requests are asked too */
  telegramChatId?: number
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
  onStatus: (s: BotStatus) => void
  /** Answers a waiting approval; false when it is no longer waiting */
  decide: (approvalId: string, d: Decision) => boolean
}

const help = (): string => t(`Đây là Trợ lý Ubox trên Telegram. Nhắn như khi chat trong app: nhờ theo dõi group hay bài viết, nhờ thao tác trên các dịch vụ đã đăng nhập (máy chạy Ubox phải đang bật).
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

  constructor(private d: BotDeps) {}

  /** Bot API call. Errors never include the URL, which holds the token. */
  async call<T>(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    return this.post<T>(method, 'application/json', JSON.stringify(params), signal)
  }

  /**
   * Uploads a screenshot the agent attached, captioned with its link. The multipart body is built by hand: the
   * proxy-aware undici fetch need not recognise Electron's own FormData class.
   */
  async sendPhoto(chatId: number, dataUrl: string, caption: string): Promise<void> {
    const b = `ubox${Date.now()}`
    const field = (name: string, value: string): string => `--${b}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
    const body = Buffer.concat([
      Buffer.from(field('chat_id', String(chatId)) + field('caption', caption.slice(0, 1024))),
      Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="photo"; filename="evidence.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'),
      Buffer.from(`\r\n--${b}--\r\n`)
    ])
    await this.post('sendPhoto', `multipart/form-data; boundary=${b}`, body)
  }

  private async post<T>(method: string, type: string, payload: string | Buffer, signal?: AbortSignal): Promise<T> {
    let res: Response
    try {
      res = await this.d.fetch(`${API}/bot${this.d.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': type },
        body: payload as never, // a Buffer is a valid body for undici; the DOM typings only list the browser shapes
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
    if (u.callback_query) return this.answer(u.callback_query)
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
      const steps: AgentStep[] = []
      const { conversationId, reply } = await this.d.chat(this.d.conversationOf(chatId), text, images, {
        signal: stop.signal,
        onStep: (s) => {
          steps.push(s) // the same object the loop fills in, evidence included, once the call returns
          live.step(describeStep(s))
        },
        onText: (delta, fresh) => live.text(delta, fresh),
        telegramChatId: chatId
      })
      this.d.bindConversation(chatId, conversationId)
      await live.finish(reply || t('(Không có nội dung trả lời)'))
      const shots = steps.flatMap((s) => (s.evidence ? [s.evidence] : []))
      for (const [i, e] of shots.entries())
        await this.sendPhoto(chatId, e.image, `${t('Ảnh {n}', { n: i + 1 })} · ${e.url}`).catch((err) => console.warn('telegram photo:', err))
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

  /**
   * An approval card with Allow / Allow for this session / Deny buttons, to one chat or (null) every allowed user.
   * The labels stay English on purpose, like the app's approval card.
   */
  async askApproval(chatId: number | null, p: PendingApproval): Promise<void> {
    const r = p.request
    const html = [
      `🔐 <b>${escapeHtml(t('Cần duyệt'))}</b> · ${escapeHtml(p.origin.kind === 'cron' ? `cron "${p.origin.label}"` : p.origin.label)}`,
      `${escapeHtml(r.label)} · ${escapeHtml(r.service)}`,
      r.detail && `<pre>${escapeHtml(r.detail.slice(0, 1500))}</pre>`
    ]
      .filter(Boolean)
      .join('\n')
    const row = [{ text: 'Allow', callback_data: `ap:${p.id}:a` }, ...(p.origin.kind === 'chat' ? [{ text: 'Allow for this session', callback_data: `ap:${p.id}:s` }] : [])]
    const markup = { reply_markup: { inline_keyboard: [row, [{ text: 'Deny', callback_data: `ap:${p.id}:d` }]] } }
    const to = chatId === null ? [...this.d.allowed] : [chatId]
    await Promise.allSettled(to.map((id) => this.send(id, html, true, markup)))
  }

  /** A tap on an approval button; only allowed users count, and a card answered elsewhere just loses its buttons. */
  private async answer(q: NonNullable<TgUpdate['callback_query']>): Promise<void> {
    const [, id, choice] = q.data?.match(/^ap:([\w-]+):([asd])$/) ?? []
    if (!this.allowed(q.from) || !id) return void (await this.call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {}))
    const ok = this.d.decide(id, { allow: choice !== 'd', session: choice === 's' })
    const done = !ok ? t('Yêu cầu này đã được xử lý hoặc hết hạn.') : choice === 'd' ? '⛔ Deny' : choice === 's' ? '✅ Allow for this session' : '✅ Allow'
    await this.call('answerCallbackQuery', { callback_query_id: q.id, text: done }).catch(() => {})
    if (q.message)
      await this.call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {})
  }

  /** Background report from a job, to every allowed user who has started the bot. */
  async notify(title: string, body: string): Promise<void> {
    const html = `<b>${escapeHtml(title)}</b>\n${escapeHtml(body).slice(0, 3500)}`
    await Promise.allSettled([...this.d.allowed].map((id) => this.send(id, html, true)))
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
