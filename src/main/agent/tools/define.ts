import { z } from 'zod'
import type { Db, Delivery } from '../../desktop/db'
import type { Llm } from '../core/llm'
import type { BrowserControl } from '../browser/control'
import type { Scheduler } from '../cron/scheduler'
import type { MemoryStore } from '../memory/store'
import type { SkillLibrary } from '../skills'

export interface ToolContext {
  db: Db
  llm: Llm
  browser: BrowserControl
  memory: MemoryStore
  skills: SkillLibrary
  /** Only in the user's chat: cron runs never manage jobs */
  jobs?: Scheduler
  /** Where this chat happens; new jobs report back here (Hermes' "origin") */
  origin?: Delivery
  /** Skills read with skill_view during this run: skill_manage only changes what was just read (Hermes' read-before-write) */
  viewedSkills?: Set<string>
  /** Hands a screenshot to the chat as evidence for this call; returns its number, or 0 when the run has enough */
  attach?: (evidence: Evidence) => number
}

/** A screenshot shown under the reply so the user can check it, with the link it came from */
export interface Evidence {
  image: string
  url: string
}

export interface ToolDef<S extends z.ZodType> {
  description: string
  schema: S
  run(args: z.infer<S>, ctx: ToolContext): Promise<string> | string
}

export const tool = <S extends z.ZodType>(d: ToolDef<S>): ToolDef<S> => d

export const service = z.string().describe('id của dịch vụ (từ browser_list_services) hoặc tên dịch vụ')
export const ref = z.number().int().min(1).describe('số [id] của dòng trong snapshot gần nhất')
