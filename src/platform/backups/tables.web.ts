// The tables of a backup in the web (r13-k3): every table the bundle needs, read in ONE read-only transaction – a consistent
// snapshot, even when the user acts in between – in pages of the part size (backups.ts partRowsOf, by the primary key), so that
// each page arrives in its own task and no single step deserialises a whole table. Writes of the app wait for the transaction
// (IndexedDB orders them after it); they are in memory at once, so nothing on screen waits. The native app takes tables.ts.

import { Dexie, type IndexableType } from 'dexie';

import { BUNDLE_LIST_OF_TABLE, BUNDLE_SIDE_TABLES } from '@/core/store/backup';
import { pageRowsOfTable } from '@/core/store/backups';
import { getDb } from '@/core/store/db';

/**
 * Rows of every table of the backup and the version of the database (`db`: the app's main database; tests pass their own). The run's
 * `step` is not awaited here: a read transaction of IndexedDB ends when a task of it waits for anything else, and its pages already
 * arrive in tasks of their own (the native read takes a step per page instead, tables.ts).
 */
export async function readBackupTables(_step?: () => Promise<void>, db: Dexie = getDb()): Promise<{ version: number; tables: Record<string, unknown[]> }> {
  if (!db.isOpen()) await db.open();
  const present = new Set(db.tables.map((t) => t.name));
  const names = [...Object.keys(BUNDLE_LIST_OF_TABLE), ...BUNDLE_SIDE_TABLES].filter((n) => present.has(n));
  const tables: Record<string, unknown[]> = {};
  await db.transaction('r', names, async () => {
    for (const name of names) {
      const table = db.table(name);
      const keyPath = table.schema.primKey.keyPath as string | string[];
      const size = pageRowsOfTable(name);
      const rows: unknown[] = [];
      let last: IndexableType | undefined;
      for (;;) {
        const page = last === undefined ? await table.orderBy(':id').limit(size).toArray() : await table.where(':id').above(last).limit(size).toArray();
        for (const row of page) rows.push(row);
        if (page.length < size) break;
        last = Dexie.getByKeyPath(page[page.length - 1], keyPath) as IndexableType;
      }
      tables[name] = rows;
    }
  });
  return { version: db.verno, tables };
}
