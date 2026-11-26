import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import * as agents from '@openai/agents'
import { addTraceProcessor, BatchTraceProcessor, getGlobalTraceProvider, setTraceProcessors, setTracingDisabled } from '@openai/agents'
import { context } from '@opentelemetry/api'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { isDefaultExportSpan, LangfuseSpanProcessor } from '@langfuse/otel'
import { OpenAIAgentsInstrumentation } from '@arizeai/openinference-instrumentation-openai-agents'
import { setMetadata, setSession, setTags } from '@arizeai/openinference-core'

/**
 * Dev-only tracing of the Agents SDK, off unless asked for through the environment, since traces hold the user's
 * messages and page content:
 * - LANGFUSE_PUBLIC_KEY + LANGFUSE_SECRET_KEY + LANGFUSE_BASE_URL: SDK spans become OpenInference spans
 *   (OpenTelemetry) sent to a self-hosted Langfuse.
 * - UBOX_TRACE_DIR: every SDK trace and span appended as one JSON line to `<dir>/YYYY-MM-DD.jsonl`.
 * The SDK's default exporter, which uploads to OpenAI, is never used. Returns what was turned on.
 */
let otel: NodeTracerProvider | null = null

export function enableTracing(env: NodeJS.ProcessEnv = process.env): string[] {
  const on: string[] = []
  if (env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY && env.LANGFUSE_BASE_URL) {
    otel = new NodeTracerProvider({
      // OpenInference stores each input message as attributes; past OTel's default of 128 per span the rest,
      // token usage included, is dropped, so long runs showed no usage in Langfuse
      spanLimits: { attributeCountLimit: 20_000 },
      spanProcessors: [
        new LangfuseSpanProcessor({
          publicKey: env.LANGFUSE_PUBLIC_KEY,
          secretKey: env.LANGFUSE_SECRET_KEY,
          baseUrl: env.LANGFUSE_BASE_URL,
          // The default filter keeps scopes starting with "openinference", which this package's npm-scoped name does not
          shouldExportSpan: ({ otelSpan }) =>
            otelSpan.instrumentationScope.name.startsWith('@arizeai/openinference') || isDefaultExportSpan(otelSpan)
        })
      ]
    })
    otel.register() // the async context manager that carries `traced()` attributes into the SDK's spans
    // Exclusive: replaces every SDK processor, including the default OpenAI exporter
    new OpenAIAgentsInstrumentation({ tracerProvider: otel }).manuallyInstrument(agents, { exclusiveProcessor: true })
    on.push('langfuse')
  } else setTraceProcessors([])
  if (env.UBOX_TRACE_DIR) {
    const dir = env.UBOX_TRACE_DIR
    mkdirSync(dir, { recursive: true })
    addTraceProcessor(
      new BatchTraceProcessor({
        async export(items) {
          const file = join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`)
          const lines = items.map((it) => it.toJSON()).filter(Boolean)
          if (lines.length) appendFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
        }
      })
    )
    on.push('jsonl')
  }
  if (on.length) setTracingDisabled(false)
  return on
}

/** How a run shows up in Langfuse: one session per conversation, plus who started it. */
export interface TraceInfo {
  /** The conversation id, so its turns group into one Langfuse session */
  sessionId?: string
  tags?: string[]
  metadata?: Record<string, string>
}

/** Runs `fn` with the trace info in the OpenTelemetry context, where the OpenInference tracer reads it for every span. */
export function traced<T>(info: TraceInfo | undefined, fn: () => Promise<T>): Promise<T> {
  if (!info || !otel) return fn()
  let ctx = context.active()
  if (info.sessionId) ctx = setSession(ctx, { sessionId: info.sessionId })
  if (info.tags?.length) ctx = setTags(ctx, info.tags)
  if (info.metadata) ctx = setMetadata(ctx, info.metadata)
  return context.with(ctx, fn)
}

/** Writes out spans still queued, e.g. before the app quits. */
export async function flushTraces(): Promise<void> {
  await getGlobalTraceProvider().forceFlush()
  await otel?.forceFlush()
}
