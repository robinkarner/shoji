// The repository contract (repositoryContract.ts) against the native adapter (createRepository.native.ts, r12fs/fs10 – the
// rebuild of the document index „in Dexie und im nativen Adapter“): Drizzle's expo-sqlite driver over an in-memory SQLite of
// node:sqlite (built into Node 24 – no package), the tables made by the SQL files of drizzle/ in journal order as on the device.
// The shim gives node:sqlite the few synchronous calls of expo-sqlite that the driver uses (prepareSync, executeSync,
// executeForRawResultSync); expo-sqlite itself is never loaded (db.native.ts is mocked – the adapter gets its database passed).

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// the driver alone: the package's index also loads its React hook, which imports expo-sqlite
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { describe, it, vi } from 'vitest';

// the adapter pulls Drizzle's driver, never expo-sqlite (db.native is mocked below; vi.mock is hoisted above the imports)
import { createRepository } from '../../src/core/store/createRepository.native';
import type { Repository } from '../../src/core/store/repository';
import * as schema from '../../src/core/store/schema';

import { describeRepositoryContract } from './repositoryContract';

vi.mock('../../src/core/store/db.native', () => ({
  getDb: () => {
    throw new Error('no device database in tests: pass one to createRepository');
  },
  getSqlite: () => {
    throw new Error('no device database in tests');
  },
}));

type Row = Record<string, unknown>;
interface Statement {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  columns(): unknown[];
  setReturnArrays(enabled: boolean): void;
}
interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): Statement;
}

/** node:sqlite when this Node has it (columns() and setReturnArrays need 24); else the suite is skipped with a note. */
function loadSqlite(): { DatabaseSync: new (path: string) => SqliteDb } | undefined {
  try {
    const mod = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDb };
    const probe = new mod.DatabaseSync(':memory:').prepare('SELECT 1');
    return typeof probe.columns === 'function' && typeof probe.setReturnArrays === 'function' ? mod : undefined;
  } catch {
    return undefined;
  }
}
const sqlite = loadSqlite();

const drizzleDir = fileURLToPath(new URL('../../drizzle/', import.meta.url));
const journal = JSON.parse(readFileSync(`${drizzleDir}meta/_journal.json`, 'utf8')) as { entries: { idx: number; tag: string }[] };
const migrations = journal.entries.flatMap((e) =>
  readFileSync(`${drizzleDir}${e.tag}.sql`, 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean),
);

/** The synchronous part of expo-sqlite's SQLiteDatabase that drizzle-orm/expo-sqlite calls, on node:sqlite. */
function expoShim(db: SqliteDb) {
  return {
    prepareSync(sql: string) {
      const stmt = db.prepare(sql);
      const returnsRows = stmt.columns().length > 0;
      return {
        executeSync(params: unknown[] = []) {
          if (returnsRows) {
            stmt.setReturnArrays(false);
            const rows = stmt.all(...params) as Row[];
            return { changes: 0, lastInsertRowId: 0, getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
          }
          const r = stmt.run(...params);
          return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid), getAllSync: () => [], getFirstSync: () => null };
        },
        executeForRawResultSync(params: unknown[] = []) {
          stmt.setReturnArrays(true);
          const rows = stmt.all(...params);
          return { getAllSync: () => rows };
        },
        finalizeSync() {},
      };
    },
    execSync(sql: string) {
      db.exec(sql);
    },
  };
}

if (sqlite) {
  const raw = new WeakMap<Repository, SqliteDb>();
  describeRepositoryContract(
    'nativ (Drizzle über node:sqlite)',
    () => {
      const db = new sqlite.DatabaseSync(':memory:');
      for (const stmt of migrations) db.exec(stmt);
      const repo = createRepository(drizzle(expoShim(db) as never, { schema }));
      raw.set(repo, db);
      return repo;
    },
    async (repo, id, preview) => {
      raw.get(repo)?.prepare('UPDATE document_meta SET preview = ? WHERE id = ?').run(preview, id);
    },
  );
} else {
  describe('Repository-Vertrag: nativ', () => {
    it.skip('skipped: this Node has no node:sqlite with columns() and setReturnArrays (Node 24 needed)', () => undefined);
  });
}
