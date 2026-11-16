import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { Item, NewItem, Priority, Source } from './connectors/types'
import type { Schedule } from './agent/schedule'
import { DEFAULT_SERVICE_OPTIONS, type Service, type ServicePatch, type Workspace } from './recipes'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  thread_title TEXT NOT NULL,
  sender TEXT NOT NULL,
  from_me INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL,
  unread INTEGER NOT NULL DEFAULT 1,
  priority TEXT,
  priority_reason TEXT,
  needs_reply INTEGER NOT NULL DEFAULT 0,
  reminded_at INTEGER
);
CREATE INDEX IF NOT EXISTS items_ts ON items(ts DESC);
CREATE INDEX IF NOT EXISTS items_thread ON items(source, thread_id, ts);

-- remove_diacritics lets "hop" match "họp"
CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
  text, sender, thread_title,
  content='items', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS items_ai AFTER INSERT ON items BEGIN
  INSERT INTO items_fts(rowid, text, sender, thread_title) VALUES (new.rowid, new.text, new.sender, new.thread_title);
END;
CREATE TRIGGER IF NOT EXISTS items_ad AFTER DELETE ON items BEGIN
  INSERT INTO items_fts(items_fts, rowid, text, sender, thread_title) VALUES ('delete', old.rowid, old.text, old.sender, old.thread_title);
END;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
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
  source TEXT,
  keyword TEXT NOT NULL DEFAULT '',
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

-- Feed items a watch has already reported, by itemKey()
CREATE TABLE IF NOT EXISTS observed (
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  PRIMARY KEY (job_id, key)
);
`

interface ItemRow {
  id: string
  source: Source
  account_id: string
  kind: Item['kind']
  thread_id: string
  thread_title: string
  sender: string
  from_me: number
  text: string
  ts: number
  unread: number
  priority: Priority | null
  priority_reason: string | null
  needs_reply: number
}

function toItem(r: ItemRow): Item {
  return {
    id: r.id,
    source: r.source,
    accountId: r.account_id,
    kind: r.kind,
    threadId: r.thread_id,
    threadTitle: r.thread_title,
    sender: r.sender,
    fromMe: r.from_me === 1,
    text: r.text,
    ts: r.ts,
    unread: r.unread === 1,
    priority: r.priority,
    priorityReason: r.priority_reason,
    needsReply: r.needs_reply === 1
  }
}

export interface ListFilter {
  source?: Source
  unreadOnly?: boolean
  priority?: Priority
  limit?: number
}

/** Hard cap on rows any single query returns; keeps the AI tools from bulk-exporting. */
export const MAX_ROWS = 100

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
    this.db.exec(SCHEMA)
    const columns = this.db.pragma('table_info(services)') as { name: string }[]
    if (!columns.some((c) => c.name === 'options')) this.db.exec("ALTER TABLE services ADD COLUMN options TEXT NOT NULL DEFAULT '{}'")
  }

  close(): void {
    this.db.close()
  }

  /** Inserts items, ignoring ones already stored. Returns only the newly inserted ones. */
  insertItems(items: NewItem[]): Item[] {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO items (id, source, account_id, kind, thread_id, thread_title, sender, from_me, text, ts, unread)
      VALUES (@id, @source, @accountId, @kind, @threadId, @threadTitle, @sender, @fromMe, @text, @ts, @unread)`)
    const inserted: Item[] = []
    this.db.transaction(() => {
      for (const it of items) {
        const res = stmt.run({ ...it, fromMe: it.fromMe ? 1 : 0, unread: it.unread ? 1 : 0 })
        if (res.changes) inserted.push({ ...it, priority: null, priorityReason: null, needsReply: false })
      }
    })()
    return inserted
  }

  getItem(id: string): Item | undefined {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as ItemRow | undefined
    return row && toItem(row)
  }

  listItems(f: ListFilter = {}): Item[] {
    const where: string[] = []
    const params: Record<string, unknown> = { limit: clampLimit(f.limit, 50) }
    if (f.source) {
      where.push('source = @source')
      params.source = f.source
    }
    if (f.unreadOnly) where.push('unread = 1')
    if (f.priority) {
      where.push('priority = @priority')
      params.priority = f.priority
    }
    const sql = `SELECT * FROM items ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ts DESC LIMIT @limit`
    return (this.db.prepare(sql).all(params) as ItemRow[]).map(toItem)
  }

  search(query: string, limit?: number): Item[] {
    const fts = toFtsQuery(query)
    if (!fts) return []
    const rows = this.db
      .prepare(
        `SELECT items.* FROM items_fts JOIN items ON items.rowid = items_fts.rowid
         WHERE items_fts MATCH ? ORDER BY items.ts DESC LIMIT ?`
      )
      .all(fts, clampLimit(limit, 20)) as ItemRow[]
    return rows.map(toItem)
  }

  /** Most recent messages of a thread, oldest first. */
  getThread(source: Source, threadId: string, limit?: number): Item[] {
    const rows = this.db
      .prepare('SELECT * FROM items WHERE source = ? AND thread_id = ? ORDER BY ts DESC LIMIT ?')
      .all(source, threadId, clampLimit(limit, 20)) as ItemRow[]
    return rows.map(toItem).reverse()
  }

  markRead(ids: string[]): void {
    const stmt = this.db.prepare('UPDATE items SET unread = 0 WHERE id = ?')
    this.db.transaction(() => ids.forEach((id) => stmt.run(id)))()
  }

  markThreadRead(source: Source, threadId: string): void {
    this.db.prepare('UPDATE items SET unread = 0 WHERE source = ? AND thread_id = ?').run(source, threadId)
  }

  /** Incoming items the classifier has not seen yet. */
  unclassified(limit = 20): Item[] {
    const rows = this.db
      .prepare('SELECT * FROM items WHERE priority IS NULL AND from_me = 0 ORDER BY ts DESC LIMIT ?')
      .all(clampLimit(limit, 20)) as ItemRow[]
    return rows.map(toItem)
  }

  setClassification(id: string, priority: Priority, reason: string, needsReply: boolean): void {
    this.db
      .prepare('UPDATE items SET priority = ?, priority_reason = ?, needs_reply = ? WHERE id = ?')
      .run(priority, reason, needsReply ? 1 : 0, id)
  }

  /** Unread urgent/needs-reply items older than `before` that have not been reminded yet. */
  dueReminders(before: number): Item[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM items WHERE unread = 1 AND reminded_at IS NULL AND ts < ?
         AND (priority = 'urgent' OR needs_reply = 1) ORDER BY ts LIMIT ?`
      )
      .all(before, MAX_ROWS) as ItemRow[]
    return rows.map(toItem)
  }

  markReminded(ids: string[], at = Date.now()): void {
    const stmt = this.db.prepare('UPDATE items SET reminded_at = ? WHERE id = ?')
    this.db.transaction(() => ids.forEach((id) => stmt.run(at, id)))()
  }

  unreadCounts(): Record<string, number> {
    const rows = this.db.prepare('SELECT source, COUNT(*) n FROM items WHERE unread = 1 GROUP BY source').all() as {
      source: string
      n: number
    }[]
    return Object.fromEntries(rows.map((r) => [r.source, r.n]))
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

  private nextPosition(table: 'services' | 'workspaces'): number {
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
        `INSERT INTO jobs (id, name, kind, schedule, prompt, service_id, url, topic, source, keyword, enabled,
           next_run_at, last_run_at, last_status, last_error, created_at)
         VALUES (@id, @name, @kind, @schedule, @prompt, @serviceId, @url, @topic, @source, @keyword, @enabled,
           @nextRunAt, @lastRunAt, @lastStatus, @lastError, @createdAt)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, schedule = excluded.schedule,
           prompt = excluded.prompt, service_id = excluded.service_id, url = excluded.url, topic = excluded.topic,
           source = excluded.source, keyword = excluded.keyword, enabled = excluded.enabled,
           next_run_at = excluded.next_run_at, last_run_at = excluded.last_run_at, last_status = excluded.last_status,
           last_error = excluded.last_error`
      )
      .run({ ...j, schedule: j.schedule && JSON.stringify(j.schedule), enabled: j.enabled ? 1 : 0 })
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
        `SELECT id, job_id AS jobId, started_at AS startedAt, finished_at AS finishedAt, status, output, note
         FROM job_runs WHERE job_id = ? ORDER BY id DESC LIMIT ?`
      )
      .all(jobId, clampLimit(limit, 20)) as JobRun[]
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

  listConversations(): Conversation[] {
    return this.db
      .prepare('SELECT id, title, updated_at AS updatedAt FROM conversations ORDER BY updated_at DESC LIMIT ?')
      .all(MAX_ROWS) as Conversation[]
  }

  createConversation(title: string): Conversation {
    const c: Conversation = { id: randomUUID(), title, updatedAt: Date.now() }
    this.db.prepare('INSERT INTO conversations (id, title, updated_at) VALUES (@id, @title, @updatedAt)').run(c)
    return c
  }

  deleteConversation(id: string): void {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
  }

  /** Last `limit` messages of a conversation, oldest first. */
  getChat(conversationId: string, limit = MAX_ROWS): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT role, content, ts FROM chat_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?')
      .all(conversationId, clampLimit(limit, MAX_ROWS)) as ChatMessage[]
    return rows.reverse()
  }

  addChatMessage(conversationId: string, role: ChatMessage['role'], content: string, ts = Date.now()): void {
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO chat_messages (conversation_id, role, content, ts) VALUES (?, ?, ?, ?)')
        .run(conversationId, role, content, ts)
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

export type JobKind = 'prompt' | 'watch' | 'event'
/** ok = reported; silent = ran, nothing worth saying; no_change = watch found nothing new, no LLM call */
export type JobStatus = 'ok' | 'silent' | 'no_change' | 'error'

export interface Job {
  id: string
  name: string
  kind: JobKind
  /** null for event jobs, which run when matching items arrive */
  schedule: Schedule | null
  /** What the agent should do (prompt and event jobs) */
  prompt: string
  /** watch: the service whose login is used to read `url` */
  serviceId: string | null
  url: string | null
  /** watch: only report posts about this; empty = every new post */
  topic: string
  /** event: only items from this platform; null = any */
  source: Source | null
  /** event: only items containing this text (accents ignored); empty = any */
  keyword: string
  enabled: boolean
  nextRunAt: number | null
  lastRunAt: number | null
  lastStatus: JobStatus | null
  lastError: string | null
  createdAt: number
}

export interface JobRun {
  id: number
  jobId: string
  startedAt: number
  finishedAt: number
  status: JobStatus
  output: string
  note: string | null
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
  source: Source | null
  keyword: string
  enabled: number
  next_run_at: number | null
  last_run_at: number | null
  last_status: JobStatus | null
  last_error: string | null
  created_at: number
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
  source: r.source,
  keyword: r.keyword,
  enabled: r.enabled === 1,
  nextRunAt: r.next_run_at,
  lastRunAt: r.last_run_at,
  lastStatus: r.last_status,
  lastError: r.last_error,
  createdAt: r.created_at
})

export interface Conversation {
  id: string
  title: string
  updatedAt: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  ts: number
}
