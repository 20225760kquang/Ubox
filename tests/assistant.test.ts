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

  it('exposes every inbox and browser tool to the agent', () => {
    const names = sdkTools({} as ToolContext).map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['search_items', 'send_message', 'browser_snapshot', 'browser_click', 'browser_type']))
    expect(names).toHaveLength(new Set(names).size)
  })
})
