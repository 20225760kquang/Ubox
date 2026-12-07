import type { Llm } from '../core/llm'
import { extractJson } from '../core/llm'
import { guardPrompt } from '../instructions/build'

/** What the policy check said about a request. */
export interface Verdict {
  block: boolean
  /** Why it was blocked, in the user's language; '' when allowed */
  reason: string
}

export interface GuardUsage {
  inputTokens: number
  cachedTokens: number
  outputTokens: number
  ms: number
}

const TIMEOUT_MS = 20_000
const MAX_CHARS = 4000

/** The model's verdict; anything that is not a clear `block: true` lets the request through. */
export function parseVerdict(reply: string): Verdict {
  try {
    const v = extractJson(reply.replace(/<think>[\s\S]*?<\/think>/gi, '')) as { block?: unknown; reason?: unknown }
    const block = v.block === true || v.block === 'true'
    return { block, reason: block ? String(v.reason ?? '').trim().slice(0, 300) : '' }
  } catch {
    return { block: false, reason: '' }
  }
}

/**
 * Checks a request against the misuse policy (guard.md) with one small request before any tool runs.
 * shortcut: fails open (network error, timeout, unreadable reply → allowed) so a flaky provider does not lock the
 * user out of their own accounts; make it fail closed if the policy must hold even when the check cannot run.
 */
export async function checkRequest(llm: Llm, request: string, context = '', onUsage?: (u: GuardUsage) => void): Promise<Verdict> {
  const started = Date.now()
  try {
    const res = await llm.client.chat.completions.create(
      {
        model: llm.model,
        temperature: 0,
        max_tokens: 600,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: guardPrompt() },
          {
            role: 'user',
            content: `${context ? `Ngữ cảnh (các lượt trước):\n<<<\n${context.slice(-MAX_CHARS)}\n>>>\n` : ''}Yêu cầu cần đánh giá:\n<<<\n${request.slice(0, MAX_CHARS)}\n>>>`
          }
        ]
      },
      { signal: AbortSignal.timeout(TIMEOUT_MS), maxRetries: 1 }
    )
    const u = res.usage
    if (u)
      onUsage?.({ inputTokens: u.prompt_tokens, cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0, outputTokens: u.completion_tokens, ms: Date.now() - started })
    return parseVerdict(res.choices[0]?.message?.content ?? '')
  } catch {
    return { block: false, reason: '' }
  }
}
