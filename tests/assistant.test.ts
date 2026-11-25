import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/main/agent/memory/store'
import { SkillLibrary } from '../src/main/agent/skills'
import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { chat, runAssistant, sdkTools, validateImages, type AgentStep } from '../src/main/agent/core/agent_loop'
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
