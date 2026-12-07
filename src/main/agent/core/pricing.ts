import type { Model } from './llm'

/** USD per token. */
export interface Price {
  input: number
  output: number
  /** Input tokens read from the provider's prompt cache; absent = charged as input */
  cachedInput?: number
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined
}

/**
 * Prices from a provider's `/models` catalogue. OpenRouter gives USD per token as strings
 * (`prompt`, `completion`, `input_cache_read`); Together gives USD per million tokens (`input`, `output`).
 */
export function parsePrices(providerId: string, models: Model[]): Map<string, Price> {
  const out = new Map<string, Price>()
  for (const m of models) {
    const p = m.pricing ?? {}
    const price: Partial<Price> =
      providerId === 'openrouter'
        ? { input: num(p.prompt), output: num(p.completion), cachedInput: num(p.input_cache_read) }
        : providerId === 'together'
          ? { input: (num(p.input) ?? NaN) / 1e6, output: (num(p.output) ?? NaN) / 1e6 }
          : {}
    if (Number.isFinite(price.input) && Number.isFinite(price.output))
      out.set(m.id, { input: price.input!, output: price.output!, ...(price.cachedInput !== undefined && { cachedInput: price.cachedInput }) })
  }
  return out
}

/** What a run cost: cached input at its own price when the provider has one. */
export function costOf(price: Price, t: { inputTokens: number; cachedTokens: number; outputTokens: number }): number {
  const cached = Math.min(t.cachedTokens, t.inputTokens)
  return (t.inputTokens - cached) * price.input + cached * (price.cachedInput ?? price.input) + t.outputTokens * price.output
}

const DAY_MS = 24 * 3_600_000

/**
 * Price lookup with one catalogue download per provider per day. A provider that lists no price for the model
 * (or a self-hosted endpoint) gives null, and the Dashboard shows tokens without a cost.
 */
export class Prices {
  private cache = new Map<string, { at: number; prices: Promise<Map<string, Price>> }>()

  constructor(
    private load: (providerId: string) => Promise<Model[]>,
    private now: () => number = Date.now
  ) {}

  async of(providerId: string, model: string): Promise<Price | null> {
    let hit = this.cache.get(providerId)
    if (!hit || this.now() - hit.at > DAY_MS) {
      const prices = this.load(providerId).then((models) => parsePrices(providerId, models))
      hit = { at: this.now(), prices }
      this.cache.set(providerId, hit)
      prices.catch(() => this.cache.delete(providerId)) // a failed download is retried next time
    }
    return (await hit.prices.catch(() => new Map<string, Price>())).get(model) ?? null
  }
}
