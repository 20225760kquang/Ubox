import { z } from 'zod'
import type OpenAI from 'openai'
import type { ToolContext, ToolDef } from './define'
import { BROWSER_TOOLS } from './browser'
import { CRON_TOOLS } from './cron'
import { MEMORY_TOOLS } from './memory'
import { SKILL_TOOLS } from './skills'

export type { ToolContext } from './define'

/** Every tool the agent has; each run picks a subset (chat: all, cron: all but manage_jobs, review: the writing tools). */
export const TOOLS = { ...MEMORY_TOOLS, ...CRON_TOOLS, ...BROWSER_TOOLS, ...SKILL_TOOLS }

export type ToolName = keyof typeof TOOLS

/**
 * Tools of a scheduled run: everything but managing jobs, so a job cannot reschedule itself. No screenshots either:
 * reports go out as text. shortcut: cron reports cite links only; send screenshots once deliveries carry images.
 */
export const CRON_RUN_TOOLS: ToolName[] = (Object.keys(TOOLS) as ToolName[]).filter((n) => n !== 'manage_jobs' && n !== 'browser_screenshot')

/** Tools of the background review: it can only write memory and skills. */
export const REVIEW_TOOLS: ToolName[] = ['memory', 'skill_view', 'skill_manage']

export function toolSpecs(): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return Object.entries(TOOLS).map(([name, t]) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>
    return { type: 'function', function: { name, description: t.description, parameters } }
  })
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<string> {
  const t = TOOLS[name as ToolName] as ToolDef<z.ZodType> | undefined
  if (!t) return `Tool không tồn tại: ${name}`
  let parsed: unknown
  try {
    parsed = JSON.parse(rawArgs || '{}')
  } catch {
    return 'Tham số không phải JSON hợp lệ.'
  }
  const args = t.schema.safeParse(parsed)
  if (!args.success) return `Tham số không hợp lệ: ${args.error.message}`
  try {
    return await t.run(args.data, ctx)
  } catch (err) {
    return `Lỗi: ${err instanceof Error ? err.message : String(err)}`
  }
}
