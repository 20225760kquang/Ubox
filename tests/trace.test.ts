import { describe, expect, it } from 'vitest'
import { enableTracing, traced } from '../src/main/agent/core/trace'

describe('trace', () => {
  it('stays off without the environment, and half a Langfuse config is not enough', async () => {
    expect(enableTracing({})).toEqual([])
    expect(enableTracing({ LANGFUSE_PUBLIC_KEY: 'pk', LANGFUSE_BASE_URL: 'http://localhost:3000' })).toEqual([])
    // With Langfuse off, the trace context is skipped and the run goes through unchanged
    expect(await traced({ sessionId: 's' }, async () => 42)).toBe(42)
  })
})
