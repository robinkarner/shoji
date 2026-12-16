// The tables of a backup on iOS/Android (r13-k3): every table the bundle needs, read with the synchronous SQLite API page by page
// (R13-K3-B2) – each page of the part size (backups.ts pageRowsOfTable) in its own step of the run, converted to the records the
// bundle reads right there (nativeGate.ts sqliteRowsToTables), so no task reads or converts a whole table. The read is still one
// consistent snapshot: core/store/pagedSnapshot.ts compares the connection's count of changes (total_changes()) before and after
// and reads again when the app wrote in between; after three such reads once in a single task. Every write of the app goes over
// this one connection (db.native.ts getSqlite). The web reads in pages inside one read transaction instead: tables.web.ts. The time
// of a page on a device is not measured yet (Handtest H-50).

import { getSqlite } from '@/core/store/db.native';
import { NATIVE_TABLES, sqliteRowsToTables } from '@/core/store/nativeGate';
import { pageRowsOfTable } from '@/core/store/backups';
import { type PagedSource, readPagedSnapshot, ROWID_KEY } from '@/core/store/pagedSnapshot';

/** Rows of every table of the backup and the version of the data (the number of applied migrations, as nativeGate counts). */
export async function readBackupTables(step: () => Promise<void> = async () => undefined): Promise<{ version: number; tables: Record<string, unknown[]> }> {
  const sqlite = getSqlite();
  const source: PagedSource = {
    page(table, after, limit) {
      let raw: Record<string, unknown>[];
      try {
        raw = sqlite.getAllSync<Record<string, unknown>>(`SELECT rowid AS "${ROWID_KEY}", * FROM "${table}" WHERE rowid > ? ORDER BY rowid LIMIT ?`, [after, limit]);
      } catch {
        return undefined; // a table a later migration adds
      }
      const rowids = raw.map((r) => r[ROWID_KEY]);
      const rows = sqliteRowsToTables({ [table]: raw.map(({ [ROWID_KEY]: _rowid, ...r }) => r) })[table] as Record<string, unknown>[];
      return rows.map((r, i) => ({ ...r, [ROWID_KEY]: rowids[i] }));
    },
    changes: () => Number(sqlite.getFirstSync<{ n: number }>('SELECT total_changes() AS n')?.n ?? 0),
  };
  const { tables } = await readPagedSnapshot(source, NATIVE_TABLES, pageRowsOfTable, step);
  let version = 0;
  try {
    version = Number(sqlite.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM __drizzle_migrations')?.n ?? 0);
  } catch {
    // no migrations table: version 0
  }
  return { version, tables };
}
