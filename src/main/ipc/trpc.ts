import { EventEmitter, on } from 'node:events'
import { initTRPC } from '@trpc/server'
import type { AgentStep } from '../agent/core/agent_loop'
import type { BotStatus } from '../agent/channels/telegram-bot'
import type { Download } from '../desktop/downloads'
import type { AppSettings } from '../desktop/settings'

const tr = initTRPC.create({ isServer: true })
export const router = tr.router
export const procedure = tr.procedure

/** Everything main pushes to the app window, by channel, with the callback's arguments. */
export type Events = {
  'settings:changed': [AppSettings]
  'telegramBot:status': [BotStatus]
  'agent:step': [AgentStep]
  'chat:delta': [{ text: string; fresh: boolean }]
  'chat:started': [{ conversationId: string; channel?: string }]
  /** A turn finished outside this window (the Telegram bot), or a report was posted */
  'chat:updated': [{ conversationId: string }]
  'chat:titled': [{ conversationId: string; title: string }]
  'service:crashed': [id: string, reason: string]
  /** Changed by the app itself, e.g. an account picture read from the page */
  'services:changed': []
  'approvals:changed': []
  'memory:changed': []
  'jobs:changed': []
  'downloads:changed': [Download[]]
  'lock:changed': [locked: boolean]
  command: [name: string]
  navigate: [{ view: string; itemId?: string }]
}
export type EventMessage = { [K in keyof Events]: { channel: K; args: Events[K] } }[keyof Events]

const bus = new EventEmitter()
bus.setMaxListeners(0) // one listener per open subscription; a reloaded window briefly holds two

export const send = <K extends keyof Events>(channel: K, ...args: Events[K]): void => void bus.emit('event', { channel, args })

/** Streams every pushed event until the window unsubscribes or goes away. */
export const events = procedure.subscription(async function* ({ signal }) {
  try {
    for await (const [message] of on(bus, 'event', { signal })) yield message as EventMessage
  } catch (err) {
    if (!signal?.aborted) throw err // an unsubscribe ends the stream with an AbortError
  }
})
