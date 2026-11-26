import { describe, expect, it } from 'vitest'
import { cleanUrl, findNode, fitLines, renderAx, type AxNode } from '../src/main/agent/browser/ax'
import { parseKey } from '../src/main/agent/browser/input'

/** A tiny accessibility tree: [role, name, backend id, children, extra] */
type Spec = [string, string, number | undefined, Spec[]?, Partial<AxNode>?]
function tree(root: Spec): AxNode[] {
  const out: AxNode[] = []
  let next = 1
  const add = ([role, name, id, kids = [], extra = {}]: Spec): string => {
    const nodeId = String(next++)
    const node: AxNode = { nodeId, role: { value: role }, name: { value: name }, backendDOMNodeId: id, ...extra }
    out.push(node)
    node.childIds = kids.map(add)
    return nodeId
  }
  add(root)
  return out
}
const focusable = { properties: [{ name: 'focusable', value: { value: true } }] }
const link = (url: string): Partial<AxNode> => ({ properties: [{ name: 'focusable', value: { value: true } }, { name: 'url', value: { value: url } }] })

describe('accessibility snapshot', () => {
  it('lists posts inside a focusable scroll region, each with its own link (Threads)', () => {
    // The old DOM snapshot let the region "Column body" swallow everything inside it: 23 refs, no post
    const nodes = tree([
      'RootWebArea', '', 1, [
        ['region', 'Column body', 2, [
          ['link', 'lqg.0707', 3, [], link('https://www.threads.com/@lqg.0707')],
          ['link', '11/17/26', 4, [['StaticText', '11/17/26', 5]], link('https://www.threads.com/@lqg.0707/post/Df16ljLnzVp')],
          ['StaticText', 'sao mn đánh giá 1 sao thầy Tạ Hải Tùng nhiều vậy', 6]
        ], focusable]
      ]
    ])
    const out = renderAx(nodes).lines.map((l) => l.text)
    expect(out).toContain('[4] link "11/17/26" → https://www.threads.com/@lqg.0707/post/Df16ljLnzVp')
    expect(out).toContain('[6] sao mn đánh giá 1 sao thầy Tạ Hải Tùng nhiều vậy')
    expect(out.join('\n')).not.toContain('[5]') // the link's own text is not repeated
  })

  it('shows click-handler-only rows as text with ids and leaves the page behind a modal out (Facebook audience)', () => {
    // Rows are <div role=none tabindex=-1> with onclick: no role, so the old selector list skipped 4 of 7 options
    const nodes = tree([
      'RootWebArea', '', 1, [
        // Chrome marks the whole aria-hidden subtree ignored
        ['generic', '', 2, [['link', 'Bạn bè', 3, [], { ...link('https://www.facebook.com/friends/'), ignored: true }]], { ignored: true }],
        ['dialog', 'Đối tượng của bài viết', 10, [
          ['generic', '', 11, [['StaticText', 'Công khai', 12], ['StaticText', 'Bất kỳ ai ở trên hoặc ngoài Facebook', 13]], focusable],
          ['generic', '', 14, [['StaticText', 'Bạn bè', 15]], focusable],
          ['generic', '', 16, [['StaticText', 'Chỉ mình tôi', 17]], focusable],
          ['button', 'Xong', 18]
        ]]
      ]
    ])
    const out = renderAx(nodes).lines.map((l) => l.text)
    expect(out).toEqual([
      '[10] --- dialog "Đối tượng của bài viết" ---',
      '[12] Công khai Bất kỳ ai ở trên hoặc ngoài Facebook',
      '[15] Bạn bè',
      '[17] Chỉ mình tôi',
      '[18] button "Xong"'
    ])
  })

  it('finds what a skill step names inside the open dialog before the page (no "Bạn bè" nav link)', () => {
    const nodes = tree([
      'RootWebArea', '', 1, [
        ['link', 'Bạn bè', 3, [], link('https://www.facebook.com/friends/')],
        ['dialog', '', 10, [['generic', '', 14, [['StaticText', 'Bạn bè', 15]]], ['button', 'Xong', 18]]]
      ]
    ])
    expect(findNode(nodes, undefined, ['Bạn bè*'])).toBe(15)
    expect(findNode(nodes, 'link', ['Bạn bè'])).toBe(3)
    expect(findNode(nodes, 'button', ['Xong', 'Done'])).toBe(18)
    expect(findNode(nodes, 'dialog', ['*'])).toBe(10) // a nameless dialog still matches "*"
    expect(findNode(nodes, undefined, ['Chỉ mình tôi*'])).toBeUndefined()
  })

  it('shows states and values, and marks lines that are new since the last look', () => {
    const before = renderAx(tree(['RootWebArea', '', 1, [['button', 'Đăng', 2]]])).seen
    const nodes = tree([
      'RootWebArea', '', 1, [
        ['button', 'Đăng', 2, [], { properties: [{ name: 'disabled', value: { value: true } }] }],
        ['textbox', 'Bạn đang nghĩ gì?', 3, [], { value: { value: 'Hello world' } }],
        ['radio', 'Chỉ mình tôi', 4, [], { properties: [{ name: 'checked', value: { value: 'true' } }] }]
      ]
    ])
    expect(renderAx(nodes, before).lines.map((l) => l.text)).toEqual([
      '[2] button "Đăng" disabled',
      '*[3] textbox "Bạn đang nghĩ gì?" = "Hello world"',
      '*[4] radio "Chỉ mình tôi" checked'
    ])
  })

  it('gives each click-handler row its own line, even when the browser ignores the row (Zalo conversations)', () => {
    const nodes = tree([
      'RootWebArea', '', 1, [
        ['grid', 'grid', 2, [
          ['generic', '', 3, [['StaticText', 'Zalo', 4], ['StaticText', '3 giờ', 5]], { ignored: true }],
          ['generic', '', 6, [['StaticText', 'Báo Mới', 7], ['StaticText', '4 giờ', 8]], { ignored: true }]
        ]]
      ]
    ])
    expect(renderAx(nodes).lines.map((l) => l.text)).toEqual(['[4] Zalo 3 giờ Báo Mới 4 giờ'])
    expect(renderAx(nodes, undefined, new Set([3, 6])).lines.map((l) => l.text)).toEqual(['[4] Zalo 3 giờ', '[7] Báo Mới 4 giờ'])
  })

  it('does not repeat a label printed just before its control', () => {
    const nodes = tree(['RootWebArea', '', 1, [['StaticText', 'Chỉ mình tôi', 2], ['radio', 'Chỉ mình tôi', 3], ['StaticText', 'Xong', 4]]])
    expect(renderAx(nodes).lines.map((l) => l.text)).toEqual(['[3] radio "Chỉ mình tôi"', '[4] Xong'])
  })

  it('gives text with no node of its own the id of its row', () => {
    const nodes = tree(['RootWebArea', '', 1, [['generic', '', 3, [['StaticText', 'Gia sư KV Hai Bà Trưng', undefined]], { ignored: true }]]])
    expect(renderAx(nodes, undefined, new Set([3])).lines.map((l) => l.text)).toEqual(['[3] Gia sư KV Hai Bà Trưng'])
  })

  it('drops the invisible characters Facebook pads text with', () => {
    const nodes = tree(['RootWebArea', '', 1, [['StaticText', 'S͏o͏o​n', 2]]])
    expect(renderAx(nodes).lines[0].text).toBe('[2] Soon')
  })

  it('keeps the top of the page and what is on screen when the page is too long, saying where the rest went', () => {
    const lines = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, text: `[${i + 1}] dòng ${i + 1}`.padEnd(40, '.') }))
    const out = fitLines(lines, 60, 1000)
    expect(out[0]).toContain('[1] dòng 1')
    expect(out.some((l) => l.startsWith('… ') && l.includes('phía trên'))).toBe(true)
    expect(out).toContain(lines[60].text)
    expect(out.at(-1)).toMatch(/dòng phía dưới đã lược/)
    expect(out.join('\n').length).toBeLessThan(1100)
    expect(fitLines(lines.slice(0, 3), 0, 1000)).toEqual(lines.slice(0, 3).map((l) => l.text))
  })

  it('cites links without tracking parameters', () => {
    expect(cleanUrl('https://www.facebook.com/groups/1/posts/2/?__cft__[0]=AZX&__tn__=%2CO%2CP-R#?eef')).toBe('https://www.facebook.com/groups/1/posts/2/')
    expect(cleanUrl('https://mail.google.com/mail/u/0/#inbox/FMfcg')).toBe('https://mail.google.com/mail/u/0/#inbox/FMfcg')
    expect(cleanUrl('javascript:void(0)')).toBe('')
  })
})

describe('keys', () => {
  it('turns the key names the model uses into protocol key events', () => {
    expect(parseKey('Enter')).toEqual({ key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 0, text: '\r' })
    // Ctrl+Enter sends on Facebook and Teams: a shortcut types no text
    expect(parseKey('Control+Enter')).toEqual({ key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 })
    expect(parseKey('esc')?.key).toBe('Escape')
    expect(parseKey('Shift+Tab')?.modifiers).toBe(8)
    expect(parseKey('a')).toEqual({ key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 0, text: 'a' })
    expect(parseKey('Hyper+x')).toBeNull()
    expect(parseKey('F13')).toBeNull()
  })
})
