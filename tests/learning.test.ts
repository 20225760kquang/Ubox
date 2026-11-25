import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'
import { buildFilterPrompt, MAX_PLAYBOOK_CHARS, parseFilter } from '../src/main/agent/filter'
import { buildReviewPrompt, parseReview } from '../src/main/agent/learning'

describe('parseFilter', () => {
  it('keeps valid 1-based indexes and drops the report when nothing is kept', () => {
    expect(parseFilter('```json\n{"keep":[3,1,1,9,"2"],"report":"- a"}\n```', 3)).toEqual({ keep: [0, 1, 2], report: '- a' })
    expect(parseFilter('{"keep":[],"report":"rác"}', 3)).toEqual({ keep: [], report: '' })
    expect(() => parseFilter('Không có bài nào', 3)).toThrow()
    // raw line breaks inside the report string, as models often write it
    expect(parseFilter('{"keep":[1,2],\n "report":"- a\n- b\t\\"x\\""}', 2)).toEqual({ keep: [0, 1], report: '- a\n- b\t"x"' })
  })
  it('puts the learned playbook before the posts', () => {
    const p = buildFilterPrompt({ topic: 'học bổng', playbook: '- chỉ thạc sĩ', posts: ['A', 'B'] })
    expect(p.indexOf('- chỉ thạc sĩ')).toBeLessThan(p.indexOf('### Bài 1'))
  })
})

describe('parseReview', () => {
  it('accepts a bounded playbook or no change', () => {
    expect(parseReview('{"playbook":"- a","reason":"r"}')).toEqual({ playbook: '- a', reason: 'r' })
    expect(parseReview('{"playbook":null,"reason":"chưa đủ căn cứ"}').playbook).toBeNull()
    expect(() => parseReview(JSON.stringify({ playbook: 'x'.repeat(MAX_PLAYBOOK_CHARS + 1), reason: '' }))).toThrow()
  })
  it('shows the reviewer verdicts and notes only', () => {
    const p = buildReviewPrompt('Theo dõi group', '', [{ verdict: -1, note: 'không cần quảng cáo', at: 0 }])
    expect(p).toContain('👎 không hữu ích: "không cần quảng cáo"')
  })
})

describe('memory storage', () => {
  it('upgrades a database from before this feature and indexes its old chats and reports', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ubox-')), 'old.db')
    const old = new Database(path)
    old.exec(`CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE chat_messages (id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE jobs (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, schedule TEXT, prompt TEXT NOT NULL DEFAULT '',
        service_id TEXT, url TEXT, topic TEXT NOT NULL DEFAULT '', source TEXT, keyword TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
        next_run_at INTEGER, last_run_at INTEGER, last_status TEXT, last_error TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE job_runs (id INTEGER PRIMARY KEY, job_id TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL,
        status TEXT NOT NULL, output TEXT NOT NULL DEFAULT '', note TEXT);
      INSERT INTO conversations VALUES ('c1', 'Hỏi lịch', 1);
      INSERT INTO chat_messages (conversation_id, role, content, ts) VALUES ('c1', 'user', 'Lịch họp CLB tuần sau thế nào?', 1);
      INSERT INTO jobs (id, name, kind, prompt, created_at) VALUES ('j', 'Group', 'prompt', 'x', 1);
      INSERT INTO job_runs (job_id, started_at, finished_at, status, output) VALUES ('j', 1, 2, 'ok', '- Học bổng Chevening mở đơn');`)
    old.close()

    const db = new Db(path)
    expect(db.getJob('j')).toMatchObject({ playbook: '', proposal: null })
    expect(db.searchMemory('hop')).toMatchObject([{ kind: 'chat', title: 'Hỏi lịch' }])
    expect(db.searchMemory('chevening')).toMatchObject([{ kind: 'report', title: 'Group' }])
    db.addChatMessage('c1', 'assistant', 'Chevening hạn tháng 12', 5)
    expect(db.searchMemory('chevening').map((h) => h.kind)).toEqual(['chat', 'report'])
    const runId = db.listJobRuns('j')[0].id
    db.setRunFeedback(runId, -1, 'không cần', 9)
    expect(db.pendingFeedback('j')).toEqual([{ runId, verdict: -1, note: 'không cần', at: 9 }])
    db.close()
  })
})
