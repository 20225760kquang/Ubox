import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Source } from './connectors/types'
import type { ServiceOptions } from './recipes'
import type { Schedule } from '../agent/cron/schedule'
import type { ChatStep, GuardEvent, JobStatus, UsageRow } from './db'

/**
 * Typed view of the tables Db creates. The tables themselves are still created and migrated by the SQL in db.ts
 * (CREATE TABLE IF NOT EXISTS + addColumn): a new column goes in both places, and tests/schema.test.ts fails when
 * they differ. The FTS5 tables (chat_fts, job_runs_fts) are not described here: Drizzle has no virtual tables.
 */

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})

export const customApps = sqliteTable('custom_apps', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  icon: text('icon').notNull().default(''),
  position: integer('position').notNull()
})

export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  icon: text('icon').notNull().default('')
})

export const services = sqliteTable('services', {
  id: text('id').primaryKey(),
  recipe: text('recipe').$type<Source>().notNull(),
  name: text('name').notNull(),
  url: text('url'),
  workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
  position: integer('position').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  /** Only the options that differ from DEFAULT_SERVICE_OPTIONS may be stored */
  options: text('options', { mode: 'json' }).$type<Partial<ServiceOptions>>().notNull().default({})
})

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  updatedAt: integer('updated_at').notNull(),
  titleManual: integer('title_manual', { mode: 'boolean' }).notNull().default(false),
  channel: text('channel')
})

export const chatMessages = sqliteTable('chat_messages', {
  id: integer('id').primaryKey(),
  conversationId: text('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').$type<'user' | 'assistant'>().notNull(),
  content: text('content').notNull(),
  ts: integer('ts').notNull(),
  steps: text('steps', { mode: 'json' }).$type<ChatStep[]>(),
  images: text('images', { mode: 'json' }).$type<string[]>(),
  stopped: integer('stopped', { mode: 'boolean' }).notNull().default(false)
})

export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  schedule: text('schedule', { mode: 'json' }).$type<Schedule>(),
  prompt: text('prompt').notNull().default(''),
  serviceId: text('service_id').references(() => services.id, { onDelete: 'cascade' }),
  url: text('url'),
  topic: text('topic').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  nextRunAt: integer('next_run_at'),
  lastRunAt: integer('last_run_at'),
  lastStatus: text('last_status').$type<JobStatus>(),
  lastError: text('last_error'),
  createdAt: integer('created_at').notNull(),
  // Columns of the old watch/post jobs, kept so old databases still match
  playbook: text('playbook').notNull().default(''),
  proposal: text('proposal'),
  proposalReason: text('proposal_reason'),
  expiresAt: integer('expires_at'),
  state: text('state'),
  deliverChannel: text('deliver_channel').notNull().default('chat'),
  deliverConversation: text('deliver_conversation'),
  runCount: integer('run_count').notNull().default(0),
  firstRunAt: integer('first_run_at')
})

export const jobRuns = sqliteTable('job_runs', {
  id: integer('id').primaryKey(),
  jobId: text('job_id')
    .notNull()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  startedAt: integer('started_at').notNull(),
  finishedAt: integer('finished_at').notNull(),
  status: text('status').$type<JobStatus>().notNull(),
  output: text('output').notNull().default(''),
  note: text('note'),
  // Feedback columns of the old learning loop, kept so old databases still match
  feedback: integer('feedback'),
  feedbackNote: text('feedback_note').notNull().default(''),
  feedbackAt: integer('feedback_at'),
  reviewed: integer('reviewed').notNull().default(0),
  steps: text('steps', { mode: 'json' }).$type<ChatStep[]>()
})

/** Emptied at every start since 2026-11-25; kept so the table matches */
export const activity = sqliteTable('activity', {
  id: integer('id').primaryKey(),
  ts: integer('ts').notNull(),
  kind: text('kind').notNull(),
  serviceId: text('service_id'),
  source: text('source'),
  url: text('url'),
  title: text('title').notNull().default(''),
  dwellMs: integer('dwell_ms').notNull().default(0)
})

export const observed = sqliteTable(
  'observed',
  {
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    firstSeen: integer('first_seen').notNull()
  },
  (t) => [primaryKey({ columns: [t.jobId, t.key] })]
)

export const llmUsage = sqliteTable('llm_usage', {
  id: integer('id').primaryKey(),
  ts: integer('ts').notNull(),
  kind: text('kind').$type<UsageRow['kind']>().notNull(),
  ref: text('ref'),
  label: text('label').notNull().default(''),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  requests: integer('requests').notNull().default(0),
  inputTokens: integer('input_tokens').notNull().default(0),
  cachedTokens: integer('cached_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  toolCalls: integer('tool_calls').notNull().default(0),
  ms: integer('ms').notNull().default(0),
  status: text('status').$type<UsageRow['status']>().notNull().default('ok'),
  costUsd: real('cost_usd')
})

export const guardEvents = sqliteTable('guard_events', {
  id: integer('id').primaryKey(),
  ts: integer('ts').notNull(),
  origin: text('origin').$type<GuardEvent['origin']>().notNull(),
  ref: text('ref'),
  label: text('label').notNull().default(''),
  request: text('request').notNull(),
  reason: text('reason').notNull().default('')
})
