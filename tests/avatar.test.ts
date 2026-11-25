import { describe, expect, it } from 'vitest'
import type { Session } from 'electron'
import { AVATAR_SELECTORS, avatarDataUrl, avatarScript } from '../src/main/desktop/connectors/avatar'
import { checkOptions, MAX_ICON_CHARS } from '../src/main/desktop/recipes'

const session = (type: string, body: Uint8Array<ArrayBuffer>, ok = true): Session =>
  ({ fetch: async () => new Response(body, { status: ok ? 200 : 404, headers: { 'content-type': type } }) }) as unknown as Session

describe('account avatar', () => {
  it('downloads the picture into a data URL, only for raster images that fit', async () => {
    expect(await avatarDataUrl(session('image/jpeg', new Uint8Array([1, 2, 3])), 'https://x/a.jpg')).toBe('data:image/jpeg;base64,AQID')
    expect(await avatarDataUrl(session('image/svg+xml', new Uint8Array([1])), 'https://x/a.svg')).toBeNull()
    expect(await avatarDataUrl(session('image/png', new Uint8Array(MAX_ICON_CHARS)), 'https://x/big.png')).toBeNull()
    expect(await avatarDataUrl(session('image/png', new Uint8Array([1]), false), 'https://x/404.png')).toBeNull()
    expect(await avatarDataUrl(session('', new Uint8Array()), 'data:image/png;base64,AA==')).toBe('data:image/png;base64,AA==')
    expect(await avatarDataUrl(session('', new Uint8Array()), 'data:text/html;base64,AA==')).toBeNull()
  })

  it('embeds only the table selectors in the page script, which parses', () => {
    const js = avatarScript(AVATAR_SELECTORS.gmail!)
    expect(js).toContain('accounts.google.com/SignOutOptions')
    expect(() => new Function(`return ${js}`)).not.toThrow()
  })

  it('rejects a picture that is not a small raster data URL', () => {
    expect(() => checkOptions({ avatar: 'data:image/svg+xml;base64,AA==' })).toThrow()
    expect(() => checkOptions({ avatarAuto: 'https://evil/x.png' })).toThrow()
    expect(() => checkOptions({ avatar: 'data:image/png;base64,AA==' })).not.toThrow()
  })
})
