import { describe, expect, it } from 'vitest'
import { cronPrompt, render, reviewPrompt, systemPrompt, TITLE_PROMPT } from '../src/main/agent/instructions/build'

const input = {
  skills: '- facebook-use (dịch vụ facebook): Thao tác Facebook',
  memory: { text: 'Facebook 2 là tài khoản phụ', usage: '27/2200' },
  user: { text: '', usage: '0/1375' },
  now: new Date('2026-11-25T08:00:00')
}

describe('prompt templates', () => {
  it('fills every placeholder of the four prompts', () => {
    for (const p of [systemPrompt(input), cronPrompt(), reviewPrompt(), TITLE_PROMPT]) expect(p).not.toMatch(/\{\{\w+\}\}/)
    expect(() => render('Xin chào {{name}}', {})).toThrow(/thiếu giá trị/)
  })

  it('puts the skill index and both memory files in the system prompt, and what changes each run last', () => {
    const p = systemPrompt(input)
    expect(p).toContain('- facebook-use (dịch vụ facebook): Thao tác Facebook')
    expect(p).toContain('### MEMORY.md (27/2200)\nFacebook 2 là tài khoản phụ')
    expect(p).toContain('### USER.md (0/1375)\n(trống)')
    expect(p).not.toContain('<!--')
    expect(p.trimEnd().split('\n').at(-1)).toMatch(/^Thời điểm hiện tại:/)
  })

  it('leaves the Skill section out when skills are off (benchmark baseline)', () => {
    const p = systemPrompt({ ...input, skills: null })
    expect(p).not.toContain('## Skill')
    expect(p).toContain('## Bộ nhớ')
  })
})
