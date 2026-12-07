import type { Llm } from './llm'
import { TITLE_PROMPT } from '../instructions/build'

const MAX_TITLE = 60
const TIMEOUT_MS = 15_000

/** The model's reply reduced to a sidebar title, or '' when nothing usable is left. */
export function cleanTitle(reply: string): string {
  const line =
    reply
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  const t = line
    .replace(/^(tiêu đề|title)\s*:\s*/i, '')
    .replace(/^[#>*_\-\s]+/, '')
    .replace(/["'“”‘’`*_]/g, '')
    .replace(/[.。:;!,\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  // A bare number or symbol is the model answering the message instead of naming it
  if (!/\p{L}/u.test(t)) return ''
  return t.length > MAX_TITLE ? `${t.slice(0, MAX_TITLE - 1).trimEnd()}…` : t
}

/**
 * Names a new conversation with one small request that runs beside the answer, so it never slows the chat.
 * Any failure or a slow model leaves the temporary title in place ('' returned).
 */
export async function generateTitle(
  llm: Llm,
  model: string,
  firstMessage: string,
  imageCount = 0,
  /** The request's token counts, for the Dashboard */
  onUsage?: (u: { inputTokens: number; cachedTokens: number; outputTokens: number; ms: number }) => void
): Promise<string> {
  const started = Date.now()
  const text = firstMessage.trim().slice(0, 2000) + (imageCount ? `\n[kèm ${imageCount} ảnh]` : '')
  try {
    const res = await llm.client.chat.completions.create(
      {
        model,
        temperature: 0,
        // Reasoning models spend tokens thinking before the title; low effort and some headroom keep it short
        max_tokens: 400,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: TITLE_PROMPT },
          { role: 'user', content: `<<<\n${text}\n>>>\nTiêu đề:` }
        ]
      },
      { signal: AbortSignal.timeout(TIMEOUT_MS), maxRetries: 0 }
    )
    const u = res.usage
    if (u)
      onUsage?.({
        inputTokens: u.prompt_tokens,
        cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
        outputTokens: u.completion_tokens,
        ms: Date.now() - started
      })
    return cleanTitle(res.choices[0]?.message?.content ?? '')
  } catch {
    return ''
  }
}
