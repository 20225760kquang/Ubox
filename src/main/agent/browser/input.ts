/** A key press as CDP `Input.dispatchKeyEvent` takes it */
export interface KeyEvent {
  key: string
  code: string
  windowsVirtualKeyCode: number
  /** Alt=1, Ctrl=2, Meta=4, Shift=8 */
  modifiers: number
  /** What the key types; absent for keys that type nothing or carry a shortcut modifier */
  text?: string
}

const NAMED: Record<string, [code: string, keyCode: number, text?: string]> = {
  Enter: ['Enter', 13, '\r'],
  Escape: ['Escape', 27],
  Tab: ['Tab', 9],
  Backspace: ['Backspace', 8],
  Delete: ['Delete', 46],
  ArrowDown: ['ArrowDown', 40],
  ArrowUp: ['ArrowUp', 38],
  ArrowLeft: ['ArrowLeft', 37],
  ArrowRight: ['ArrowRight', 39],
  PageDown: ['PageDown', 34],
  PageUp: ['PageUp', 33],
  Home: ['Home', 36],
  End: ['End', 35],
  Space: ['Space', 32, ' ']
}
const MODIFIERS: Record<string, number> = { alt: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 }

/** "Enter", "Control+Enter", "Shift+Tab", "a": the names the model and skills use. Null for a key it cannot press. */
export function parseKey(combo: string): KeyEvent | null {
  const parts = combo.trim().split('+')
  const name = parts.pop() ?? ''
  let modifiers = 0
  for (const m of parts) {
    const bit = MODIFIERS[m.trim().toLowerCase()]
    if (!bit) return null
    modifiers |= bit
  }
  const named = Object.keys(NAMED).find((k) => k.toLowerCase() === name.toLowerCase() || (k === 'Escape' && name.toLowerCase() === 'esc'))
  const shortcut = (modifiers & (1 | 2 | 4)) !== 0
  if (named) {
    const [code, keyCode, text] = NAMED[named]
    return { key: named === 'Space' ? ' ' : named, code, windowsVirtualKeyCode: keyCode, modifiers, ...(text && !shortcut && { text }) }
  }
  if (name.length !== 1) return null
  const upper = name.toUpperCase()
  const letter = /[A-Z]/.test(upper)
  const digit = /[0-9]/.test(name)
  return {
    key: name,
    code: letter ? `Key${upper}` : digit ? `Digit${name}` : '',
    windowsVirtualKeyCode: letter || digit ? upper.charCodeAt(0) : 0,
    modifiers,
    ...(!shortcut && { text: name })
  }
}
