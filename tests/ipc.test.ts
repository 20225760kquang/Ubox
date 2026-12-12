import { describe, expect, it } from 'vitest'
import { events, router, send } from '../src/main/ipc/trpc'

describe('ipc events', () => {
  it('streams pushed events in order and ends quietly when unsubscribed', async () => {
    // electron-trpc aborts this signal when the window unsubscribes or closes
    const stop = new AbortController()
    const stream = await router({ events }).createCaller({}, { signal: stop.signal }).events()
    const got: unknown[] = []
    const reading = (async () => {
      for await (const m of stream) got.push(m)
    })()
    await new Promise((r) => setTimeout(r, 10)) // let the subscription attach before sending
    send('jobs:changed')
    send('service:crashed', 's1', 'oom')
    await new Promise((r) => setTimeout(r, 10))
    stop.abort()
    await reading // resolves without throwing
    expect(got).toEqual([
      { channel: 'jobs:changed', args: [] },
      { channel: 'service:crashed', args: ['s1', 'oom'] }
    ])
  })
})
