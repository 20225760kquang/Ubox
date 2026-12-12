import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { SettingsStore } from '../src/main/desktop/settings'
import { MemoryStore } from '../src/main/agent/memory'
import { SkillLibrary } from '../src/main/agent/skills'
import { Approvals } from '../src/main/agent/permissions/approvals'
import { createAgentRuntime, type RuntimeDeps } from '../src/main/agent/runtime'

const usage = { prompt_tokens: 10, completion_tokens: 5 }

function setup(create: (...a: unknown[]) => Promise<unknown>) {
  const db = new Db(':memory:')
  const settings = new SettingsStore(db, { encrypt: async (p) => p, decrypt: async (s) => s })
  // Self-hosted: no price lookup over the network, so no cost is counted
  settings.update({ llmProvider: 'openai-compatible', llmModel: 'm' })
  const emit = vi.fn()
  const runtime = createAgentRuntime({
    db,
    settings,
    webviews: {} as RuntimeDeps['webviews'],
    browser: {} as RuntimeDeps['browser'],
    memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
    skills: new SkillLibrary(null),
    approvals: new Approvals(() => {}),
    jobs: {} as RuntimeDeps['jobs'],
    llm: () => ({ client: { chat: { completions: { create } } }, model: 'm' }) as unknown as ReturnType<RuntimeDeps['llm']>,
    emit
  })
  return { db, runtime, emit }
}

describe('agent runtime', () => {
  it('records a blocked request and what the check cost', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '{"block": true, "reason": "Spam"}' } }], usage }))
    const { db, runtime } = setup(create)
    expect(await runtime.guard('cron-form', null, 'Job A')('gửi 1000 tin rác')).toEqual({ block: true, reason: 'Spam' })
    expect(db.recentGuardEvents()).toMatchObject([{ origin: 'cron-form', label: 'Job A', request: 'gửi 1000 tin rác', reason: 'Spam' }])
    await vi.waitFor(() => expect(db.recentUsage()).toMatchObject([{ kind: 'guard', inputTokens: 10, outputTokens: 5, costUsd: null }]))
  })

  it('runs an app chat turn: new conversation, generated title, usage of the turn', async () => {
    const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({ id: 'r', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })
    async function* stream(): AsyncGenerator<unknown> {
      yield chunk({ role: 'assistant', content: 'Có họp lúc 9h.' })
      yield chunk({}, 'stop')
    }
    // The answer streams; the policy check and the title are plain requests
    const create = vi.fn(async (body: { stream?: boolean; messages: { content: string }[] }) => {
      if (body.stream) return stream()
      const guard = String(body.messages[0]?.content ?? '').includes('"block"')
      return { choices: [{ message: { content: guard ? '{"block": false}' : 'Lịch họp' } }], usage }
    })
    const { db, runtime, emit } = setup(create as never)
    const turn = await runtime.chat(null, 'Có họp không?', [], { signal: new AbortController().signal, onStep: () => {}, onText: () => {} })
    expect(turn.reply).toBe('Có họp lúc 9h.')
    expect(emit).toHaveBeenCalledWith('chat:started', { conversationId: turn.conversationId, channel: undefined })
    expect(db.getChat(turn.conversationId).map((m) => m.role)).toEqual(['user', 'assistant'])
    await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('chat:titled', { conversationId: turn.conversationId, title: 'Lịch họp' }))
    await vi.waitFor(() => expect(db.recentUsage().map((r) => r.kind)).toEqual(expect.arrayContaining(['chat', 'title', 'guard'])))
    runtime.releaseChat(turn.conversationId, 0)
  })
})
