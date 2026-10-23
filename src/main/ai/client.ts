import OpenAI from 'openai'
import type { SettingsStore } from '../settings'
import { makeFetch } from '../net'

export interface Llm {
  client: OpenAI
  model: string
}

/** Builds an OpenAI-compatible client from current settings (aigw/LiteLLM, OpenAI, local servers…). */
export function createLlm(settings: SettingsStore): Llm {
  const s = settings.get()
  if (!s.llmBaseUrl || !s.llmModel) throw new Error('Chưa cấu hình LLM (base URL và model) trong Cài đặt')
  const client = new OpenAI({
    baseURL: s.llmBaseUrl,
    // Local servers often need no key, but the SDK requires a value
    apiKey: settings.getSecret('llmApiKey') || 'not-needed',
    fetch: makeFetch(s.httpProxy),
    timeout: 60_000,
    maxRetries: 2
  })
  return { client, model: s.llmModel }
}

/** Pulls the first JSON object out of a model reply that may be wrapped in prose or code fences. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Phản hồi của model không chứa JSON')
  return JSON.parse(text.slice(start, end + 1))
}
