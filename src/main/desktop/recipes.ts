import { t } from './i18n'
import type { Source } from './connectors/types'

/** A platform the user can add as a webview service. No Node imports: the renderer uses this too. */
export interface Recipe {
  id: Source
  name: string
  url: string
  category: 'social' | 'email' | 'message' | 'custom'
  /** Brand colour for the fallback icon before the site's favicon loads */
  color: string
}

export const RECIPES: Recipe[] = [
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/', category: 'social', color: '#1877f2' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/', category: 'social', color: '#e1306c' },
  { id: 'threads', name: 'Threads', url: 'https://www.threads.com/', category: 'social', color: '#171717' },
  { id: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/', category: 'social', color: '#0a66c2' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/', category: 'email', color: '#ea4335' },
  { id: 'outlook', name: 'Outlook', url: 'https://outlook.live.com/mail/', category: 'email', color: '#0078d4' },
  { id: 'zalo', name: 'Zalo', url: 'https://chat.zalo.me/', category: 'message', color: '#0068ff' },
  { id: 'messenger', name: 'Messenger', url: 'https://www.facebook.com/messages/', category: 'message', color: '#a334fa' },
  { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/a/', category: 'message', color: '#229ed9' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/app', category: 'message', color: '#5865f2' },
  { id: 'teams', name: 'Teams', url: 'https://teams.microsoft.com/', category: 'message', color: '#5059c9' },
  { id: 'slack', name: 'Slack', url: 'https://app.slack.com/client', category: 'message', color: '#4a154b' },
  // Any https:// site the user adds; its address lives on the service
  { id: 'custom', name: 'Web app', url: '', category: 'custom', color: '#64748b' }
]

export const recipeOf = (id: Source): Recipe => RECIPES.find((r) => r.id === id)!

export const CATEGORY_LABEL: Record<Recipe['category'], string> = {
  social: 'Mạng xã hội',
  email: 'Email',
  message: 'Nhắn tin',
  custom: 'Khác'
}

/** A user-added instance of a recipe; several instances of one recipe = several accounts. */
export interface Service {
  id: string
  recipe: Source
  name: string
  /** null = the recipe's URL (set e.g. outlook.office.com for a work account) */
  url: string | null
  /** null = shown in every workspace */
  workspaceId: string | null
  position: number
  enabled: boolean
  options: ServiceOptions
}

export interface ServiceOptions {
  notifications: boolean
  sound: boolean
  /** May be hibernated automatically after inactivity */
  autoHibernate: boolean
  /** Custom icon as a data: URL; empty = the platform logo */
  icon: string
  /** The account's picture chosen by the user (data: URL); wins over avatarAuto */
  avatar: string
  /** The account's picture read from the signed-in page; refreshed by the app */
  avatarAuto: string
  spellcheck: boolean
  /** http://, https://, socks4:// or socks5://host:port; empty = system proxy */
  proxy: string
  /** Empty = the app's default Chrome user agent */
  userAgent: string
}

export const DEFAULT_SERVICE_OPTIONS: ServiceOptions = { notifications: true, sound: true, autoHibernate: true, icon: '', avatar: '', avatarAuto: '', spellcheck: true, proxy: '', userAgent: '' }

export type ServicePatch = Partial<Pick<Service, 'name' | 'url' | 'workspaceId' | 'enabled'>> & { options?: Partial<ServiceOptions> }

/** A web app the user added by URL, kept under "Others" so more accounts of it can be added later. */
export interface CustomApp {
  id: string
  name: string
  url: string
  /** data: URL; empty = first letter of the name */
  icon: string
}

export interface Workspace {
  id: string
  name: string
  /** data: URL; empty = first letter of the name */
  icon: string
  position: number
}

export const MAX_ICON_CHARS = 300_000

/** Validates option values arriving from the renderer before they are stored. */
export function checkOptions(o: Partial<ServiceOptions>): void {
  // No SVG: it can carry scripts
  for (const img of [o.icon, o.avatar, o.avatarAuto])
    if (img && (img.length > MAX_ICON_CHARS || !/^data:image\/(png|jpeg|webp|gif);base64,[\w+/=]+$/.test(img)))
      throw new Error(t('Icon phải là ảnh PNG, JPEG, WebP hoặc GIF dưới 200 KB'))
  if (o.proxy && !/^(https?|socks[45]):\/\/[^\s/@:]+:\d{1,5}$/.test(o.proxy))
    throw new Error(t('Proxy phải có dạng http://host:port hoặc socks5://host:port'))
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (o.userAgent && (o.userAgent.length > 512 || /[\x00-\x1f\x7f]/.test(o.userAgent))) throw new Error(t('User agent không hợp lệ'))
}

/** New order after dragging `id` onto `target`: it takes the target's place. */
export function moveTo(ids: string[], id: string, target: string): string[] {
  const to = ids.indexOf(target)
  if (to < 0 || !ids.includes(id)) return ids
  const next = ids.filter((x) => x !== id)
  next.splice(to, 0, id)
  return next
}

export const serviceUrl = (s: Pick<Service, 'recipe' | 'url'>): string => s.url ?? recipeOf(s.recipe).url

export function isHttpsUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && Boolean(u.hostname)
  } catch {
    return false
  }
}

/** shortcut: common two-part suffixes only, not the full public suffix list; add `psl` if a.github.io-style hosts matter. */
function siteOf(hostname: string): string {
  if (/^[\d.]+$/.test(hostname) || hostname.includes(':')) return hostname
  const parts = hostname.split('.')
  const twoPart = parts.length > 2 && parts.at(-1)!.length === 2 && /^(com|co|net|org|edu|gov|ac)$/.test(parts.at(-2)!)
  return parts.slice(twoPart ? -3 : -2).join('.')
}

/** True when both URLs belong to the same registrable domain, e.g. mail.google.com and accounts.google.com. */
export function sameSite(a: string, b: string): boolean {
  try {
    return siteOf(new URL(a).hostname) === siteOf(new URL(b).hostname)
  } catch {
    return false
  }
}

export const partitionFor = (serviceId: string): string => `persist:service-${serviceId}`

export interface Provider {
  id: string
  name: string
  baseUrl: string
  /** Shown but not selectable until integrated */
  available: boolean
  /** Picked when the user switches to this provider; model ids differ between providers */
  defaultModel: string
  /** A self-hosted endpoint: the user gives the base URL (settings.llmBaseUrl), the key is optional, no cost is counted */
  custom?: boolean
}

export const PROVIDERS: Provider[] = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', available: true, defaultModel: 'openai/gpt-4o-mini' },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    available: true,
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo'
  },
  { id: 'openai-compatible', name: 'OpenAI-compatible (self-hosted)', baseUrl: '', available: true, defaultModel: '', custom: true },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', available: false, defaultModel: 'gpt-4o-mini' },
  { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', available: false, defaultModel: 'claude-sonnet-4-5' },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    available: false,
    defaultModel: 'gemini-2.5-flash'
  }
]
