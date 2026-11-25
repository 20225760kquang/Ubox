import { describe, expect, it } from 'vitest'
import { parseSkills, SKILLS, skillsPrompt } from '../src/main/agent/skills'

describe('skills', () => {
  it('loads bundled skills with valid action steps and their read scripts', () => {
    const fb = SKILLS.find((s) => s.name === 'facebook-use')
    expect(fb?.recipe).toBe('facebook')
    const actions = Object.keys(fb!.files).filter((f) => f.endsWith('.json'))
    expect(actions).toEqual(expect.arrayContaining(['actions/read_notifications.json', 'actions/create_post.json']))
    for (const a of actions) {
      const steps = JSON.parse(fb!.files[a]) as Record<string, unknown>[]
      for (const st of steps) if ('read' in st) expect(fb!.files[`actions/${st.read}`]).toMatch(/^[\s\S]*async \(args\) =>/)
    }
    expect(skillsPrompt()).toContain('create_post')
  })

  it('rejects a skill whose name differs from its folder', () => {
    expect(() => parseSkills({ './bundled/a/SKILL.md': '---\nname: b\nrecipe: facebook\n---\nx' })).toThrow()
    expect(parseSkills({ './bundled/a/notes.md': 'x' })).toEqual([])
  })
})
