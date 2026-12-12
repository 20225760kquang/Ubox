import { rmSync } from 'node:fs'
import Database from 'better-sqlite3'
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/main/desktop/db'
import * as schema from '../src/main/desktop/schema'

type Pragma = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number }

describe('schema.ts', () => {
  it('matches every column of the tables Db creates (name, type, NOT NULL, default, key)', () => {
    const file = `${process.env.TMPDIR ?? '/tmp'}/schema-${process.pid}.db`
    new Db(file).close()
    const raw = new Database(file)
    try {
      const tables = Object.values(schema) as SQLiteTable[]
      const real = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%fts%' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name)
      expect(tables.map((t) => getTableConfig(t).name).sort()).toEqual(real.sort())
      for (const table of tables) {
        const { name, columns, primaryKeys } = getTableConfig(table)
        const compositeKey = new Set(primaryKeys.flatMap((k) => k.columns.map((c) => c.name)))
        const actual = (raw.pragma(`table_info(${name})`) as Pragma[]).map((c) => ({
          column: `${name}.${c.name}`,
          type: c.type,
          // SQLite reports INTEGER PRIMARY KEY as nullable; it never is
          notNull: c.notnull === 1 || (c.pk === 1 && !compositeKey.size),
          hasDefault: c.dflt_value !== null,
          pk: c.pk > 0
        }))
        const declared = columns.map((c) => ({
          column: `${name}.${c.name}`,
          type: c.getSQLType().toUpperCase(),
          notNull: c.notNull,
          hasDefault: c.hasDefault && !c.primary, // a rowid key counts as defaulted in Drizzle
          pk: c.primary || compositeKey.has(c.name)
        }))
        expect(declared.sort((a, b) => a.column.localeCompare(b.column))).toEqual(actual.sort((a, b) => a.column.localeCompare(b.column)))
      }
    } finally {
      raw.close()
      for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true })
    }
  })
})
