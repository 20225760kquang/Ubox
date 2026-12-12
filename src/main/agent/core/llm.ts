import { t } from '../../../shared/i18n'
import OpenAI from 'openai'
import type { SettingsStore } from '../../desktop/settings'
import { makeFetch } from '../../desktop/net'
import { PROVIDERS, type Provider } from '../../../shared/providers'

export interface Llm {
  client: OpenAI
  model: string
  /** The model reads images: browser calls show it the page as well as the text snapshot */
  vision?: boolean
}

/** A self-hosted base URL as typed (http allowed: it usually runs on localhost or the LAN), without the trailing slash; null if unusable. */
export function normalizeBaseUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (u.username || u.password || u.search || u.hash) return null
    return u.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}

/** Where a provider's API lives: fixed, or the user's own endpoint. */
const baseUrlOf = (provider: Provider, configured: string): string => (provider.custom ? (normalizeBaseUrl(configured) ?? '') : provider.baseUrl)

/** Builds an OpenAI-compatible client for the provider chosen in settings. */
export function createLlm(settings: SettingsStore): Llm {
  const s = settings.get()
  const provider = PROVIDERS.find((p) => p.id === s.llmProvider && p.available)
  if (!provider) throw new Error(t('Nhà cung cấp AI chưa được hỗ trợ; hãy chọn OpenRouter hoặc Together AI trong trang Model của trợ lý'))
  const baseURL = baseUrlOf(provider, s.llmBaseUrl)
  if (!baseURL) throw new Error(t('Chưa nhập base URL của endpoint OpenAI-compatible trong trang Model của trợ lý'))
  // A self-hosted server often has no key; the SDK still needs a non-empty one
  const apiKey = settings.llmKey(provider.id) || (provider.custom ? 'none' : '')
  if (!apiKey || !s.llmModel) throw new Error(t('Chưa nhập API key hoặc model {provider} trong trang Model của trợ lý', { provider: provider.name }))
  const client = new OpenAI({
    baseURL,
    apiKey,
    fetch: makeFetch(s.httpProxy),
    // Local models on modest hardware answer much slower than hosted ones
    timeout: provider.custom ? 180_000 : 60_000,
    maxRetries: 2
  })
  return { client, model: s.llmModel, vision: s.llmVision }
}

/** Pulls the first JSON object out of a model reply that may be wrapped in prose or code fences. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Phản hồi của model không chứa JSON')
  const raw = text.slice(start, end + 1)
  try {
    return JSON.parse(raw)
  } catch {
    return JSON.parse(escapeControlCharsInStrings(raw))
  }
}

/** Models often put raw line breaks inside JSON strings (multi-line reports); JSON requires them escaped. */
function escapeControlCharsInStrings(json: string): string {
  let out = ''
  let inString = false
  for (let i = 0; i < json.length; i++) {
    const c = json[i]
    if (inString && c === '\\') {
      out += c + (json[++i] ?? '')
      continue
    }
    if (c === '"') inString = !inString
    out += inString && c < ' ' ? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}` : c
  }
  return out
}

/**
 * A provider's model catalogue (`/models`). OpenRouter's is public; Together needs the saved key and answers with a
 * bare array instead of `{ data: [...] }`. Used for the model list and for prices.
 */
export async function fetchModels(settings: SettingsStore, providerId: string, baseUrl = settings.get().llmBaseUrl): Promise<Model[]> {
  const provider = PROVIDERS.find((p) => p.id === providerId && p.available)
  if (!provider) return []
  const base = baseUrlOf(provider, baseUrl)
  if (!base) return []
  const key = settings.llmKey(provider.id)
  const res = await makeFetch(settings.get().httpProxy)(`${base}/models`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {}
  })
  if (!res.ok) throw new Error(t('Không tải được danh sách model (HTTP {status})', { status: res.status }))
  const body = (await res.json()) as Model[] | { data?: Model[] }
  return Array.isArray(body) ? body : (body.data ?? [])
}

export const listModels = async (settings: SettingsStore, providerId: string, baseUrl?: string): Promise<string[]> =>
  chatModelIds(await fetchModels(settings, providerId, baseUrl))

export type Model = { id: string; type?: string; pricing?: Record<string, unknown> }

/** Together also lists embedding, image and video models, which fail in chat; providers without `type` list chat models only. */
export function chatModelIds(models: Model[]): string[] {
  return models
    .filter((m) => !m.type || m.type === 'chat')
    .map((m) => m.id)
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })) // zai-org/… next to ZhipuAI/…, not after every capital
}
