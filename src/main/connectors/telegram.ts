import { t } from '../i18n'
import { TelegramClient, Api, HttpProxyTransport, SocksTransport, type Transport } from 'teleproto'
import { StringSession } from 'teleproto/sessions'
import { NewMessage, type NewMessageEvent } from 'teleproto/events'
import type { Registry } from './registry'
import type { SettingsStore } from '../settings'
import { makeItemId, type Connector, type ConnectorStatus, type NewItem } from './types'

/** Messages fetched per unread chat on startup; enough context without a bulk history pull. */
const BACKFILL_PER_CHAT = 10
const BACKFILL_DIALOGS = 50

export interface TelegramMessageFields {
  accountId: string
  chatId: string
  messageId: number
  chatTitle: string
  senderName: string
  out: boolean
  text: string
  /** Unix seconds, as Telegram sends it */
  date: number
  hasMedia: boolean
  unread: boolean
}

export function telegramToItem(f: TelegramMessageFields): NewItem {
  return {
    id: makeItemId('telegram', f.accountId, `${f.chatId}:${f.messageId}`),
    source: 'telegram',
    accountId: f.accountId,
    kind: 'message',
    threadId: f.chatId,
    threadTitle: f.chatTitle,
    sender: f.out ? 'Tôi' : f.senderName,
    fromMe: f.out,
    text: f.text || (f.hasMedia ? '[Tệp đính kèm]' : ''),
    ts: f.date * 1000,
    unread: f.unread && !f.out
  }
}

type Entity = Api.User | Api.Chat | Api.Channel | Api.ChatForbidden | Api.ChannelForbidden | Api.UserEmpty | undefined

export function entityName(e: Entity | unknown): string {
  if (e instanceof Api.User) return [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || 'Người dùng'
  if (e && typeof e === 'object' && 'title' in e && typeof e.title === 'string') return e.title
  return 'Không rõ'
}

const isBroadcast = (e: unknown): boolean => e instanceof Api.Channel && Boolean(e.broadcast)

/** Parses "http://host:port" or "socks5://host:port" into a teleproto transport. */
export function makeTransport(proxy: string): Transport | undefined {
  if (!proxy) return undefined
  const u = new URL(proxy)
  const port = Number(u.port)
  const auth = u.username ? { username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } : {}
  if (u.protocol === 'http:' || u.protocol === 'https:')
    return new HttpProxyTransport({ host: u.hostname, port: port || 80, tls: u.protocol === 'https:', ...auth })
  if (u.protocol === 'socks5:' || u.protocol === 'socks:')
    return new SocksTransport({ host: u.hostname, port: port || 1080, version: 5, ...auth })
  throw new Error(t('Proxy Telegram không hợp lệ: {proxy}', { proxy }))
}

interface Deferred<T> {
  promise: Promise<T>
  resolve(v: T): void
  reject(e: Error): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void
  let reject!: (e: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export class TelegramConnector implements Connector {
  readonly source = 'telegram' as const
  private client?: TelegramClient
  private state: ConnectorStatus = { state: 'disconnected' }
  private accountId = ''
  /** chatId → input peer, so replies work without resolving entities again */
  private peers = new Map<string, Api.TypeInputPeer>()
  private pendingCode?: Deferred<string>
  private pendingPassword?: Deferred<string>

  constructor(
    private registry: Registry,
    private settings: SettingsStore
  ) {}

  status(): ConnectorStatus {
    return this.state
  }

  private setState(s: ConnectorStatus): void {
    this.state = s
    this.registry.reportStatus(this.source, s)
  }

  /** Resumes a saved session; stays disconnected if the user never logged in. */
  async start(): Promise<void> {
    const session = this.settings.getSecret('telegramSession')
    if (!session) return
    try {
      const client = this.makeClient(session)
      this.client = client
      this.setState({ state: 'connecting' })
      await client.connect()
      if (!(await client.checkAuthorization())) {
        await this.settings.setSecret('telegramSession', '')
        this.setState({ state: 'disconnected', error: t('Phiên đăng nhập đã hết hạn') })
        return
      }
      await this.afterLogin(client)
    } catch (err) {
      this.setState({ state: 'error', error: errorText(err) })
    }
  }

  /** Starts the interactive login; the UI answers with submitCode / submitPassword. */
  async login(phone: string): Promise<void> {
    await this.stop()
    const client = this.makeClient('')
    this.client = client
    this.setState({ state: 'connecting' })
    client
      .start({
        phoneNumber: async () => phone,
        phoneCode: async () => {
          this.pendingCode = deferred()
          this.setState({ state: 'awaiting_code' })
          return this.pendingCode.promise
        },
        password: async (hint) => {
          this.pendingPassword = deferred()
          this.setState({ state: 'awaiting_password', error: hint ? t('Gợi ý mật khẩu: {hint}', { hint }) : undefined })
          return this.pendingPassword.promise
        },
        onError: async (err) => {
          this.setState({ state: 'error', error: errorText(err) })
          return true
        }
      })
      .then(async () => {
        await this.settings.setSecret('telegramSession', String(client.session.save()))
        await this.afterLogin(client)
      })
      .catch((err) => this.setState({ state: 'error', error: errorText(err) }))
  }

  submitCode(code: string): void {
    this.pendingCode?.resolve(code.trim())
  }

  submitPassword(password: string): void {
    this.pendingPassword?.resolve(password)
  }

  async logout(): Promise<void> {
    try {
      await this.client?.invoke(new Api.auth.LogOut())
    } catch {
      // Already invalid on the server side; clearing locally is enough
    }
    await this.settings.setSecret('telegramSession', '')
    await this.stop()
  }

  async stop(): Promise<void> {
    this.pendingCode?.reject(new Error('cancelled'))
    this.pendingPassword?.reject(new Error('cancelled'))
    const client = this.client
    this.client = undefined
    if (client) await client.destroy().catch(() => undefined)
    this.setState({ state: 'disconnected' })
  }

  async send(threadId: string, text: string): Promise<void> {
    const peer = this.peers.get(threadId)
    if (!this.client || !peer) throw new Error(t('Không tìm thấy cuộc trò chuyện Telegram này'))
    await this.client.sendMessage(peer, { message: text })
  }

  private makeClient(session: string): TelegramClient {
    const s = this.settings.get()
    const apiId = Number(s.telegramApiId)
    const apiHash = this.settings.getSecret('telegramApiHash')
    if (!apiId || !apiHash) throw new Error(t('Chưa cấu hình api_id/api_hash Telegram (lấy tại my.telegram.org)'))
    const transport = makeTransport(s.telegramProxy)
    return new TelegramClient(new StringSession(session), apiId, apiHash, {
      connectionRetries: 5,
      ...(transport ? { transport } : {})
    })
  }

  private async afterLogin(client: TelegramClient): Promise<void> {
    const me = await client.getMe()
    this.accountId = me.id.toString()
    client.addEventHandler((e: NewMessageEvent) => void this.onMessage(e.message), new NewMessage({}))
    this.setState({ state: 'connected', account: entityName(me) })
    await this.backfillUnread(client)
  }

  private async backfillUnread(client: TelegramClient): Promise<void> {
    const dialogs = await client.getDialogs({ limit: BACKFILL_DIALOGS })
    for (const d of dialogs) {
      if (!d.id) continue
      const chatId = d.id.toString()
      this.peers.set(chatId, d.inputEntity)
      if (!d.unreadCount || isBroadcast(d.entity)) continue
      const msgs = await client.getMessages(d.inputEntity, { limit: Math.min(d.unreadCount, BACKFILL_PER_CHAT) })
      const title = d.title || d.name || entityName(d.entity)
      const items: NewItem[] = []
      for (const m of msgs) {
        items.push(
          telegramToItem({
            accountId: this.accountId,
            chatId,
            messageId: m.id,
            chatTitle: title,
            senderName: entityName(await m.getSender()),
            out: Boolean(m.out),
            text: m.message ?? '',
            date: m.date,
            hasMedia: Boolean(m.media),
            unread: true
          })
        )
      }
      this.registry.ingest(items)
    }
  }

  private async onMessage(m: Api.Message): Promise<void> {
    try {
      const chat = await m.getChat()
      if (isBroadcast(chat) || !m.chatId) return
      const chatId = m.chatId.toString()
      const input = await m.getInputChat()
      if (input && typeof input === 'object') this.peers.set(chatId, input as Api.TypeInputPeer)
      const sender = await m.getSender()
      this.registry.ingest([
        telegramToItem({
          accountId: this.accountId,
          chatId,
          messageId: m.id,
          chatTitle: m.isPrivate ? entityName(sender ?? chat) : entityName(chat),
          senderName: entityName(sender),
          out: Boolean(m.out),
          text: m.message ?? '',
          date: m.date,
          hasMedia: Boolean(m.media),
          unread: true
        })
      ])
    } catch (err) {
      console.error('telegram: failed to handle message', err)
    }
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
