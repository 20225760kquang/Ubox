import { createTRPCClient } from '@trpc/client'
import type { inferRouterOutputs } from '@trpc/server'
import { ipcLink } from 'electron-trpc/renderer'
import type { AppRouter } from '../../main/ipc/router'
import type { EventMessage, Events } from '../../main/ipc/trpc'

/** Typed calls into main: `api.services.list.query()`, `api.chat.send.mutate({ … })` */
export const api = createTRPCClient<AppRouter>({ links: [ipcLink()] })

/** What each call returns, for component state: `Outputs['dashboard']['usage']` */
export type Outputs = inferRouterOutputs<AppRouter>

type Listener = (...args: never[]) => void
const listeners = new Map<string, Set<Listener>>()
let stream: { unsubscribe: () => void } | null = null

/** Listens to one event main pushes; returns the function that stops listening. All share one subscription. */
export function onEvent<K extends keyof Events>(channel: K, cb: (...args: Events[K]) => void): () => void {
  stream ??= api.events.subscribe(undefined, {
    onData: (m: EventMessage) => listeners.get(m.channel)?.forEach((l) => (l as (...a: unknown[]) => void)(...m.args)),
    onError: (err) => console.error('[events]', err)
  })
  const set = listeners.get(channel) ?? new Set<Listener>()
  listeners.set(channel, set.add(cb as Listener))
  return () => void set.delete(cb as Listener)
}
