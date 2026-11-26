import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/main/agent/memory/store'
import { SkillLibrary } from '../src/main/agent/skills'
import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { chat, runAssistant, sdkTools, validateImages, type AgentStep, type RunStats } from '../src/main/agent/core/agent_loop'
import type { ToolContext } from '../src/main/agent/tools/index'

describe('chat', () => {
  it('persists both turns and continues the same conversation with its history', async () => {
    const db = new Db(':memory:')
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'Không có tin gấp.' } }] }))
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }

    const first = await chat(null, 'Tin nào gấp?', ctx)
    expect(first.reply).toBe('Không có tin gấp.')
    expect(db.listConversations()).toMatchObject([{ id: first.conversationId, title: 'Tin nào gấp?' }])

    await chat(first.conversationId, 'Còn mail thì sao?', ctx)
    expect(db.getChat(first.conversationId).map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    const sent = (create.mock.calls[1] as unknown as [{ messages: { role: string }[] }])[0].messages
    expect(sent.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
  })

  it('runs tool calls through the existing tools and reports each step', async () => {
    const db = new Db(':memory:')
    db.addChatMessage(db.createConversation('Lịch').id, 'user', 'Mai họp lúc 9h')
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_memory', arguments: '{"query":"hop"}' } }]
            }
          }
        ]
      })
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Có lịch họp lúc 9h.' } }] })
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const steps: AgentStep[] = []

    const reply = await runAssistant([{ role: 'user', content: 'Có họp không?' }], ctx, { onStep: (s) => steps.push(s) })

    expect(reply).toBe('Có lịch họp lúc 9h.')
    expect(steps).toEqual([{ tool: 'search_memory', args: { query: 'hop' }, result: expect.stringContaining('Mai họp lúc 9h') }])
    const second = (create.mock.calls[1] as unknown as [{ messages: { role: string; content: unknown }[] }])[0].messages
    expect(JSON.stringify(second.at(-1))).toContain('Mai họp lúc 9h')
  })

  it('streams each model call, marks where it starts, and keeps the steps with the stored reply', async () => {
    const db = new Db(':memory:')
    const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({
      id: 'r',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'm',
      choices: [{ index: 0, delta, finish_reason: finish }]
    })
    async function* stream(chunks: unknown[]): AsyncGenerator<unknown> {
      yield* chunks
    }
    const create = vi
      .fn()
      .mockResolvedValueOnce(
        stream([
          chunk({ role: 'assistant', content: 'Để tôi xem.' }),
          chunk({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'search_memory', arguments: '{"query":"hop"}' } }] }),
          chunk({}, 'tool_calls')
        ])
      )
      .mockResolvedValueOnce(stream([chunk({ role: 'assistant', content: '## Lịch\n\n' }), chunk({ content: '- **9h** họp' }), chunk({}, 'stop')]))
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const events: [string, boolean][] = []

    const { conversationId, reply } = await chat(null, 'Có họp không?', ctx, { onText: (t, fresh) => events.push([t, fresh]) })

    expect(reply).toBe('## Lịch\n\n- **9h** họp')
    expect(events).toEqual([
      ['', true],
      ['Để tôi xem.', false],
      ['', true],
      ['## Lịch\n\n', false],
      ['- **9h** họp', false]
    ])
    expect(create.mock.calls.every((c) => (c as unknown as [{ stream: boolean }])[0].stream)).toBe(true)
    expect(db.getChat(conversationId)).toMatchObject([
      { role: 'user', content: 'Có họp không?' },
      { role: 'assistant', content: reply, steps: [{ tool: 'search_memory', args: { query: 'hop' } }] }
    ])
    expect(db.getChat(conversationId)[0]).not.toHaveProperty('steps')
  })

  it('stopping a streamed reply keeps it in the conversation as stopped, with what it had written', async () => {
    const db = new Db(':memory:')
    const chunk = (content: string) => ({ id: 'r', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta: { content }, finish_reason: null }] })
    async function* slow(): AsyncGenerator<unknown> {
      for (let i = 0; i < 50; i++) {
        yield chunk(`đoạn ${i} `)
        await new Promise((r) => setTimeout(r, 5))
      }
    }
    const create = vi.fn().mockResolvedValue(slow())
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const stop = new AbortController()
    let deltas = 0

    await expect(
      chat(null, 'Viết dài', ctx, { signal: stop.signal, onText: (t) => t && ++deltas === 3 && stop.abort() })
    ).rejects.toThrow(/abort/i)
    const [conv] = db.listConversations()
    const [, stopped] = db.getChat(conv.id)
    expect(stopped).toMatchObject({ role: 'assistant', stopped: true, content: 'đoạn 0 đoạn 1 đoạn 2 ' })
    expect(db.getChat(conv.id)[0]).not.toHaveProperty('stopped')
  })

  it('leaves a reply stopped before any text out of the next request', async () => {
    const db = new Db(':memory:')
    const c = db.createConversation('Thời tiết')
    db.addChatMessage(c.id, 'user', 'thời tiết hà nội', 1)
    db.addChatMessage(c.id, 'assistant', '', 2, { stopped: true })
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'Trời nắng.' } }] }))
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    await chat(c.id, 'hỏi lại nhé', ctx)
    const sent = (create.mock.calls[0] as unknown as [{ messages: { role: string }[] }])[0].messages
    expect(sent.map((m) => m.role)).toEqual(['system', 'user', 'user'])
  })

  it('sends pasted images with the latest turn only, and the reasoning effort when set', async () => {
    const db = new Db(':memory:')
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'Đó là logo Facebook.' } }] }))
    const ctx: ToolContext = {
      db,
      browser: {} as ToolContext['browser'],
      memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
      skills: new SkillLibrary(null),
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const png = 'data:image/png;base64,iVBORw0KGgo='
    type Req = { messages: { role: string; content: unknown }[]; reasoning_effort?: string }
    const req = (i: number): Req => (create.mock.calls[i] as unknown as [Req])[0]

    const first = await chat(null, '', ctx, {}, [png])
    expect(db.listConversations()[0].title).toBe('Ảnh')
    expect(req(0).messages.at(-1)!.content).toEqual([
      { type: 'text', text: 'Ảnh đính kèm.' },
      { type: 'image_url', image_url: { url: png } }
    ])
    expect(req(0)).not.toHaveProperty('reasoning_effort')

    await chat(first.conversationId, 'Còn màu gì?', ctx, { effort: 'low' })
    const sent = req(1).messages
    expect(JSON.stringify(sent)).not.toContain('image_url')
    expect(JSON.stringify(sent.find((m) => m.role === 'user')!.content)).toContain('[đã đính kèm 1 ảnh]')
    expect(req(1).reasoning_effort).toBe('low')
    expect(db.getChat(first.conversationId)[0]).toMatchObject({ role: 'user', content: '', images: [png] })
  })

  it('accepts only a few small base64 image data URLs', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    expect(validateImages(undefined)).toEqual([])
    expect(validateImages([png, png])).toEqual([png, png])
    expect(() => validateImages([png, png, png, png, png])).toThrow(/Tối đa 4/)
    expect(() => validateImages(['data:image/svg+xml;base64,PHN2Zz4='])).toThrow(/PNG/)
    expect(() => validateImages(['https://evil.example/a.png'])).toThrow(/PNG/)
    expect(() => validateImages('x')).toThrow()
    expect(() => validateImages([`data:image/png;base64,${'A'.repeat(7_000_000)}`])).toThrow(/5 MB/)
  })

  it('exposes the memory, job and browser tools to the agent', () => {
    const names = sdkTools({} as ToolContext).map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['search_memory', 'manage_jobs', 'browser_snapshot', 'browser_click', 'browser_type']))
    expect(names).toHaveLength(new Set(names).size)
    expect(names).not.toContain('send_message')
  })
})

describe('run limits', () => {
  type Req = { messages: { role: string; content: unknown }[]; tool_choice?: unknown; stream?: boolean }
  const toolCall = (id: string) => ({
    choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'search_memory', arguments: '{"query":"x"}' } }] } }]
  })
  const ctxWith = (create: unknown): ToolContext => ({
    db: new Db(':memory:'),
    browser: {} as ToolContext['browser'],
    memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
    skills: new SkillLibrary(null),
    llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
  })

  it('answers a repeated identical result with a short note instead of the same output again', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(toolCall('c1'))
      .mockResolvedValueOnce(toolCall('c2'))
      .mockResolvedValueOnce(toolCall('c3'))
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Không có gì.' } }] })
    const steps: AgentStep[] = []

    await runAssistant([{ role: 'user', content: 'Tìm x' }], ctxWith(create), { onStep: (s) => steps.push(s) })

    expect(steps.map((s) => s.result)).toEqual(['Không có kết quả.', expect.stringMatching(/giống hệt.*2 lần/), expect.stringMatching(/3 lần.*Đừng gọi lại/)])
    const last = (create.mock.calls[3] as unknown as [Req])[0].messages.at(-1)
    expect(JSON.stringify(last)).toContain('Đừng gọi lại')
  })

  for (const streamed of [false, true])
    it(`ends a run out of steps with a wrap-up answer from what it gathered${streamed ? ' (streamed)' : ''}`, async () => {
      async function* once(v: Record<string, unknown>): AsyncGenerator<unknown> {
        const msg = (v.choices as { message: Record<string, unknown> }[])[0].message
        const tc = msg.tool_calls as { id: string; type: string; function: unknown }[] | undefined
        const delta = tc ? { tool_calls: tc.map((c, index) => ({ index, ...c })) } : { role: 'assistant', content: msg.content }
        yield { id: 'r', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: tc ? 'tool_calls' : 'stop' }] }
      }
      const create = vi.fn(async (req: Req) => {
        const v = req.tool_choice === 'none' ? { choices: [{ message: { role: 'assistant', content: 'Đã đọc 1 mục; chưa xong vì hết bước.' } }] } : toolCall(`c${Math.random()}`)
        return req.stream ? once(v) : v
      })
      let stats: RunStats | undefined
      const texts: string[] = []

      const reply = await runAssistant([{ role: 'user', content: 'Đọc hết' }], ctxWith(create), {
        maxTurns: 2,
        onUsage: (s) => (stats = s),
        ...(streamed && { onText: (t: string) => void (t && texts.push(t)) })
      })

      expect(reply).toBe('Đã đọc 1 mục; chưa xong vì hết bước.')
      expect(stats).toMatchObject({ limited: true, requests: 3 })
      const wrap = (create.mock.calls.at(-1) as unknown as [Req])[0]
      expect(wrap.tool_choice).toBe('none')
      expect(JSON.stringify(wrap.messages.at(-1))).toContain('Đã dùng hết 2 bước')
      if (streamed) expect(texts.at(-1)).toBe(reply)
    })

  it('attaches screenshots to their step for the user, never to the model, at most 6 per run', async () => {
    const shot = (id: string) => ({
      choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'browser_screenshot', arguments: '{"service":"fb","ref":3}' } }] } }]
    })
    const create = vi.fn()
    for (let i = 1; i <= 7; i++) create.mockResolvedValueOnce(shot(`c${i}`))
    create.mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Xong (ảnh 1).' } }] })
    let n = 0
    const ctx = ctxWith(create)
    ctx.browser = { screenshot: async () => ({ image: 'data:image/jpeg;base64,AAAA', url: `https://fb.com/posts/${++n}`, text: 'Bài' }) } as unknown as ToolContext['browser']
    const steps: AgentStep[] = []

    await runAssistant([{ role: 'user', content: 'Chụp' }], ctx, { onStep: (s) => steps.push(s) })

    expect(steps.filter((s) => s.evidence).map((s) => s.evidence!.url)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `https://fb.com/posts/${i}`))
    expect(steps[0].result).toBe('Đã đính kèm ảnh 1: https://fb.com/posts/1')
    expect(steps[6].evidence).toBeUndefined()
    expect(steps[6].result).toContain('Đã đủ số ảnh')
    expect(JSON.stringify(create.mock.calls)).not.toContain('data:image')
  })

  it('shows a vision model the page after a browser call, once, and says when the page does not paint', async () => {
    const snap = (id: string) => ({
      choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'browser_snapshot', arguments: '{"service":"fb"}' } }] } }]
    })
    const create = vi
      .fn()
      .mockResolvedValueOnce(snap('c1'))
      .mockResolvedValueOnce(snap('c2'))
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Trang trống.' } }] })
    const ctx = ctxWith(create)
    ctx.llm.vision = true
    const view = vi.fn().mockResolvedValueOnce({ image: 'data:image/jpeg;base64,V1', thumb: 'data:image/jpeg;base64,T1' }).mockResolvedValueOnce(null)
    ctx.browser = { snapshot: async () => 'Trang fb', view } as unknown as ToolContext['browser']
    const steps: AgentStep[] = []

    await runAssistant([{ role: 'user', content: 'Xem fb' }], ctx, { onStep: (s) => steps.push(s) })

    const sent = (i: number): string => JSON.stringify((create.mock.calls[i] as unknown as [Req])[0].messages)
    expect(sent(1)).toContain('base64,V1')
    expect(sent(2)).not.toContain('data:image') // only the latest picture, and only with the next request
    expect(sent(2)).toContain('Không chụp được màn hình')
    expect(steps.map((s) => s.view)).toEqual(['data:image/jpeg;base64,T1', undefined])
  })

  it('takes no pictures of the page for a text-only model', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'browser_snapshot', arguments: '{"service":"fb"}' } }] } }] })
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Xong.' } }] })
    const ctx = ctxWith(create)
    const view = vi.fn()
    ctx.browser = { snapshot: async () => 'Trang fb', view } as unknown as ToolContext['browser']

    await runAssistant([{ role: 'user', content: 'Xem fb' }], ctx)

    expect(view).not.toHaveBeenCalled()
  })

  it('does not take two different searches with the same result for a loop', async () => {
    const search = (id: string, q: string) => ({
      choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'search_memory', arguments: JSON.stringify({ query: q }) } }] } }]
    })
    const create = vi
      .fn()
      .mockResolvedValueOnce(search('c1', 'a'))
      .mockResolvedValueOnce(search('c2', 'b'))
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Không có.' } }] })
    const steps: AgentStep[] = []
    await runAssistant([{ role: 'user', content: 'Tìm' }], ctxWith(create), { onStep: (s) => steps.push(s) })
    expect(steps.map((s) => s.result)).toEqual(['Không có kết quả.', 'Không có kết quả.'])
  })
})
