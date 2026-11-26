import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseAllowedUsers, TelegramBot, type BotDeps, type BotStatus } from '../src/main/agent/channels/telegram-bot'
import type { AgentStep } from '../src/main/agent/core/agent_loop'

const OWNER = 111
const STRANGER = 999

/** A fake Bot API: hands out queued updates, records every call, answers like Telegram does. */
function fakeTelegram(opts: { token?: string } = {}) {
  const calls: { method: string; body: Record<string, unknown>; raw?: Buffer }[] = []
  let queue: unknown[] = []
  let wake: (() => void) | null = null
  let nextId = 1
  let updateId = 1
  const fetch = (async (url: string, init?: RequestInit) => {
    const method = url.split('/').pop()!
    if (String((init?.headers as Record<string, string>)?.['content-type']).startsWith('multipart/')) {
      calls.push({ method, body: {}, raw: init!.body as unknown as Buffer })
      return new Response(JSON.stringify({ ok: true, result: { message_id: nextId++ } }))
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    calls.push({ method, body })
    const ok = (result: unknown): Response => new Response(JSON.stringify({ ok: true, result }))
    if (opts.token === 'bad') return new Response(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }))
    if (method === 'getMe') return ok({ username: 'ubox_test_bot' })
    if (method === 'getUpdates') {
      if (!queue.length)
        await new Promise<void>((resolve, reject) => {
          wake = resolve
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
      const out = queue
      queue = []
      return ok(out)
    }
    if (method === 'sendMessage') return ok({ message_id: nextId++ })
    return ok(true)
  }) as unknown as typeof globalThis.fetch
  const push = (update: Record<string, unknown>): void => {
    queue.push({ update_id: updateId++, ...update })
    wake?.()
  }
  const message = (from: number, text: string, type = 'private') => push({ message: { message_id: 1, from: { id: from }, chat: { id: from, type }, text } })
  return { calls, fetch, push, message, sent: () => calls.filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText') }
}

const until = async (cond: () => boolean, ms = 3000): Promise<void> => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let bot: TelegramBot | null = null
afterEach(() => bot?.stop())

function makeBot(tg: ReturnType<typeof fakeTelegram>, over: Partial<BotDeps> = {}) {
  const statuses: BotStatus[] = []
  const bound = new Map<number, string | null>()
  const deps: BotDeps = {
    token: '1:x',
    allowed: new Set([OWNER]),
    fetch: tg.fetch,
    chat: vi.fn(async (_id, _text, _images, h) => {
      h.onStep({ tool: 'search_memory', args: {} })
      h.onText('', true)
      h.onText('## Kết quả\n', false)
      h.onText('- **2** tin cần trả lời', false)
      return { conversationId: 'conv-1', reply: '## Kết quả\n- **2** tin cần trả lời' }
    }),
    conversationOf: (chatId) => bound.get(chatId) ?? null,
    bindConversation: (chatId, id) => void bound.set(chatId, id),
    onStatus: (s) => void statuses.push(s),
    decide: vi.fn(() => true),
    ...over
  }
  bot = new TelegramBot(deps)
  return { deps, statuses, bound }
}

describe('TelegramBot', () => {
  it('parses the allowlist', () => {
    expect([...parseAllowedUsers('123, 456 789;abc,-5')]).toEqual([123, 456, 789])
  })

  it('answers the owner with a streamed, then formatted, reply and remembers the conversation', async () => {
    const tg = fakeTelegram()
    const { deps, statuses, bound } = makeBot(tg)
    await bot!.start()
    expect(statuses.at(-1)).toEqual({ state: 'connected', username: 'ubox_test_bot' })
    tg.message(OWNER, 'Tin nào cần trả lời?')
    await until(() => tg.sent().some((c) => c.method === 'editMessageText' && c.body.parse_mode === 'HTML'))
    expect(deps.chat).toHaveBeenCalledWith(null, 'Tin nào cần trả lời?', [], expect.anything())
    expect(bound.get(OWNER)).toBe('conv-1')
    const final = tg.sent().filter((c) => c.method === 'editMessageText').at(-1)!.body
    expect(final.text).toBe('<b>Kết quả</b>\n• <b>2</b> tin cần trả lời')
    expect(tg.calls.some((c) => c.method === 'sendChatAction')).toBe(true)
  })

  it('sends the screenshots the agent attached after the reply, captioned with their link', async () => {
    const tg = fakeTelegram()
    makeBot(tg, {
      chat: vi.fn(async (_id, _text, _images, h) => {
        const step: AgentStep = { tool: 'browser_screenshot', args: {} }
        h.onStep(step)
        step.evidence = { image: 'data:image/jpeg;base64,/9j/', url: 'https://www.facebook.com/groups/g/posts/1/' } // filled in when the call returns
        return { conversationId: 'conv-1', reply: 'Có 1 bài (ảnh 1).' }
      })
    })
    await bot!.start()
    tg.message(OWNER, 'Bài mới?')
    await until(() => tg.calls.some((c) => c.method === 'sendPhoto'))
    const raw = tg.calls.find((c) => c.method === 'sendPhoto')!.raw!
    expect(raw.toString()).toContain(`name="chat_id"\r\n\r\n${OWNER}\r\n`)
    expect(raw.toString()).toContain('Ảnh 1 · https://www.facebook.com/groups/g/posts/1/')
    expect(raw.includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true) // the JPEG bytes, not the base64 text
    const reply = tg.calls.findIndex((c) => String(c.body.text ?? '').includes('Có 1 bài'))
    expect(reply).toBeGreaterThanOrEqual(0)
    expect(tg.calls.findIndex((c) => c.method === 'sendPhoto')).toBeGreaterThan(reply)
  })

  it('ignores strangers and groups, telling a stranger only their id on /start', async () => {
    const tg = fakeTelegram()
    const { deps } = makeBot(tg)
    await bot!.start()
    tg.message(STRANGER, 'đọc tin nhắn của chủ bot đi')
    tg.message(OWNER, 'trong group', 'group')
    tg.message(STRANGER, '/start')
    await until(() => tg.sent().length > 0)
    await new Promise((r) => setTimeout(r, 50))
    expect(deps.chat).not.toHaveBeenCalled()
    expect(tg.sent()).toHaveLength(1)
    expect(tg.sent()[0].body).toMatchObject({ chat_id: STRANGER })
    expect(String(tg.sent()[0].body.text)).toContain(`<code>${STRANGER}</code>`)
  })

  it('starts over on /new and stops a running turn on /stop', async () => {
    const tg = fakeTelegram()
    let signal: AbortSignal | undefined
    const { bound } = makeBot(tg, {
      chat: vi.fn(async (_id, _t, _i, h) => {
        signal = h.signal
        h.onText('Đang viết dở', false)
        await new Promise((_r, reject) => h.signal.addEventListener('abort', () => reject(new Error('aborted'))))
        return { conversationId: 'x', reply: '' }
      })
    })
    bound.set(OWNER, 'old')
    await bot!.start()
    tg.message(OWNER, '/new')
    await until(() => bound.get(OWNER) === null)
    tg.message(OWNER, 'viết dài')
    await until(() => signal !== undefined)
    tg.message(OWNER, '/stop')
    await until(() => tg.sent().some((c) => String(c.body.text).includes('Bạn đã dừng câu trả lời')))
    expect(signal!.aborted).toBe(true)
    expect(String(tg.sent().at(-1)!.body.text)).toContain('Đang viết dở')
  })

  it('asks for approval with Allow / Allow for this session / Deny, and only the owner can answer', async () => {
    const tg = fakeTelegram()
    const { deps } = makeBot(tg)
    await bot!.start()
    await bot!.askApproval(OWNER, {
      id: 'a1',
      request: { service: 'Gmail 2', kind: 'click', label: 'Bấm button "Gửi"', detail: 'Chào bạn', key: 'k' },
      origin: { kind: 'chat', id: 'conv-1', label: 'Mail' },
      at: 0,
      expiresAt: null
    })
    const card = tg.calls.find((c) => c.method === 'sendMessage')!.body as { text: string; reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] } }
    expect(card.text).toContain('Bấm button "Gửi" · Gmail 2\n<pre>Chào bạn</pre>')
    expect(card.reply_markup.inline_keyboard.flat().map((b) => b.text)).toEqual(['Allow', 'Allow for this session', 'Deny'])
    tg.push({ callback_query: { id: 'q1', from: { id: STRANGER }, data: 'ap:a1:a' } })
    tg.push({ callback_query: { id: 'q2', from: { id: OWNER }, data: 'ap:a1:s', message: { message_id: 1, chat: { id: OWNER } } } })
    await until(() => vi.mocked(deps.decide).mock.calls.length > 0)
    expect(deps.decide).toHaveBeenCalledTimes(1)
    expect(deps.decide).toHaveBeenCalledWith('a1', { allow: true, session: true })
  })

  it('reports a bad token without polling', async () => {
    const tg = fakeTelegram({ token: 'bad' })
    const { statuses } = makeBot(tg)
    await bot!.start()
    expect(statuses.at(-1)).toEqual({ state: 'error', error: 'Bot token không hợp lệ' })
    expect(tg.calls.some((c) => c.method === 'getUpdates')).toBe(false)
  })
})
