import { readFileSync, writeFileSync } from 'node:fs'
import { runAssistant, type AgentStep, type RunStats } from '../core/agent_loop'
import { TOOLS, type ToolContext } from '../tools/index'
import type { SkillStep } from '../browser/control'

/**
 * Dev benchmark, started with UBOX_BENCH=<config.json>: runs each task with and without skills on the real
 * webviews and writes every run's cost to `<config>.result.json`. Modes are interleaved so page drift hits both.
 */
interface BenchConfig {
  tasks: { id: string; prompt: string }[]
  repeat?: number
  /** Approve every write without asking; only for a benchmark whose writes the person running it chose on purpose */
  approveWrites?: boolean
  /** Run before every run so each starts from the same clean page, e.g. no draft left by the previous one (not counted) */
  reset?: { service: string; recipe: string; steps: SkillStep[] }
}

interface BenchRun {
  task: string
  mode: 'no-skill' | 'skill'
  rep: number
  stats?: RunStats
  steps: string[]
  reply?: string
  error?: string
}

const NO_SKILL_TOOLS = Object.keys(TOOLS).filter((t) => t !== 'skill_run')

export async function runBench(path: string, ctx: ToolContext): Promise<void> {
  const cfg = JSON.parse(readFileSync(path, 'utf8')) as BenchConfig
  const out = path.replace(/\.json$/, '') + '.result.json'
  const runs: BenchRun[] = []
  const session = `bench-${new Date().toISOString()}` // one Langfuse session per benchmark
  for (let rep = 1; rep <= (cfg.repeat ?? 1); rep++)
    for (const task of cfg.tasks)
      for (const mode of ['no-skill', 'skill'] as const) {
        if (cfg.reset) {
          const { service, recipe, steps } = cfg.reset
          console.log('[bench] reset:', (await ctx.browser.runSteps(service, recipe, steps, {}, () => undefined)).slice(0, 120))
        }
        const r: BenchRun = { task: task.id, mode, rep, steps: [] }
        try {
          r.reply = await runAssistant([{ role: 'user', content: task.prompt }], ctx, {
            tools: mode === 'skill' ? undefined : NO_SKILL_TOOLS,
            approve: cfg.approveWrites ? async () => ({ allow: true }) : undefined,
            trace: { workflow: 'Ubox bench', sessionId: session, tags: ['bench', mode, task.id], metadata: { task: task.id, mode, rep: String(rep) } },
            onStep: (s: AgentStep) => r.steps.push(`${s.tool} ${JSON.stringify(s.args).slice(0, 120)}`),
            onUsage: (s) => (r.stats = s)
          })
        } catch (err) {
          r.error = err instanceof Error ? err.message : String(err)
        }
        runs.push(r)
        writeFileSync(out, JSON.stringify(runs, null, 2))
        console.log(`[bench] ${task.id} ${mode} #${rep}: ${JSON.stringify(r.stats)} ${r.error ?? ''}`)
      }
}
