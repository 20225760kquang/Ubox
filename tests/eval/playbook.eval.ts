/**
 * Measures the learning loop on a labelled set (plan step 14): the same production filter is run with only the topic,
 * then with the playbook the reviewer derives from the user's feedback notes. Calls the real LLM from .env.
 * Run: pnpm eval
 */
import { readFileSync, writeFileSync } from 'node:fs'
import OpenAI from 'openai'
import { it } from 'vitest'
import { buildFilterPrompt, FILTER_SYSTEM, parseFilter } from '../../src/main/agent/filter'
import { buildReviewPrompt, parseReview, REVIEW_SYSTEM } from '../../src/main/agent/learning'
import { PROVIDERS } from '../../src/main/recipes'

const RUNS = Number(process.env.EVAL_RUNS ?? 3)
const BATCH = 16 // production sends at most 20 new posts per run

interface Data {
  /** Fixed so deadlines in the set keep their meaning */
  today: string
  topic: string
  task: string
  posts: { label: boolean; text: string }[]
  feedback: { verdict: 1 | -1; note: string }[]
}

it('playbook learned from feedback improves the topic filter', { timeout: 15 * 60_000 }, async () => {
  try {
    process.loadEnvFile()
  } catch {
    // keys may come from the environment
  }
  const provider = PROVIDERS.find((p) => p.id === (process.env.EVAL_PROVIDER ?? 'together'))!
  const model = process.env.EVAL_MODEL ?? process.env.TOGETHER_DEFAULT_MODEL ?? provider.defaultModel
  const client = new OpenAI({ baseURL: provider.baseUrl, apiKey: process.env[`${provider.id.toUpperCase()}_API_KEY`] })
  const ask = async (system: string, user: string): Promise<string> =>
    (await client.chat.completions.create({ model, temperature: 0, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }))
      .choices[0]?.message?.content ?? ''
  const data = JSON.parse(readFileSync(new URL('./scholarship-group.json', import.meta.url), 'utf8')) as Data

  const keptBy = async (playbook: string): Promise<Set<number>> => {
    const kept = new Set<number>()
    for (let start = 0; start < data.posts.length; start += BATCH) {
      const batch = data.posts.slice(start, start + BATCH).map((p) => p.text)
      const { keep } = parseFilter(await ask(FILTER_SYSTEM, buildFilterPrompt({ topic: data.topic, playbook, posts: batch, today: new Date(data.today) })), batch.length)
      keep.forEach((i) => kept.add(start + i))
    }
    return kept
  }
  const score = (kept: Set<number>) => {
    let tp = 0, fp = 0, fn = 0, tn = 0
    data.posts.forEach((p, i) => (kept.has(i) ? (p.label ? tp++ : fp++) : p.label ? fn++ : tn++))
    const precision = tp / Math.max(tp + fp, 1)
    const recall = tp / Math.max(tp + fn, 1)
    return { tp, fp, fn, tn, precision, recall, f1: (2 * precision * recall) / Math.max(precision + recall, 1e-9), accuracy: (tp + tn) / data.posts.length }
  }
  const mean = (rows: ReturnType<typeof score>[], k: keyof ReturnType<typeof score>): number => rows.reduce((a, r) => a + r[k], 0) / rows.length

  const feedback = data.feedback.map((f) => ({ ...f, at: Date.now() }))
  const review = parseReview(await ask(REVIEW_SYSTEM, buildReviewPrompt(data.task, '', feedback)))
  if (!review.playbook) throw new Error(`Reviewer proposed nothing: ${review.reason}`)

  const before: ReturnType<typeof score>[] = []
  const after: ReturnType<typeof score>[] = []
  for (let r = 0; r < RUNS; r++) {
    before.push(score(await keptBy('')))
    after.push(score(await keptBy(review.playbook)))
  }
  const summary = {
    model,
    runs: RUNS,
    posts: data.posts.length,
    positives: data.posts.filter((p) => p.label).length,
    playbook: review.playbook,
    reason: review.reason,
    before: Object.fromEntries((['precision', 'recall', 'f1', 'accuracy'] as const).map((k) => [k, +mean(before, k).toFixed(3)])),
    after: Object.fromEntries((['precision', 'recall', 'f1', 'accuracy'] as const).map((k) => [k, +mean(after, k).toFixed(3)])),
    perRun: { before, after }
  }
  writeFileSync(new URL('./last-result.json', import.meta.url), JSON.stringify(summary, null, 1) + '\n')
  console.log(JSON.stringify({ ...summary, perRun: undefined }, null, 1))
})
