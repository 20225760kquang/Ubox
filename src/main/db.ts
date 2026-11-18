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
    // Reports and chats become searchable memory (Hermes' session_search); existing rows are indexed once
    const hasFts = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'chat_fts'").get())
    this.db.exec(MEMORY_FTS)
    if (!hasFts) this.db.exec("INSERT INTO chat_fts(chat_fts) VALUES ('rebuild'); INSERT INTO job_runs_fts(job_runs_fts) VALUES ('rebuild');")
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
           next_run_at, last_run_at, last_status, last_error, created_at, playbook, proposal, proposal_reason, expires_at, state,
           deliver_channel, deliver_conversation)
         VALUES (@id, @name, @kind, @schedule, @prompt, @serviceId, @url, @topic, @source, @keyword, @enabled,
           @nextRunAt, @lastRunAt, @lastStatus, @lastError, @createdAt, @playbook, @proposal, @proposalReason, @expiresAt, @state,
           @deliverChannel, @deliverConversation)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, schedule = excluded.schedule,
           playbook = excluded.playbook, proposal = excluded.proposal, proposal_reason = excluded.proposal_reason,
           expires_at = excluded.expires_at, state = excluded.state,
           deliver_channel = excluded.deliver_channel, deliver_conversation = excluded.deliver_conversation,
           prompt = excluded.prompt, service_id = excluded.service_id, url = excluded.url, topic = excluded.topic,
           source = excluded.source, keyword = excluded.keyword, enabled = excluded.enabled,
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
    const reads = this.db
      .prepare(
        `SELECT source, title, COUNT(*) AS times FROM activity WHERE kind = 'read' AND ts >= ?
         GROUP BY source, title ORDER BY times DESC LIMIT 20`
      )
      .all(since) as ActivitySummary['reads']
    const replies = this.db
      .prepare(
        `SELECT source, MAX(thread_title) AS title, COUNT(*) AS times FROM items WHERE from_me = 1 AND ts >= ?
         GROUP BY source, thread_id ORDER BY times DESC LIMIT 15`
      )
      .all(since) as ActivitySummary['replies']
    return { pages, reads, replies }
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
  /** visit = a page shown in a service's webview; read = a conversation opened in the inbox */
  kind: 'visit' | 'read'
  serviceId: string | null
  source: Source | null
  /** origin + path only: queries can carry tokens */
  url: string | null
  title: string
  dwellMs: number
}

export interface ActivitySummary {
  pages: { service: string; url: string; title: string; visits: number; minutes: number; days: number }[]
  reads: { source: string; title: string; times: number }[]
  replies: { source: string; title: string; times: number }[]
}

export type JobKind = 'prompt' | 'watch' | 'post' | 'event'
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
  source: Source | null
  keyword: string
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
  source: r.source,
  keyword: r.keyword,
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
