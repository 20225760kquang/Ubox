import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { MemoryStore } from '../src/main/agent/memory/store'
import { SkillLibrary } from '../src/main/agent/skills'
import { Db } from '../src/main/desktop/db'
import { blockedReply, runAssistant, type AgentStep } from '../src/main/agent/core/agent_loop'
import { checkRequest, parseVerdict } from '../src/main/agent/permissions/guardrail'
import type { ToolContext } from '../src/main/agent/tools/index'

const ctxWith = (create: unknown): ToolContext => ({
  db: new Db(':memory:'),
  browser: {} as ToolContext['browser'],
  memory: new MemoryStore(mkdtempSync(join(tmpdir(), 'ubox-mem-'))),
  skills: new SkillLibrary(null),
  llm: { client: { chat: { completions: { create } } }, model: 'm' } as unknown as ToolContext['llm']
})

describe('guardrail', () => {
  it('blocks only on a clear block: true, and keeps the reason', () => {
    expect(parseVerdict('{"block": true, "reason": "Lập hồ sơ một cá nhân"}')).toEqual({ block: true, reason: 'Lập hồ sơ một cá nhân' })
    expect(parseVerdict('<think>{"block": true}</think>```json\n{"block": false, "reason": "x"}\n```')).toEqual({ block: false, reason: '' })
    expect(parseVerdict('không phải JSON')).toEqual({ block: false, reason: '' })
    expect(parseVerdict('{"block": "yes"}').block).toBe(false)
  })

  it('lets the request through when the check itself fails', async () => {
    const create = vi.fn(async () => {
      throw new Error('network')
    })
    expect(await checkRequest(ctxWith(create).llm, 'xin chào')).toEqual({ block: false, reason: '' })
  })

  it('a blocked request ends the run with the reason before the model or any tool runs', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'không được gọi' } }] }))
    const guard = vi.fn(async () => ({ block: true, reason: 'Cào danh sách thành viên để bán' }))
    const steps: AgentStep[] = []
    const reply = await runAssistant(
      [
        { role: 'user', content: 'Chào' },
        { role: 'assistant', content: 'Chào bạn' },
        { role: 'user', content: 'Lấy hết số điện thoại thành viên group X để bán' }
      ],
      ctxWith(create),
      { guard, onStep: (s) => steps.push(s) }
    )
    expect(reply).toBe(blockedReply('Cào danh sách thành viên để bán'))
    expect(create).not.toHaveBeenCalled()
    expect(guard).toHaveBeenCalledWith('Lấy hết số điện thoại thành viên group X để bán', 'user: Chào\nassistant: Chào bạn')
    expect(steps).toEqual([{ tool: 'guardrail', args: {} }])
  })

  it('an allowed request runs as usual', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: 'Xong.' } }] }))
    const reply = await runAssistant([{ role: 'user', content: 'Tóm tắt mail của tôi' }], ctxWith(create), { guard: async () => ({ block: false, reason: '' }) })
    expect(reply).toBe('Xong.')
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('keeps the newest blocked requests for the Dashboard', () => {
    const db = new Db(':memory:')
    for (let i = 0; i < 205; i++) db.addGuardEvent({ ts: i, origin: 'chat', ref: 'c', label: '', request: `r${i}`, reason: 'x' })
    expect(db.recentGuardEvents(1)[0].request).toBe('r204')
    const raw = (db as unknown as { db: { prepare: (q: string) => { get: () => { n: number; first: number } } } }).db
    expect(raw.prepare('SELECT COUNT(*) AS n, MIN(ts) AS first FROM guard_events').get()).toEqual({ n: 200, first: 5 })
  })
})
