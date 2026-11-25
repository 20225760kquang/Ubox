import { describe, expect, it, vi } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { Learning, replay } from '../src/main/agent/learning/review'
import type { ChatTurn } from '../src/main/agent/core/agent_loop'

function setup(every?: number) {
  const db = new Db(':memory:')
  const id = db.createConversation('Gmail').id
  const run = vi.fn(async (_h: ChatTurn[], _s: AbortSignal, _id: string) => 'Đã ghi vào USER.md: thích câu trả lời ngắn.')
  const onDone = vi.fn()
  const learning = new Learning({ db, run, onDone, every })
  const turn = (steps: { tool: string; args: Record<string, unknown>; result?: string }[] = []): void => {
    db.addChatMessage(id, 'user', 'Đọc mail giúp tôi')
    db.addChatMessage(id, 'assistant', 'Có 2 mail chưa đọc.', Date.now(), { steps })
    learning.afterTurn(id)
  }
  return { db, id, run, onDone, learning, turn }
}

describe('background review', () => {
  it('reviews after ten user turns, with the conversation and the review prompt last', async () => {
    const t = setup()
    for (let i = 0; i < 9; i++) t.turn()
    expect(t.run).not.toHaveBeenCalled()
    t.turn()
    await vi.waitFor(() => expect(t.onDone).toHaveBeenCalledWith(t.id, 'Đã ghi vào USER.md: thích câu trả lời ngắn.'))
    const history = t.run.mock.calls[0][0]
    expect(history.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Xem lại cuộc trò chuyện ở trên') })
    expect(history[0]).toEqual({ role: 'user', content: 'Đọc mail giúp tôi' })
  })

  it('reviews after ten tool calls, and the agent saving on its own restarts that count', async () => {
    const t = setup()
    const browse = Array.from({ length: 6 }, () => ({ tool: 'browser_click', args: { ref: 3 } }))
    t.turn(browse)
    t.turn([...browse.slice(0, 3), { tool: 'skill_manage', args: {} }]) // saved a skill itself: count restarts
    t.turn(browse)
    expect(t.run).not.toHaveBeenCalled()
    t.turn(browse) // 6 + 6 since the agent's own save
    await vi.waitFor(() => expect(t.run).toHaveBeenCalledTimes(1))
  })

  it('a new turn cancels a review still running on that conversation', async () => {
    const t = setup(1)
    t.run.mockImplementation(
      (_h, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    )
    t.turn()
    await vi.waitFor(() => expect(t.run).toHaveBeenCalledTimes(1))
    t.learning.beforeTurn(t.id)
    await new Promise((r) => setTimeout(r, 0))
    expect(t.onDone).not.toHaveBeenCalled()
  })

  it('replays each reply with the log of what its tools did', () => {
    const turns = replay([
      { role: 'user', content: 'Đăng bài', ts: 1 },
      {
        role: 'assistant',
        content: 'Đã đăng.',
        ts: 2,
        steps: [{ tool: 'browser_click', args: { service: 'fb', ref: 28 }, result: 'Đã click [28] button "Đăng".' }]
      },
      { role: 'assistant', content: '', ts: 3, stopped: true }
    ])
    expect(turns).toHaveLength(2)
    expect(turns[1].content).toBe('Đã đăng.\n\n[Các bước đã làm]\n- browser_click {"service":"fb","ref":28} → Đã click [28] button "Đăng".')
  })
})
