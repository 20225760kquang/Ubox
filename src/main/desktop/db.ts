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
    addColumn('chat_messages', 'steps', 'TEXT')
    addColumn('chat_messages', 'images', 'TEXT')
    addColumn('conversations', 'title_manual', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('chat_messages', 'stopped', 'INTEGER NOT NULL DEFAULT 0')
    addColumn('conversations', 'channel', 'TEXT')
    addColumn('jobs', 'deliver_channel', "TEXT NOT NULL DEFAULT 'chat'")
    addColumn('jobs', 'deliver_conversation', 'TEXT')
    // The inbox was removed (2026-11-19): drop its tables and the "On new messages" jobs, which can no longer run
    this.db.exec("DELETE FROM jobs WHERE kind = 'event'; DELETE FROM activity WHERE kind = 'read'; DROP TABLE IF EXISTS items_fts; DROP TABLE IF EXISTS items;")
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
    const w: Workspace = { id: randomUUID(), name, position: this.nextPosition('workspaces') }
    this.db.prepare('INSERT INTO workspaces (id, name, position) VALUES (@id, @name, @position)').run(w)
    return w
  }

  renameWorkspace(id: string, name: string): void {
    this.db.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(name, id)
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
        `INSERT INTO jobs (id, name, kind, schedule, prompt, service_id, url, topic, enabled,
           next_run_at, last_run_at, last_status, last_error, created_at, playbook, proposal, proposal_reason, expires_at, state,
           deliver_channel, deliver_conversation)
         VALUES (@id, @name, @kind, @schedule, @prompt, @serviceId, @url, @topic, @enabled,
           @nextRunAt, @lastRunAt, @lastStatus, @lastError, @createdAt, @playbook, @proposal, @proposalReason, @expiresAt, @state,
           @deliverChannel, @deliverConversation)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, schedule = excluded.schedule,
           playbook = excluded.playbook, proposal = excluded.proposal, proposal_reason = excluded.proposal_reason,
           expires_at = excluded.expires_at, state = excluded.state,
           deliver_channel = excluded.deliver_channel, deliver_conversation = excluded.deliver_conversation,
           prompt = excluded.prompt, service_id = excluded.service_id, url = excluded.url, topic = excluded.topic,
           enabled = excluded.enabled,
           next_run_at = excluded.next_run_at, last_run_at = excluded.last_run_at, last_status = excluded.last_status,
           last_error = excluded.last_error`
      )
      .run({
        ...j,
        schedule: j.schedule && JSON.stringify(j.schedule),
        enabled: j.enabled ? 1 : 0,
        state: j.state && JSON.stringify(j.state),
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
        .prepare('INSERT INTO job_runs (job_id, started_at, finished_at, status, output, note) VALUES (@jobId, @startedAt, @finishedAt, @status, @output, @note)')
        .run(r)
      this.db
        .prepare('DELETE FROM job_runs WHERE job_id = ? AND id NOT IN (SELECT id FROM job_runs WHERE job_id = ? ORDER BY id DESC LIMIT 50)')
        .run(r.jobId, r.jobId)
    })()
  }

  listJobRuns(jobId: string, limit = 20): JobRun[] {
    return this.db
      .prepare(
        `SELECT id, job_id AS jobId, started_at AS startedAt, finished_at AS finishedAt, status, output, note,
           feedback, feedback_note AS feedbackNote
         FROM job_runs WHERE job_id = ? ORDER BY id DESC LIMIT ?`
      )
      .all(jobId, clampLimit(limit, 20)) as JobRun[]
  }

  /** Records the user's verdict on a report; returns its job, or undefined if the run is gone. */
  setRunFeedback(runId: number, verdict: 1 | -1 | null, note: string, at = Date.now()): string | undefined {
    const row = this.db.prepare('SELECT job_id FROM job_runs WHERE id = ?').get(runId) as { job_id: string } | undefined
    if (!row) return undefined
    this.db
      .prepare('UPDATE job_runs SET feedback = ?, feedback_note = ?, feedback_at = ?, reviewed = 0 WHERE id = ?')
      .run(verdict, note, verdict === null ? null : at, runId)
    return row.job_id
  }

  /** Feedback the reviewer has not looked at yet, oldest first. */
  pendingFeedback(jobId: string): { runId: number; verdict: 1 | -1; note: string; at: number }[] {
    return this.db
      .prepare(
        `SELECT id AS runId, feedback AS verdict, feedback_note AS note, feedback_at AS at FROM job_runs
         WHERE job_id = ? AND feedback IS NOT NULL AND reviewed = 0 ORDER BY feedback_at`
      )
      .all(jobId) as { runId: number; verdict: 1 | -1; note: string; at: number }[]
  }

  markFeedbackReviewed(runIds: number[]): void {
    const stmt = this.db.prepare('UPDATE job_runs SET reviewed = 1 WHERE id = ?')
    this.db.transaction(() => runIds.forEach((id) => stmt.run(id)))()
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

  /** The keys a watch has not reported yet. */
  unseenKeys(jobId: string, keys: string[]): Set<string> {
    const stmt = this.db.prepare('SELECT 1 FROM observed WHERE job_id = ? AND key = ?')
    return new Set(keys.filter((k) => !stmt.get(jobId, k)))
  }

  markSeen(jobId: string, keys: string[], at = Date.now()): void {
    const stmt = this.db.prepare('INSERT OR IGNORE INTO observed (job_id, key, first_seen) VALUES (?, ?, ?)')
    this.db.transaction(() => keys.forEach((k) => stmt.run(jobId, k, at)))()
  }

  /** Stores one look at a page or conversation and drops entries older than ACTIVITY_DAYS. */
  logActivity(a: Omit<Activity, 'id'>): void {
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO activity (ts, kind, service_id, source, url, title, dwell_ms) VALUES (@ts, @kind, @serviceId, @source, @url, @title, @dwellMs)')
        .run(a)
      this.db.prepare('DELETE FROM activity WHERE ts < ?').run(a.ts - ACTIVITY_DAYS * 86_400_000)
    })()
  }

  activityCount(since = 0): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM activity WHERE ts >= ?').get(since) as { n: number }).n
  }

  clearActivity(): void {
    this.db.prepare('DELETE FROM activity').run()
  }

  /** Aggregates behaviour since `since` for the interest learner: metadata only, no message or post text. */
  activitySummary(since: number): ActivitySummary {
    const pages = this.db
      .prepare(
        `SELECT services.name AS service, activity.url AS url, MAX(activity.title) AS title, COUNT(*) AS visits,
           CAST(SUM(activity.dwell_ms) / 60000.0 AS INTEGER) AS minutes,
           COUNT(DISTINCT date(activity.ts / 1000, 'unixepoch', 'localtime')) AS days
         FROM activity JOIN services ON services.id = activity.service_id
         WHERE activity.kind = 'visit' AND activity.ts >= ?
         GROUP BY activity.service_id, activity.url ORDER BY SUM(activity.dwell_ms) DESC LIMIT 30`
      )
      .all(since) as ActivitySummary['pages']
    return { pages }
  }

  /** Pages the user came back to on several days and no job watches yet: candidates for a watch. */
  frequentPages(since: number, minDays = 3): { serviceId: string; url: string; title: string; days: number; visits: number }[] {
    const rows = this.db
      .prepare(
        `SELECT service_id AS serviceId, url, MAX(title) AS title, COUNT(*) AS visits,
           COUNT(DISTINCT date(ts / 1000, 'unixepoch', 'localtime')) AS days
         FROM activity
         WHERE kind = 'visit' AND ts >= ? AND service_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.url = activity.url)
         GROUP BY service_id, url HAVING days >= ? ORDER BY days DESC, visits DESC LIMIT 30`
      )
      .all(since, minDays) as { serviceId: string; url: string; title: string; days: number; visits: number }[]
    // A service's home page is not something to watch
    return rows.filter((r) => URL.canParse(r.url) && new URL(r.url).pathname !== '/').slice(0, 5)
  }

  /** Newest first. The sidebar asks for a few; the "all conversations" page for many. */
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

export const ACTIVITY_DAYS = 30

export interface Activity {
  id: number
  ts: number
  /** a page shown in a service's webview */
  kind: 'visit'
  serviceId: string | null
  source: Source | null
  /** origin + path only: queries can carry tokens */
  url: string | null
  title: string
  dwellMs: number
}

export interface ActivitySummary {
  pages: { service: string; url: string; title: string; visits: number; minutes: number; days: number }[]
}

export type JobKind = 'prompt' | 'watch' | 'post'
/** ok = reported; silent = ran, nothing worth saying; no_change = watch found nothing new, no LLM call */
export type JobStatus = 'ok' | 'silent' | 'no_change' | 'error'

export interface Job {
  id: string
  name: string
  kind: JobKind
  /** null only for rows from older versions */
  schedule: Schedule | null
  /** What the agent should do (prompt jobs) */
  prompt: string
  /** watch: the service whose login is used to read `url` */
  serviceId: string | null
  url: string | null
  /** watch: only report posts about this; empty = every new post */
  topic: string
  enabled: boolean
  nextRunAt: number | null
  lastRunAt: number | null
  lastStatus: JobStatus | null
  lastError: string | null
  createdAt: number
  /** Criteria learned from the user's feedback, applied to every run */
  playbook: string
  /** A reviewed change to the playbook awaiting the user's approval */
  proposal: string | null
  proposalReason: string | null
  /** The job stops after this time; null = runs until removed */
  expiresAt: number | null
  /** What a post job saw last time it reported */
  state: PostState | null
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

export interface PostState {
  reactions: number | null
  comments: number
  baseline: { reactions: number | null; comments: number; at: number }
}

export interface JobRun {
  id: number
  jobId: string
  startedAt: number
  finishedAt: number
  status: JobStatus
  output: string
  note: string | null
  /** The user's verdict on this report: 1 useful, -1 not, null none */
  feedback?: 1 | -1 | null
  feedbackNote?: string
}

interface JobRow {
  id: string
  name: string
  kind: JobKind
  schedule: string | null
  prompt: string
  service_id: string | null
  url: string | null
  topic: string
  enabled: number
  next_run_at: number | null
  last_run_at: number | null
  last_status: JobStatus | null
  last_error: string | null
  created_at: number
  playbook: string
  proposal: string | null
  proposal_reason: string | null
  expires_at: number | null
  state: string | null
  deliver_channel: string
  deliver_conversation: string | null
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  schedule: r.schedule ? (JSON.parse(r.schedule) as Schedule) : null,
  prompt: r.prompt,
  serviceId: r.service_id,
  url: r.url,
  topic: r.topic,
  enabled: r.enabled === 1,
  nextRunAt: r.next_run_at,
  lastRunAt: r.last_run_at,
  lastStatus: r.last_status,
  lastError: r.last_error,
  createdAt: r.created_at,
  playbook: r.playbook,
  proposal: r.proposal,
  proposalReason: r.proposal_reason,
  expiresAt: r.expires_at,
  state: r.state ? (JSON.parse(r.state) as PostState) : null,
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
