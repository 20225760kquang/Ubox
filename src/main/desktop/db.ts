import Database from 'better-sqlite3'
import { and, desc, eq, gte, isNotNull, lte, notInArray, sql } from 'drizzle-orm'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as s from './schema'
import { randomUUID } from 'node:crypto'
import type { Schedule } from '../agent/cron/schedule'
import { DEFAULT_SERVICE_OPTIONS, type CustomApp, type Service, type ServicePatch, type Workspace } from '../../shared/recipes'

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
  /** Typed queries; the raw handle above runs migrations and the FTS5 search */
  private orm: BetterSQLite3Database<typeof s>

  constructor(path: string) {
    this.db = new Database(path)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.orm = drizzle(this.db, { schema: s })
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
    // A job's report conversation is listed apart from chats ("Cron" in the sidebar). Report conversations made before
    // were named "Báo cáo: <job>" / "Report: <job>"; a job made from a chat may point at that chat, which stays a chat
    this.db.exec(`UPDATE conversations SET channel = 'cron' WHERE channel IS NULL AND (title LIKE 'Báo cáo: %' OR title LIKE 'Report: %')
      AND id IN (SELECT deliver_conversation FROM jobs WHERE deliver_conversation IS NOT NULL)`)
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
    return this.orm.select({ value: s.settings.value }).from(s.settings).where(eq(s.settings.key, key)).get()?.value
  }

  setSetting(key: string, value: string): void {
    this.orm.insert(s.settings).values({ key, value }).onConflictDoUpdate({ target: s.settings.key, set: { value } }).run()
  }

  deleteSetting(key: string): void {
    this.orm.delete(s.settings).where(eq(s.settings.key, key)).run()
  }

  listCustomApps(): CustomApp[] {
    const { id, name, url, icon } = s.customApps
    return this.orm.select({ id, name, url, icon }).from(s.customApps).orderBy(s.customApps.position).all()
  }

  addCustomApp(a: Omit<CustomApp, 'id'>): CustomApp {
    const app: CustomApp = { id: randomUUID(), ...a }
    this.orm.insert(s.customApps).values({ ...app, position: this.nextPosition(s.customApps) }).run()
    return app
  }

  /** Only the entry under "Others"; services already added from it stay. */
  removeCustomApp(id: string): void {
    this.orm.delete(s.customApps).where(eq(s.customApps.id, id)).run()
  }

  listWorkspaces(): Workspace[] {
    return this.orm.select().from(s.workspaces).orderBy(s.workspaces.position).all()
  }

  addWorkspace(name: string): Workspace {
    const w: Workspace = { id: randomUUID(), name, icon: '', position: this.nextPosition(s.workspaces) }
    this.orm.insert(s.workspaces).values(w).run()
    return w
  }

  renameWorkspace(id: string, name: string): void {
    this.orm.update(s.workspaces).set({ name }).where(eq(s.workspaces.id, id)).run()
  }

  setWorkspaceIcon(id: string, icon: string): void {
    this.orm.update(s.workspaces).set({ icon }).where(eq(s.workspaces.id, id)).run()
  }

  /** Services in it fall back to "every workspace" (ON DELETE SET NULL). */
  removeWorkspace(id: string): void {
    this.orm.delete(s.workspaces).where(eq(s.workspaces.id, id)).run()
  }

  listServices(): Service[] {
    return this.orm.select().from(s.services).orderBy(s.services.position).all().map(toService)
  }

  getService(id: string): Service | undefined {
    const row = this.orm.select().from(s.services).where(eq(s.services.id, id)).get()
    return row && toService(row)
  }

  addService(input: Pick<Service, 'recipe' | 'name'> & Partial<Pick<Service, 'url' | 'workspaceId'>>): Service {
    const svc: Service = {
      id: randomUUID(),
      recipe: input.recipe,
      name: input.name,
      url: input.url || null,
      workspaceId: input.workspaceId ?? null,
      position: this.nextPosition(s.services),
      enabled: true,
      options: DEFAULT_SERVICE_OPTIONS
    }
    const { options: _defaults, ...row } = svc // stored as {} so later default changes reach it
    this.orm.insert(s.services).values(row).run()
    return svc
  }

  updateService(id: string, patch: ServicePatch): void {
    const cur = this.getService(id)
    if (!cur) return
    const next = { ...cur, ...patch, options: { ...cur.options, ...patch.options } }
    this.orm
      .update(s.services)
      .set({ name: next.name, url: next.url || null, workspaceId: next.workspaceId, enabled: next.enabled, options: next.options })
      .where(eq(s.services.id, id))
      .run()
  }

  removeService(id: string): void {
    this.orm.delete(s.services).where(eq(s.services.id, id)).run()
  }

  /** Rewrites positions in the given order; callers pass every service id. */
  reorderServices(ids: string[]): void {
    this.orm.transaction((tx) => ids.forEach((id, i) => tx.update(s.services).set({ position: i }).where(eq(s.services.id, id)).run()))
  }

  private nextPosition(table: typeof s.services | typeof s.workspaces | typeof s.customApps): number {
    return this.orm.select({ p: sql<number>`COALESCE(MAX(${table.position}), -1) + 1` }).from(table).get()!.p
  }

  listJobs(): Job[] {
    return this.orm.select().from(s.jobs).orderBy(s.jobs.createdAt).all().map(toJob)
  }

  getJob(id: string): Job | undefined {
    const row = this.orm.select().from(s.jobs).where(eq(s.jobs.id, id)).get()
    return row && toJob(row)
  }

  /** Enabled scheduled jobs whose time has come. */
  dueJobs(now: number): Job[] {
    return this.orm
      .select()
      .from(s.jobs)
      .where(and(eq(s.jobs.enabled, true), isNotNull(s.jobs.nextRunAt), lte(s.jobs.nextRunAt, now)))
      .orderBy(s.jobs.nextRunAt)
      .all()
      .map(toJob)
  }

  saveJob(j: Job): void {
    // Run counts and old-job columns are not part of Job and are left as they are
    const row = {
      name: j.name,
      schedule: j.schedule,
      prompt: j.prompt,
      enabled: j.enabled,
      nextRunAt: j.nextRunAt,
      lastRunAt: j.lastRunAt,
      lastStatus: j.lastStatus,
      lastError: j.lastError,
      expiresAt: j.expiresAt,
      deliverChannel: j.deliver.channel,
      deliverConversation: j.deliver.conversationId
    }
    this.orm
      .insert(s.jobs)
      .values({ id: j.id, kind: 'prompt', createdAt: j.createdAt, ...row })
      .onConflictDoUpdate({ target: s.jobs.id, set: row })
      .run()
  }

  removeJob(id: string): void {
    this.orm.delete(s.jobs).where(eq(s.jobs.id, id)).run()
  }

  /** Records a finished run and keeps the last 50 per job. */
  addJobRun(r: Omit<JobRun, 'id'>): void {
    this.orm.transaction((tx) => {
      tx.insert(s.jobRuns)
        .values({ ...r, steps: r.steps?.length ? r.steps : null })
        .run()
      tx.update(s.jobs)
        .set({ runCount: sql`${s.jobs.runCount} + 1`, firstRunAt: sql`COALESCE(${s.jobs.firstRunAt}, ${r.startedAt})` })
        .where(eq(s.jobs.id, r.jobId))
        .run()
      const keep = tx.select({ id: s.jobRuns.id }).from(s.jobRuns).where(eq(s.jobRuns.jobId, r.jobId)).orderBy(desc(s.jobRuns.id)).limit(50)
      tx.delete(s.jobRuns)
        .where(and(eq(s.jobRuns.jobId, r.jobId), notInArray(s.jobRuns.id, keep)))
        .run()
    })
  }

  /** How many times each job ran in all, and when it first ran (job_runs only keeps the last 50). */
  jobTotals(): Map<string, { runCount: number; firstRunAt: number | null }> {
    const rows = this.orm.select({ id: s.jobs.id, runCount: s.jobs.runCount, firstRunAt: s.jobs.firstRunAt }).from(s.jobs).all()
    return new Map(rows.map(({ id, ...t }) => [id, t]))
  }

  addUsage(u: Omit<UsageRow, 'id'>): void {
    this.orm.insert(s.llmUsage).values(u).run()
  }

  addGuardEvent(e: Omit<GuardEvent, 'id'>): void {
    this.orm
      .insert(s.guardEvents)
      .values({ ...e, request: e.request.slice(0, 2000) })
      .run()
    // Keeps the newest 200
    const cutoff = this.orm.select({ id: s.guardEvents.id }).from(s.guardEvents).orderBy(desc(s.guardEvents.id)).limit(1).offset(200)
    this.orm.delete(s.guardEvents).where(lte(s.guardEvents.id, cutoff)).run()
  }

  recentGuardEvents(limit = 50): GuardEvent[] {
    return this.orm.select().from(s.guardEvents).orderBy(desc(s.guardEvents.ts), desc(s.guardEvents.id)).limit(clampLimit(limit, 50)).all()
  }

  /** Runs newest first, for the sessions list. */
  recentUsage(limit = 50): UsageRow[] {
    return this.orm.select().from(s.llmUsage).orderBy(desc(s.llmUsage.ts)).limit(clampLimit(limit, 50)).all()
  }

  /** Totals since a time, overall and per model. Cost sums only the rows that have a price (null = none had one). */
  usageSince(since: number): { total: UsageTotal; byModel: (UsageTotal & { provider: string; model: string })[] } {
    const u = s.llmUsage
    const totals = {
      runs: sql<number>`COUNT(*)`,
      inputTokens: sql<number>`COALESCE(SUM(${u.inputTokens}), 0)`,
      cachedTokens: sql<number>`COALESCE(SUM(${u.cachedTokens}), 0)`,
      outputTokens: sql<number>`COALESCE(SUM(${u.outputTokens}), 0)`,
      costUsd: sql<number | null>`SUM(${u.costUsd})`
    }
    return {
      total: this.orm.select(totals).from(u).where(gte(u.ts, since)).get()!,
      byModel: this.orm
        .select({ provider: u.provider, model: u.model, ...totals })
        .from(u)
        .where(gte(u.ts, since))
        .groupBy(u.provider, u.model)
        .orderBy(sql`${totals.inputTokens} + ${totals.outputTokens} DESC`)
        .all()
    }
  }

  /**
   * Totals per local calendar day since a time, oldest first, for the Dashboard chart. Days with no run are left out;
   * the chart fills them in.
   */
  usageByDay(since: number): { day: string; runs: number; inputTokens: number; outputTokens: number; costUsd: number | null }[] {
    const u = s.llmUsage
    const day = sql<string>`date(${u.ts} / 1000, 'unixepoch', 'localtime')`
    return this.orm
      .select({
        day,
        runs: sql<number>`COUNT(*)`,
        inputTokens: sql<number>`COALESCE(SUM(${u.inputTokens}), 0)`,
        outputTokens: sql<number>`COALESCE(SUM(${u.outputTokens}), 0)`,
        costUsd: sql<number | null>`SUM(${u.costUsd})`
      })
      .from(u)
      .where(gte(u.ts, since))
      .groupBy(day)
      .orderBy(day)
      .all()
  }

  listJobRuns(jobId: string, limit = 20): JobRun[] {
    const r = s.jobRuns
    return this.orm
      .select({ id: r.id, jobId: r.jobId, startedAt: r.startedAt, finishedAt: r.finishedAt, status: r.status, output: r.output, note: r.note, steps: r.steps })
      .from(r)
      .where(eq(r.jobId, jobId))
      .orderBy(desc(r.id))
      .limit(clampLimit(limit, 20))
      .all()
      .map(({ steps, ...run }) => ({ ...run, ...(steps && { steps }) }))
  }

  /** Past reports and chat messages matching a query, newest first. FTS5 tables are outside the schema, so this stays SQL. */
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

  /** Newest first; `cron` = the report conversations of cron jobs, otherwise every other conversation */
  listConversations(limit = MAX_ROWS, cron = false): Conversation[] {
    const c = s.conversations
    return this.orm
      .select({ id: c.id, title: c.title, updatedAt: c.updatedAt, channel: c.channel })
      .from(c)
      .where(cron ? sql`${c.channel} = 'cron'` : sql`${c.channel} IS NULL OR ${c.channel} != 'cron'`)
      .orderBy(desc(c.updatedAt))
      .limit(Number.isFinite(limit) ? Math.min(Math.max(1, Math.floor(limit)), MAX_CONVERSATIONS) : MAX_ROWS)
      .all()
  }

  /**
   * A name the user typed always wins; a generated one only replaces a title nobody edited, since the user may
   * rename the conversation while its title is still being generated. Returns whether the title changed.
   */
  renameConversation(id: string, title: string, manual: boolean): boolean {
    const c = s.conversations
    const q = manual
      ? this.orm.update(c).set({ title, titleManual: true }).where(eq(c.id, id))
      : this.orm.update(c).set({ title }).where(and(eq(c.id, id), eq(c.titleManual, false)))
    return q.run().changes > 0
  }

  createConversation(title: string, channel?: string): Conversation {
    const conv: Conversation = { id: randomUUID(), title, updatedAt: Date.now(), channel: channel ?? null }
    this.orm.insert(s.conversations).values(conv).run()
    return conv
  }

  /** Where a conversation is held ('telegram', 'cron'), null for an app chat, undefined when it does not exist */
  conversationChannel(id: string): string | null | undefined {
    return this.orm.select({ channel: s.conversations.channel }).from(s.conversations).where(eq(s.conversations.id, id)).get()?.channel
  }

  conversationExists(id: string): boolean {
    return Boolean(this.orm.select({ id: s.conversations.id }).from(s.conversations).where(eq(s.conversations.id, id)).get())
  }

  deleteConversation(id: string): void {
    this.orm.delete(s.conversations).where(eq(s.conversations.id, id)).run()
  }

  /** Last `limit` messages of a conversation, oldest first. */
  getChat(conversationId: string, limit = MAX_ROWS): ChatMessage[] {
    const m = s.chatMessages
    return this.orm
      .select({ role: m.role, content: m.content, ts: m.ts, steps: m.steps, images: m.images, stopped: m.stopped })
      .from(m)
      .where(eq(m.conversationId, conversationId))
      .orderBy(desc(m.id))
      .limit(clampLimit(limit, MAX_ROWS))
      .all()
      .reverse()
      .map(({ steps, images, stopped, ...msg }) => ({
        ...msg,
        ...(stopped && { stopped: true as const }),
        ...(steps && { steps }),
        ...(images && { images })
      }))
  }

  addChatMessage(
    conversationId: string,
    role: ChatMessage['role'],
    content: string,
    ts = Date.now(),
    extra: Pick<ChatMessage, 'steps' | 'images' | 'stopped'> = {}
  ): void {
    this.orm.transaction((tx) => {
      tx.insert(s.chatMessages)
        .values({
          conversationId,
          role,
          content,
          ts,
          steps: extra.steps?.length ? extra.steps : null,
          images: extra.images?.length ? extra.images : null,
          stopped: Boolean(extra.stopped)
        })
        .run()
      tx.update(s.conversations).set({ updatedAt: ts }).where(eq(s.conversations.id, conversationId)).run()
    })
  }
}

const toService = ({ options, ...r }: typeof s.services.$inferSelect): Service => ({
  ...r,
  options: { ...DEFAULT_SERVICE_OPTIONS, ...options }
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

const toJob = (r: typeof s.jobs.$inferSelect): Job => ({
  id: r.id,
  name: r.name,
  schedule: r.schedule,
  prompt: r.prompt,
  enabled: r.enabled,
  nextRunAt: r.nextRunAt,
  lastRunAt: r.lastRunAt,
  lastStatus: r.lastStatus,
  lastError: r.lastError,
  createdAt: r.createdAt,
  expiresAt: r.expiresAt,
  deliver: { channel: r.deliverChannel === 'telegram' ? 'telegram' : 'chat', conversationId: r.deliverConversation }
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
