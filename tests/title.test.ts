import { describe, expect, it, vi } from 'vitest'
import { cleanTitle, generateTitle } from '../src/main/agent/core/build_session_title'
import type { Llm } from '../src/main/agent/core/llm'

const llm = (create: (...a: unknown[]) => unknown): Llm => ({ client: { chat: { completions: { create } } }, model: 'chat-model' }) as unknown as Llm

describe('cleanTitle', () => {
  it('reduces a reply to one short title', () => {
    expect(cleanTitle('Tiêu đề: "Lịch họp tuần."')).toBe('Lịch họp tuần')
    expect(cleanTitle('**Kế hoạch ôn thi**')).toBe('Kế hoạch ôn thi')
    expect(cleanTitle('# Theo dõi bài Facebook\nGiải thích thêm…')).toBe('Theo dõi bài Facebook')
    expect(cleanTitle('<think>người dùng chào</think>\nLời chào')).toBe('Lời chào')
    expect(cleanTitle('Title: Hermes serve')).toBe('Hermes serve')
    expect(cleanTitle('  \n ')).toBe('')
    expect(cleanTitle('16')).toBe('')
    expect(cleanTitle('= 16.')).toBe('')
    const long = cleanTitle('Một tiêu đề rất dài '.repeat(10))
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('generateTitle', () => {
  it('asks the given model briefly and cleans the answer', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '"Tóm tắt tin chưa đọc."' } }] }))
    expect(await generateTitle(llm(create), 'title-model', 'tóm tắt giúp mình tin chưa đọc hôm nay', 1)).toBe('Tóm tắt tin chưa đọc')
    const [req, opts] = create.mock.calls[0] as unknown as [{ model: string; reasoning_effort: string; messages: { content: string }[] }, { signal: AbortSignal }]
    expect(req).toMatchObject({ model: 'title-model', reasoning_effort: 'low' })
    expect(req.messages[1].content).toContain('[kèm 1 ảnh]')
    expect(opts.signal).toBeInstanceOf(AbortSignal)
  })

  it('keeps the temporary title when the request fails', async () => {
    expect(await generateTitle(llm(async () => Promise.reject(new Error('timeout'))), 'm', 'hi')).toBe('')
    expect(await generateTitle(llm(async () => ({ choices: [] })), 'm', 'hi')).toBe('')
  })
})
