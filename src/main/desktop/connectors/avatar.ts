import type { Session } from 'electron'
import type { Source } from '../../../shared/recipes'
import { MAX_ICON_CHARS } from '../../../shared/recipes'

/**
 * Where each platform shows the signed-in account's picture, tried in order; the last match of a selector wins
 * (the account button sits at the end of the top bar). Best effort: when a site changes its markup nothing matches
 * and the service simply shows no avatar. Web apps added by URL have none.
 */
export const AVATAR_SELECTORS: Partial<Record<Source, string[]>> = {
  facebook: ['[role="banner"] svg image'],
  messenger: ['[role="banner"] svg image', '[role="navigation"] svg image'],
  instagram: ['[role="navigation"] img[alt]', 'nav img[alt]'],
  threads: ['[role="navigation"] img', 'nav img'],
  linkedin: ['img.global-nav__me-photo', '.global-nav__me img'],
  gmail: ['a[href*="accounts.google.com/SignOutOptions"] img', 'header a[aria-label*="@"] img'],
  outlook: ['#O365_MainLink_MePhoto img', 'button#mectrl_main_trigger img'],
  teams: ['button[data-tid="me-control-avatar-trigger"] img', '#idna-me-control-avatar-trigger img'],
  discord: ['section[aria-label="User area"] img', 'section[class*="panels"] img[class*="avatar"]'],
  slack: ['button[data-qa="user-button"] img'],
  zalo: ['#main-tab img.a-child', '#main-tab .zavatar img', '.nav__tabs__zalo img']
}

/** Runs in the page: the picture's address, or null. Only selectors from the table above are embedded. */
export function avatarScript(selectors: string[]): string {
  return `(() => {
    for (const sel of ${JSON.stringify(selectors)}) {
      const all = document.querySelectorAll(sel)
      const el = all[all.length - 1]
      if (!el) continue
      const src = el instanceof HTMLImageElement ? el.currentSrc || el.src : el.href?.baseVal || el.getAttribute('href') || ''
      if (/^(https:|data:image\\/)/.test(src)) return src
    }
    return null
  })()`
}

const TYPES = /^image\/(png|jpeg|webp|gif)$/

/** Downloads the picture with the service's own cookies and returns it as a small data: URL, or null. */
export async function avatarDataUrl(ses: Session, src: string): Promise<string | null> {
  if (src.startsWith('data:')) return /^data:image\/(png|jpeg|webp|gif);base64,[\w+/=]+$/.test(src) && src.length <= MAX_ICON_CHARS ? src : null
  const res = await ses.fetch(src, { signal: AbortSignal.timeout(10_000) })
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
  if (!res.ok || !TYPES.test(type)) return null
  const bytes = Buffer.from(await res.arrayBuffer())
  const url = `data:${type};base64,${bytes.toString('base64')}`
  return url.length <= MAX_ICON_CHARS ? url : null
}
