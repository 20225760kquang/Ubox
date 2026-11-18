import { describe, expect, it } from 'vitest'
import { buildClassifyPrompt, parseClassification } from '../src/main/ai/classify'
import { chatModelIds, extractJson } from '../src/main/ai/client'
import type { Item } from '../src/main/connectors/types'
import { newItem } from './helpers'

const items: Item[] = [newItem(), newItem()].map((i) => ({ ...i, priority: null, priorityReason: null, needsReply: false }))

describe('classification parsing', () => {
  it('maps numbered refs back to ids', () => {
    const reply = '```json\n{"results":[{"ref":"2","priority":"urgent","needs_reply":true,"reason":"Sếp hỏi gấp"},{"ref":"1","priority":"noise","reason":"quảng cáo"}]}\n```'
    expect(parseClassification(reply, items)).toEqual([
      { id: items[1].id, priority: 'urgent', needsReply: true, reason: 'Sếp hỏi gấp' },
      { id: items[0].id, priority: 'noise', needsReply: false, reason: 'quảng cáo' }
    ])
  })

  it('drops unknown refs and priorities', () => {
    const reply = '{"results":[{"ref":"9","priority":"urgent"},{"ref":"1","priority":"later"}]}'
    expect(parseClassification(reply, items)).toEqual([])
  })

  it('needs_reply priority implies needsReply', () => {
    const [r] = parseClassification('{"results":[{"ref":"1","priority":"needs_reply"}]}', items)
    expect(r.needsReply).toBe(true)
  })

  it('numbers items in the prompt', () => {
    expect(buildClassifyPrompt(items).split('\n')[1]).toMatch(/^\[2\] /)
  })

  it('rejects replies without JSON', () => {
    expect(() => extractJson('xin lỗi, tôi không biết')).toThrow()
  })
})

describe('chatModelIds', () => {
  it('keeps chat models, and every model when the provider does not say the type', () => {
    expect(chatModelIds([{ id: 'z/chat', type: 'chat' }, { id: 'BAAI/bge', type: 'embedding' }, { id: 'a/img', type: 'image' }, { id: 'b/chat', type: 'chat' }])).toEqual(['b/chat', 'z/chat'])
    expect(chatModelIds([{ id: 'openai/gpt-4o-mini' }, { id: 'anthropic/claude' }])).toEqual(['anthropic/claude', 'openai/gpt-4o-mini'])
    expect(chatModelIds([{ id: 'zai-org/GLM' }, { id: 'Qwen/Q' }, { id: 'meta-llama/L' }])).toEqual(['meta-llama/L', 'Qwen/Q', 'zai-org/GLM'])
  })
})
