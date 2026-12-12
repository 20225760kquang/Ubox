import { rmSync } from 'node:fs'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'

// Rows written the way db.ts wrote them before Drizzle (JSON as text, booleans as 0/1) must read back the same,
// and rows Drizzle writes must keep that format, since existing user databases mix both.
const file = `${process.env.TMPDIR ?? '/tmp'}/compat-${process.pid}.db`
afterEach(() => {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true })
})

describe('Db with Drizzle reads and writes the old row format', () => {
  it('reads rows written by the SQL version', () => {
    new Db(file).close()
    const raw = new Database(file)
    raw.exec(`
      INSERT INTO services (id, recipe, name, url, workspace_id, position, enabled, options) VALUES ('s1', 'facebook', 'FB', NULL, NULL, 0, 0, '{"sound":false}');
      INSERT INTO jobs (id, name, kind, schedule, prompt, enabled, created_at, deliver_channel, deliver_conversation)
        VALUES ('j1', 'Job', 'prompt', '{"kind":"interval","minutes":60,"display":"60m"}', 'do it', 1, 5, 'telegram', NULL);
      INSERT INTO job_runs (job_id, started_at, finished_at, status, output, steps) VALUES ('j1', 1, 2, 'ok', 'out', '[{"tool":"browser_open","args":{}}]');
      INSERT INTO conversations (id, title, updated_at, title_manual) VALUES ('c1', 'T', 9, 1);
      INSERT INTO chat_messages (conversation_id, role, content, ts, steps, images, stopped) VALUES ('c1', 'assistant', 'hi', 9, NULL, '["data:image/png;base64,AA"]', 1);
    `)
    raw.close()
    const db = new Db(file)
    try {
      const svc = db.getService('s1')!
      expect(svc.enabled).toBe(false)
      expect(svc.options.sound).toBe(false)
      expect(svc.options.notifications).toBe(true) // default fills what was never stored
      const job = db.getJob('j1')!
      expect(job.schedule).toEqual({ kind: 'interval', minutes: 60, display: '60m' })
      expect(job.enabled).toBe(true)
      expect(job.deliver).toEqual({ channel: 'telegram', conversationId: null })
      expect(db.listJobRuns('j1')[0].steps).toEqual([{ tool: 'browser_open', args: {} }])
      expect(db.getChat('c1')).toEqual([{ role: 'assistant', content: 'hi', ts: 9, images: ['data:image/png;base64,AA'], stopped: true }])
      expect(db.renameConversation('c1', 'auto', false)).toBe(false) // the user's title still wins
    } finally {
      db.close()
    }
  })

  it('writes JSON as plain text and booleans as 0/1', () => {
    const db = new Db(file)
    const svc = db.addService({ recipe: 'facebook', name: 'FB' })
    db.updateService(svc.id, { enabled: false, options: { sound: false } })
    db.saveJob({ id: 'j2', name: 'J', schedule: { kind: 'cron', expr: '0 8 * * *', display: '8h' }, prompt: 'p', enabled: true, nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, createdAt: 1, expiresAt: null, deliver: { channel: 'chat', conversationId: null } })
    const c = db.createConversation('x')
    db.addChatMessage(c.id, 'user', 'q', 3, { images: ['data:image/png;base64,AA'] })
    db.close()
    const raw = new Database(file)
    try {
      expect(raw.prepare('SELECT enabled, options FROM services WHERE id = ?').get(svc.id)).toMatchObject({ enabled: 0 })
      expect(JSON.parse((raw.prepare('SELECT options FROM services WHERE id = ?').get(svc.id) as { options: string }).options)).toMatchObject({ sound: false })
      expect(raw.prepare("SELECT schedule, enabled, kind FROM jobs WHERE id = 'j2'").get()).toEqual({ schedule: '{"kind":"cron","expr":"0 8 * * *","display":"8h"}', enabled: 1, kind: 'prompt' })
      expect(raw.prepare('SELECT images, steps, stopped FROM chat_messages').get()).toEqual({ images: '["data:image/png;base64,AA"]', steps: null, stopped: 0 })
    } finally {
      raw.close()
    }
  })
})
