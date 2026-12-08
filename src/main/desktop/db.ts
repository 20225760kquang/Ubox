import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { Source } from './connectors/types'
import type { Schedule } from '../agent/cron/schedule'
import { DEFAULT_SERVICE_OPTIONS, type CustomApp, type Service, type ServicePatch, type Workspace } from './recipes'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  recipe TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  position INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_conv ON chat_messages(conversation_id, id);

-- Agent jobs. Deleting a service deletes its watches and what they observed.
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  schedule TEXT,
  prompt TEXT NOT NULL DEFAULT '',
  service_id TEXT REFERENCES services(id) ON DELETE CASCADE,
  url TEXT,
  topic TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  next_run_at INTEGER,
  last_run_at INTEGER,
  last_status TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS job_runs (
  id INTEGER PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  output TEXT NOT NULL DEFAULT '',
  note TEXT
);
CREATE INDEX IF NOT EXISTS job_runs_job ON job_runs(job_id, id DESC);

-- What the user looked at (metadata only, kept 30 days): the input of behaviour learning
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  service_id TEXT,
  source TEXT,
  url TEXT,
  title TEXT NOT NULL DEFAULT '',
  dwell_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS activity_ts ON activity(ts);

-- Feed items a watch has already reported, by itemKey()
CREATE TABLE IF NOT EXISTS observed (
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  PRIMARY KEY (job_id, key)
);
`

/** One row per agent run or title request: what it cost, for the Dashboard */
const USAGE = `
CREATE TABLE IF NOT EXISTS llm_usage (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT,
  label TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  tool_calls INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  cost_usd REAL
);
CREATE INDEX IF NOT EXISTS llm_usage_ts ON llm_usage(ts);

/* Requests the misuse policy blocked, for the Dashboard */
CREATE TABLE IF NOT EXISTS guard_events (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  origin TEXT NOT NULL,
  ref TEXT,
  label TEXT NOT NULL DEFAULT '',
  request TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT ''
);
`

const MEMORY_FTS = `
CREATE VIRTUAL TABLE IF NOT EXISTS chat_fts USING fts5(
  content, content='chat_messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS chat_fts_ai AFTER INSERT ON chat_messages BEGIN
  INSERT INTO chat_fts(rowid, content) VALUES (new.id, new.content);
END;
CREATE TRIGGER IF NOT EXISTS chat_fts_ad AFTER DELETE ON chat_messages BEGIN
  INSERT INTO chat_fts(chat_fts, rowid, content) VALUES ('delete', old.id, old.content);
END;
CREATE VIRTUAL TABLE IF NOT EXISTS job_runs_fts USING fts5(
  output, content='job_runs', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS job_runs_fts_ai AFTER INSERT ON job_runs BEGIN
  INSERT INTO job_runs_fts(rowid, output) VALUES (new.id, new.output);
END;
CREATE TRIGGER IF NOT EXISTS job_runs_fts_ad AFTER DELETE ON job_runs BEGIN
  INSERT INTO job_runs_fts(job_runs_fts, rowid, output) VALUES ('delete', old.id, old.output);
END;
`

/** Hard cap on rows any single query returns; keeps the AI tools from bulk-exporting. */
export const MAX_ROWS = 100
const MAX_CONVERSATIONS = 1000

const clampLimit = (n: number | undefined, fallback: number): number =>
  Math.min(Math.max(1, Math.floor(n ?? fallback)), MAX_ROWS)

/** Turns free text into a safe FTS5 query: every token quoted and prefix-matched. */
export function toFtsQuery(input: string): string | null {
  const tokens = input
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '""').trim())
    .filter(Boolean)
  return tokens.length ? tokens.map((t) => `"${t}"*`).join(' ') : null
}

export class Db {
  private db: Database.Database

  constructor(path: string) {
    this.db = new Database(path)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    const hadCustomApps = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'custom_apps'").get())
    this.db.exec(SCHEMA)
    const addColumn = (table: string, column: string, definition: string): void => {
      const columns = this.db.pragma(`table_info(${table})`) as { name: string }[]
      if (!columns.some((c) => c.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    }
    addColumn('services', 'options', "TEXT NOT NULL DEFAULT '{}'")
    addColumn('jobs', 'playbook', "TEXT NOT NULL DEFAULT ''")
    addColumn('jobs', 'proposal', 'TEXT')
    addColumn('jobs', 'proposal_reason', 'TEXT')
    addColumn('jobs', 'expires_at', 'INTEGER')
    addColumn('jobs', 'state', 'TEXT')
    addColumn('job_runs', 'feedback', 'INTEGER')
    addColumn('job_runs', 'feedback_note', "TEXT NOT NULL DEFAULT ''")
    addColumn('job_runs', 'feedback_at', 'INTEGER')
    addColumn('job_runs', 'reviewed', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('job_runs', 'steps', 'TEXT')
    addColumn('chat_messages', 'steps', 'TEXT')
    addColumn('chat_messages', 'images', 'TEXT')
    addColumn('conversations', 'title_manual', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('chat_messages', 'stopped', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('conversations', 'channel', 'TEXT')
    addColumn('jobs', 'deliver_channel', "TEXT NOT NULL DEFAULT 'chat'")
    addColumn('jobs', 'deliver_conversation', 'TEXT')
    // job_runs keeps only the last 50 runs, so the total and the first run are counted on the job;
    // jobs from before start from the runs still kept
    const counted = (this.db.pragma('table_info(jobs)') as { name: string }[]).some((c) => c.name === 'run_count')
    addColumn('jobs', 'run_count', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('jobs', 'first_run_at', 'INTEGER')
    if (!counted)
      this.db.exec(`UPDATE jobs SET run_count = (SELECT COUNT(*) FROM job_runs WHERE job_runs.job_id = jobs.id),
        first_run_at = (SELECT MIN(started_at) FROM job_runs WHERE job_runs.job_id = jobs.id)`)
    this.db.exec(USAGE)
    addColumn('workspaces', 'icon', "TEXT NOT NULL DEFAULT ''")
    // The inbox was removed (2026-11-19): drop its tables and the "On new messages" jobs, which can no longer run
    this.db.exec("DELETE FROM jobs WHERE kind = 'event'; DELETE FROM activity WHERE kind = 'read'; DROP TABLE IF EXISTS items_fts; DROP TABLE IF EXISTS items;")
    this.cronOnly()
    // Browsing metadata fed the interest learner, which USER.md replaced: nothing reads it any more
    this.db.exec('DELETE FROM activity')
    // Web apps added by URL before "Others" existed become entries there, one per address, with their icon
    if (!hadCustomApps) {
      const rows = this.db.prepare("SELECT name, url, options FROM services WHERE recipe = 'custom' AND url IS NOT NULL ORDER BY position").all() as { name: string; url: string; options: string }[]
      const seen = new Set<string>()
      for (const r of rows) {
        if (seen.has(r.url)) continue
        seen.add(r.url)
        const icon = (JSON.parse(r.options || '{}') as { icon?: string }).icon ?? ''
        this.addCustomApp({ name: r.name.replace(/\s+\d+$/, ''), url: r.url, icon })
      }
    }
    // Reports and chats become searchable memory (Hermes' session_search); existing rows are indexed once
    const hasFts = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'chat_fts'").get())
    this.db.exec(MEMORY_FTS)
    if (!hasFts) this.db.exec("INSERT INTO chat_fts(chat_fts) VALUES ('rebuild'); INSERT INTO job_runs_fts(job_runs_fts) VALUES ('rebuild');")
  }

  close(): void {
    this.db.close()
  }

  /**
   * Every automation is a cron job run by the agent with its tools (2026-11-25): page watches and post follows
   * become cron prompts saying what they did, keeping the criteria the user had taught them.
   */
  private cronOnly(): void {
    const rows = this.db
      .prepare("SELECT jobs.id, jobs.kind, jobs.url, jobs.topic, jobs.playbook, services.name AS service FROM jobs LEFT JOIN services ON services.id = jobs.service_id WHERE jobs.kind IN ('watch', 'post')")
      .all() as { id: string; kind: string; url: string | null; topic: string; playbook: string; service: string | null }[]
    const stmt = this.db.prepare("UPDATE jobs SET kind = 'prompt', prompt = ?, service_id = NULL, state = NULL WHERE id = ?")
    for (const r of rows) {
      const where = `${r.url ?? ''} trên dịch vụ "${r.service ?? ''}"`
      const task =
        r.kind === 'post'
          ? `Mở bài viết ${where}, đọc số cảm xúc, số bình luận và các bình luận. Dùng search_memory xem báo cáo lần trước của việc này; chỉ báo bình luận mới hoặc cảm xúc tăng rõ, tóm tắt 1–4 câu.`
          : `Mở ${where} và đọc các bài mới${r.topic ? ` về chủ đề "${r.topic}"` : ''}. Dùng search_memory xem báo cáo lần trước của việc này để chỉ báo bài chưa báo; mỗi bài một dòng: tác giả và tóm tắt 1–2 câu.`
      stmt.run(r.playbook ? `${task}\nTiêu chí người dùng đã chọn:\n${r.playbook}` : task, r.id)
    }
  }

  getSetting(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  deleteSetting(key: string): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  }

  listCustomApps(): CustomApp[] {
    return this.db.prepare('SELECT id, name, url, icon FROM custom_apps ORDER BY position').all() as CustomApp[]
  }

  addCustomApp(a: Omit<CustomApp, 'id'>): CustomApp {
    const app: CustomApp = { id: randomUUID(), ...a }
    this.db.prepare('INSERT INTO custom_apps (id, name, url, icon, position) VALUES (@id, @name, @url, @icon, @position)').run({ ...app, position: this.nextPosition('custom_apps') })
    return app
  }

  /** Only the entry under "Others"; services already added from it stay. */
  removeCustomApp(id: string): void {
    this.db.prepare('DELETE FROM custom_apps WHERE id = ?').run(id)
  }

  listWorkspaces(): Workspace[] {
    return this.db.prepare('SELECT * FROM workspaces ORDER BY position').all() as Workspace[]
  }

  addWorkspace(name: string): Workspace {
    const w: Workspace = { id: randomUUID(), name, icon: '', position: this.nextPosition('workspaces') }
    this.db.prepare('INSERT INTO workspaces (id, name, position) VALUES (@id, @name, @position)').run(w)
    return w
  }

  renameWorkspace(id: string, name: string): void {
    this.db.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(name, id)
  }

  setWorkspaceIcon(id: string, icon: string): void {
    this.db.prepare('UPDATE workspaces SET icon = ? WHERE id = ?').run(icon, id)
  }

  /** Services in it fall back to "every workspace" (ON DELETE SET NULL). */
  removeWorkspace(id: string): void {
    this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
  }

  listServices(): Service[] {
    const rows = this.db.prepare('SELECT * FROM services ORDER BY position').all() as ServiceRow[]
    return rows.map(toService)
  }

  getService(id: string): Service | undefined {
    const row = this.db.prepare('SELECT * FROM services WHERE id = ?').get(id) as ServiceRow | undefined
    return row && toService(row)
  }

  addService(s: Pick<Service, 'recipe' | 'name'> & Partial<Pick<Service, 'url' | 'workspaceId'>>): Service {
    const svc: Service = {
      id: randomUUID(),
      recipe: s.recipe,
      name: s.name,
      url: s.url || null,
      workspaceId: s.workspaceId ?? null,
      position: this.nextPosition('services'),
      enabled: true,
      options: DEFAULT_SERVICE_OPTIONS
    }
    this.db
      .prepare(
        `INSERT INTO services (id, recipe, name, url, workspace_id, position, enabled)
         VALUES (@id, @recipe, @name, @url, @workspaceId, @position, 1)`
      )
      .run(svc)
    return svc
  }

  updateService(id: string, patch: ServicePatch): void {
    const cur = this.getService(id)
    if (!cur) return
    const next = { ...cur, ...patch, options: { ...cur.options, ...patch.options } }
    this.db
      .prepare('UPDATE services SET name = @name, url = @url, workspace_id = @workspaceId, enabled = @enabled, options = @options WHERE id = @id')
      .run({ ...next, url: next.url || null, enabled: next.enabled ? 1 : 0, options: JSON.stringify(next.options) })
  }

  removeService(id: string): void {
    this.db.prepare('DELETE FROM services WHERE id = ?').run(id)
  }

  /** Rewrites positions in the given order; callers pass every service id. */
  reorderServices(ids: string[]): void {
    const stmt = this.db.prepare('UPDATE services SET position = ? WHERE id = ?')
    this.db.transaction(() => ids.forEach((id, i) => stmt.run(i, id)))()
  }

  private nextPosition(table: 'services' | 'workspaces' | 'custom_apps'): number {
    const row = this.db.prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM ${table}`).get() as { p: number }
    return row.p
  }

  listJobs(): Job[] {
    return (this.db.prepare('SELECT * FROM jobs ORDER BY created_at').all() as JobRow[]).map(toJob)
  }

  getJob(id: string): Job | undefined {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined
    return row && toJob(row)
  }

  /** Enabled scheduled jobs whose time has come. */
  dueJobs(now: number): Job[] {
    const rows = this.db
      .prepare('SELECT * FROM jobs WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at')
      .all(now) as JobRow[]
    return rows.map(toJob)
  }

  saveJob(j: Job): void {
    this.db
      .prepare(
        `INSERT INTO jobs (id, name, kind, schedule, prompt, enabled,
           next_run_at, last_run_at, last_status, last_error, created_at, expires_at,
           deliver_channel, deliver_conversation)
         VALUES (@id, @name, 'prompt', @schedule, @prompt, @enabled,
           @nextRunAt, @lastRunAt, @lastStatus, @lastError, @createdAt, @expiresAt,
           @deliverChannel, @deliverConversation)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, schedule = excluded.schedule,
           expires_at = excluded.expires_at,
           deliver_channel = excluded.deliver_channel, deliver_conversation = excluded.deliver_conversation,
           prompt = excluded.prompt, enabled = excluded.enabled,
           next_run_at = excluded.next_run_at, last_run_at = excluded.last_run_at, last_status = excluded.last_status,
           last_error = excluded.last_error`
      )
      .run({
        ...j,
        schedule: j.schedule && JSON.stringify(j.schedule),
        enabled: j.enabled ? 1 : 0,
        deliverChannel: j.deliver.channel,
        deliverConversation: j.deliver.conversationId
      })
  }

  removeJob(id: string): void {
    this.db.prepare('DELETE FROM jobs WHERE id = ?').run(id)
  }

  /** Records a finished run and keeps the last 50 per job. */
  addJobRun(r: Omit<JobRun, 'id'>): void {
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO job_runs (job_id, started_at, finished_at, status, output, note, steps) VALUES (@jobId, @startedAt, @finishedAt, @status, @output, @note, @steps)')
        .run({ ...r, steps: r.steps?.length ? JSON.stringify(r.steps) : null })
      this.db.prepare('UPDATE jobs SET run_count = run_count + 1, first_run_at = COALESCE(first_run_at, ?) WHERE id = ?').run(r.startedAt, r.jobId)
      this.db
        .prepare('DELETE FROM job_runs WHERE job_id = ? AND id NOT IN (SELECT id FROM job_runs WHERE job_id = ? ORDER BY id DESC LIMIT 50)')
        .run(r.jobId, r.jobId)
    })()
  }

  /** How many times each job ran in all, and when it first ran (job_runs only keeps the last 50). */
  jobTotals(): Map<string, { runCount: number; firstRunAt: number | null }> {
    const rows = this.db.prepare('SELECT id, run_count AS runCount, first_run_at AS firstRunAt FROM jobs').all() as { id: string; runCount: number; firstRunAt: number | null }[]
    return new Map(rows.map(({ id, ...t }) => [id, t]))
  }

  addUsage(u: Omit<UsageRow, 'id'>): void {
    this.db
      .prepare(
        `INSERT INTO llm_usage (ts, kind, ref, label, provider, model, requests, input_tokens, cached_tokens, output_tokens, tool_calls, ms, status, cost_usd)
         VALUES (@ts, @kind, @ref, @label, @provider, @model, @requests, @inputTokens, @cachedTokens, @outputTokens, @toolCalls, @ms, @status, @costUsd)`
      )
      .run(u)
  }

  addGuardEvent(e: Omit<GuardEvent, 'id'>): void {
    this.db
      .prepare('INSERT INTO guard_events (ts, origin, ref, label, request, reason) VALUES (@ts, @origin, @ref, @label, @request, @reason)')
      .run({ ...e, request: e.request.slice(0, 2000) })
    // Keeps the newest 200
    this.db.exec('DELETE FROM guard_events WHERE id <= (SELECT id FROM guard_events ORDER BY id DESC LIMIT 1 OFFSET 200)')
  }

  recentGuardEvents(limit = 50): GuardEvent[] {
    return this.db.prepare('SELECT * FROM guard_events ORDER BY ts DESC, id DESC LIMIT ?').all(clampLimit(limit, 50)) as GuardEvent[]
  }

  /** Runs newest first, for the sessions list. */
  recentUsage(limit = 50): UsageRow[] {
    return this.db
      .prepare(
        `SELECT id, ts, kind, ref, label, provider, model, requests, input_tokens AS inputTokens, cached_tokens AS cachedTokens,
           output_tokens AS outputTokens, tool_calls AS toolCalls, ms, status, cost_usd AS costUsd
         FROM llm_usage ORDER BY ts DESC LIMIT ?`
      )
      .all(clampLimit(limit, 50)) as UsageRow[]
  }

  /** Totals since a time, overall and per model. Cost sums only the rows that have a price (null = none had one). */
  usageSince(since: number): { total: UsageTotal; byModel: (UsageTotal & { provider: string; model: string })[] } {
    const cols = `COUNT(*) AS runs, COALESCE(SUM(input_tokens), 0) AS inputTokens, COALESCE(SUM(cached_tokens), 0) AS cachedTokens,
      COALESCE(SUM(output_tokens), 0) AS outputTokens, SUM(cost_usd) AS costUsd`
    return {
      total: this.db.prepare(`SELECT ${cols} FROM llm_usage WHERE ts >= ?`).get(since) as UsageTotal,
      byModel: this.db
        .prepare(`SELECT provider, model, ${cols} FROM llm_usage WHERE ts >= ? GROUP BY provider, model ORDER BY inputTokens + outputTokens DESC`)
        .all(since) as (UsageTotal & { provider: string; model: string })[]
    }
  }

  listJobRuns(jobId: string, limit = 20): JobRun[] {
    const rows = this.db
      .prepare(
        `SELECT id, job_id AS jobId, started_at AS startedAt, finished_at AS finishedAt, status, output, note, steps
         FROM job_runs WHERE job_id = ? ORDER BY id DESC LIMIT ?`
      )
      .all(jobId, clampLimit(limit, 20)) as (Omit<JobRun, 'steps'> & { steps: string | null })[]
    return rows.map(({ steps, ...r }) => ({ ...r, ...(steps && { steps: JSON.parse(steps) as ChatStep[] }) }))
  }

  /** Past reports and chat messages matching a query, newest first. */
  searchMemory(query: string, limit = 10): { kind: 'report' | 'chat'; title: string; text: string; ts: number }[] {
    const fts = toFtsQuery(query)
    if (!fts) return []
    const n = clampLimit(limit, 10)
    const reports = this.db
      .prepare(
        `SELECT 'report' AS kind, jobs.name AS title, job_runs.output AS text, job_runs.finished_at AS ts
         FROM job_runs_fts JOIN job_runs ON job_runs.id = job_runs_fts.rowid JOIN jobs ON jobs.id = job_runs.job_id
         WHERE job_runs_fts MATCH ? ORDER BY job_runs.finished_at DESC LIMIT ?`
      )
      .all(fts, n) as { kind: 'report'; title: string; text: string; ts: number }[]
    const chats = this.db
      .prepare(
        `SELECT 'chat' AS kind, conversations.title AS title, chat_messages.role || ': ' || chat_messages.content AS text,
           chat_messages.ts AS ts
         FROM chat_fts JOIN chat_messages ON chat_messages.id = chat_fts.rowid
         JOIN conversations ON conversations.id = chat_messages.conversation_id
         WHERE chat_fts MATCH ? ORDER BY chat_messages.ts DESC LIMIT ?`
      )
      .all(fts, n) as { kind: 'chat'; title: string; text: string; ts: number }[]
    return [...reports, ...chats].sort((a, b) => b.ts - a.ts).slice(0, n)
  }

  listConversations(limit = MAX_ROWS): Conversation[] {
    return this.db
      .prepare('SELECT id, title, updated_at AS updatedAt, channel FROM conversations ORDER BY updated_at DESC LIMIT ?')
      .all(Number.isFinite(limit) ? Math.min(Math.max(1, Math.floor(limit)), MAX_CONVERSATIONS) : MAX_ROWS) as Conversation[]
  }

  /**
   * A name the user typed always wins; a generated one only replaces a title nobody edited, since the user may
   * rename the conversation while its title is still being generated. Returns whether the title changed.
   */
  renameConversation(id: string, title: string, manual: boolean): boolean {
    const sql = manual
      ? 'UPDATE conversations SET title = ?, title_manual = 1 WHERE id = ?'
      : 'UPDATE conversations SET title = ? WHERE id = ? AND title_manual = 0'
    return this.db.prepare(sql).run(title, id).changes > 0
  }

  createConversation(title: string, channel?: string): Conversation {
    const c: Conversation = { id: randomUUID(), title, updatedAt: Date.now(), channel: channel ?? null }
    this.db.prepare('INSERT INTO conversations (id, title, updated_at, channel) VALUES (@id, @title, @updatedAt, @channel)').run(c)
    return c
  }

  conversationExists(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(id))
  }

  deleteConversation(id: string): void {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
  }

  /** Last `limit` messages of a conversation, oldest first. */
  getChat(conversationId: string, limit = MAX_ROWS): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT role, content, ts, steps, images, stopped FROM chat_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?')
      .all(conversationId, clampLimit(limit, MAX_ROWS)) as (Pick<ChatMessage, 'role' | 'content' | 'ts'> & { steps: string | null; images: string | null; stopped: number })[]
    return rows.reverse().map(({ steps, images, stopped, ...m }) => ({
      ...m,
      ...(stopped && { stopped: true as const }),
      ...(steps && { steps: JSON.parse(steps) as ChatStep[] }),
      ...(images && { images: JSON.parse(images) as string[] })
    }))
  }

  addChatMessage(
    conversationId: string,
    role: ChatMessage['role'],
    content: string,
    ts = Date.now(),
    extra: Pick<ChatMessage, 'steps' | 'images' | 'stopped'> = {}
  ): void {
    const json = (v?: unknown[]): string | null => (v?.length ? JSON.stringify(v) : null)
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO chat_messages (conversation_id, role, content, ts, steps, images, stopped) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(conversationId, role, content, ts, json(extra.steps), json(extra.images), extra.stopped ? 1 : 0)
      this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(ts, conversationId)
    })()
  }
}

interface ServiceRow {
  id: string
  recipe: Source
  name: string
  url: string | null
  workspace_id: string | null
  position: number
  enabled: number
  options: string
}

const toService = (r: ServiceRow): Service => ({
  id: r.id,
  recipe: r.recipe,
  name: r.name,
  url: r.url,
  workspaceId: r.workspace_id,
  position: r.position,
  enabled: r.enabled === 1,
  options: { ...DEFAULT_SERVICE_OPTIONS, ...(JSON.parse(r.options) as Partial<Service['options']>) }
})

/**
 * ok = reported; silent = ran, nothing worth saying; partial = used up its steps, reported what it had;
 * no_change = (older versions) a watch found nothing new
 */
export type JobStatus = 'ok' | 'silent' | 'partial' | 'no_change' | 'error'

export interface UsageRow {
  id: number
  ts: number
  kind: 'chat' | 'cron' | 'review' | 'title' | 'guard'
  /** Conversation id (chat, review, title) or job id (cron) */
  ref: string | null
  /** Conversation title or job name when recorded */
  label: string
  provider: string
  model: string
  requests: number
  inputTokens: number
  cachedTokens: number
  outputTokens: number
  toolCalls: number
  ms: number
  status: 'ok' | 'error' | 'stopped' | 'partial'
  /** null = no price known (self-hosted endpoint, or the provider does not publish one) */
  costUsd: number | null
}

export interface GuardEvent {
  id: number
  ts: number
  /** Where the request came from: chat, telegram, cron (a run), cron-form (creating or editing a job) */
  origin: 'chat' | 'telegram' | 'cron' | 'cron-form'
  /** Conversation or job id */
  ref: string | null
  /** Conversation title or job name */
  label: string
  request: string
  reason: string
}

export interface UsageTotal {
  runs: number
  inputTokens: number
  cachedTokens: number
  outputTokens: number
  costUsd: number | null
}

export interface Job {
  id: string
  name: string
  /** null only for rows from older versions */
  schedule: Schedule | null
  /** What the agent does on each run; self-contained, since every run starts a fresh session */
  prompt: string
  enabled: boolean
  nextRunAt: number | null
  lastRunAt: number | null
  lastStatus: JobStatus | null
  lastError: string | null
  createdAt: number
  /** The job stops after this time; null = runs until removed */
  expiresAt: number | null
  /** Where reports go besides the desktop notification */
  deliver: Delivery
}

/**
 * Hermes' "origin" delivery: a job reports back where it was made. `chat` posts into a conversation in the app
 * (the one it was created from, or one of its own made on the first report); `telegram` goes to the bot.
 */
export interface Delivery {
  channel: 'chat' | 'telegram'
  conversationId: string | null
}

export interface JobRun {
  id: number
  jobId: string
  startedAt: number
  finishedAt: number
  status: JobStatus
  output: string
  note: string | null
  /** The run's tool calls, so a failed or partial run can be looked into without tracing */
  steps?: ChatStep[]
}

interface JobRow {
  id: string
  name: string
  schedule: string | null
  prompt: string
  enabled: number
  next_run_at: number | null
  last_run_at: number | null
  last_status: JobStatus | null
  last_error: string | null
  created_at: number
  expires_at: number | null
  deliver_channel: string
  deliver_conversation: string | null
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  name: r.name,
  schedule: r.schedule ? (JSON.parse(r.schedule) as Schedule) : null,
  prompt: r.prompt,
  enabled: r.enabled === 1,
  nextRunAt: r.next_run_at,
  lastRunAt: r.last_run_at,
  lastStatus: r.last_status,
  lastError: r.last_error,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  deliver: { channel: r.deliver_channel === 'telegram' ? 'telegram' : 'chat', conversationId: r.deliver_conversation }
})

export interface Conversation {
  id: string
  title: string
  updatedAt: number
  /** Where it is held besides the app, e.g. 'telegram'; null = the app only */
  channel: string | null
}

/** One tool call the assistant made during a turn (same shape as `AgentStep`) */
export interface ChatStep {
  tool: string
  args: Record<string, unknown>
  /** First line of what the tool returned, e.g. which element a click hit; lets the review learn from the run */
  result?: string
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  ts: number
  /** Tool calls behind an assistant reply; absent when there were none */
  steps?: ChatStep[]
  /** Images the user pasted, as data URLs; absent when there were none */
  images?: string[]
  /** The user stopped this reply; `content` is what had been written by then */
  stopped?: true
}
