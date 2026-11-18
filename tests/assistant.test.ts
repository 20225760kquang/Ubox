import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/db'
import { Registry } from '../src/main/connectors/registry'
import { PendingStore } from '../src/main/ai/pending'
import { chat, runAssistant, sdkTools, type AgentStep } from '../src/main/ai/assistant'
import type { ToolContext } from '../src/main/ai/tools'
import { newItem } from './helpers'

describe('chat', () => {
  it('persists both turns and continues the same conversation with its history', async () => {
    const db = new Db(':memory:')
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'Không có tin gấp.' } }] }))
    const ctx: ToolContext = {
      db,
      registry: new Registry(db),
      pending: new PendingStore(),
      browser: {} as ToolContext['browser'],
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
    db.insertItems([newItem({ text: 'Mai họp lúc 9h' })])
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_items', arguments: '{"query":"hop"}' } }]
            }
          }
        ]
      })
      .mockResolvedValueOnce({ choices: [{ message: { role: 'assistant', content: 'Có lịch họp lúc 9h.' } }] })
    const ctx: ToolContext = {
      db,
      registry: new Registry(db),
      pending: new PendingStore(),
      browser: {} as ToolContext['browser'],
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const steps: AgentStep[] = []

    const reply = await runAssistant([{ role: 'user', content: 'Có họp không?' }], ctx, { onStep: (s) => steps.push(s) })

    expect(reply).toBe('Có lịch họp lúc 9h.')
    expect(steps).toEqual([{ tool: 'search_items', args: { query: 'hop' } }])
    const second = (create.mock.calls[1] as unknown as [{ messages: { role: string; content: unknown }[] }])[0].messages
    expect(JSON.stringify(second.at(-1))).toContain('Mai họp lúc 9h')
  })

  it('streams each model call, marks where it starts, and keeps the steps with the stored reply', async () => {
    const db = new Db(':memory:')
    db.insertItems([newItem({ text: 'Mai họp lúc 9h' })])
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
          chunk({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'search_items', arguments: '{"query":"hop"}' } }] }),
          chunk({}, 'tool_calls')
        ])
      )
      .mockResolvedValueOnce(stream([chunk({ role: 'assistant', content: '## Lịch\n\n' }), chunk({ content: '- **9h** họp' }), chunk({}, 'stop')]))
    const ctx: ToolContext = {
      db,
      registry: new Registry(db),
      pending: new PendingStore(),
      browser: {} as ToolContext['browser'],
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
      { role: 'assistant', content: reply, steps: [{ tool: 'search_items', args: { query: 'hop' } }] }
    ])
    expect(db.getChat(conversationId)[0]).not.toHaveProperty('steps')
  })

  it('stopping a streamed reply stores nothing for it', async () => {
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
      registry: new Registry(db),
      pending: new PendingStore(),
      browser: {} as ToolContext['browser'],
      llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
    }
    const stop = new AbortController()
    let deltas = 0

    await expect(
      chat(null, 'Viết dài', ctx, { signal: stop.signal, onText: (t) => t && ++deltas === 3 && stop.abort() })
    ).rejects.toThrow(/abort/i)
    const [conv] = db.listConversations()
    expect(db.getChat(conv.id).map((m) => m.role)).toEqual(['user'])
  })

  it('exposes every inbox and browser tool to the agent', () => {
    const names = sdkTools({} as ToolContext).map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['search_items', 'send_message', 'browser_snapshot', 'browser_click', 'browser_type']))
    expect(names).toHaveLength(new Set(names).size)
  })
})
