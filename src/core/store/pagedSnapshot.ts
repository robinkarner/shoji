// Reading the tables of a backup page by page on one SQLite connection (r13-k3, R13-K3-B2; 23b requirement 3 „je Tabelle bzw. je
// 200 Dokumente ein eigener Task“): every page in its own step of the backup run, and still ONE consistent snapshot – the
// connection's count of changes (SQLite total_changes()) is the same before and after the read, else the read starts again (the app
// wrote in between; every write of the app goes over this one connection). After `attempts` such reads it reads once more in a
// single step (no write of the app comes between two statements of one task). Pure TypeScript with a port (the native adapter is
// src/platform/backups/tables.ts), so Vitest drives it with a fake connection that changes between pages.

/** One SQLite connection as the snapshot reads it. */
export interface PagedSource {
  /**
   * Rows of `table` with a rowid above `after`, at most `limit`, in rowid order – each with its rowid under ROWID_KEY; undefined =
   * no such table (one a later migration adds).
   */
  page(table: string, after: number, limit: number): Record<string, unknown>[] | undefined;
  /** The connection's count of changes so far (SQLite total_changes()). */
  changes(): number;
}

/** The key under which a page carries each row's rowid (removed from the rows the snapshot returns). */
export const ROWID_KEY = '__app_rowid';

/** Paged reads before the one read in a single step. */
export const SNAPSHOT_ATTEMPTS = 3;

export interface PagedSnapshot {
  tables: Record<string, Record<string, unknown>[]>;
  /** Reads it took (1 = the first was consistent). */
  reads: number;
  /** true = the paged reads kept being changed, the last read went in one step. */
  whole: boolean;
}

/**
 * Every row of `tables` in pages of `sizeOf(table)` rows, each page after `step()` (one task each); consistent as described in the
 * head comment. A missing table gives an empty list.
 */
export async function readPagedSnapshot(
  src: PagedSource,
  tables: readonly string[],
  sizeOf: (table: string) => number,
  step: () => Promise<void>,
  attempts: number = SNAPSHOT_ATTEMPTS,
): Promise<PagedSnapshot> {
  const readAll = async (paged: boolean) => {
    const out: Record<string, Record<string, unknown>[]> = {};
    for (const table of tables) {
      const size = paged ? Math.max(1, sizeOf(table)) : Number.MAX_SAFE_INTEGER;
      const rows: Record<string, unknown>[] = [];
      let after = Number.MIN_SAFE_INTEGER;
      for (;;) {
        if (paged) await step();
        const page = src.page(table, after, size);
        if (!page) break;
        for (const r of page) {
          const { [ROWID_KEY]: rowid, ...row } = r;
          rows.push(row);
          after = Number(rowid);
        }
        if (page.length < size) break;
      }
      out[table] = rows;
    }
    return out;
  };
  for (let read = 1; read <= attempts; read++) {
    const before = src.changes();
    const result = await readAll(true);
    if (src.changes() === before) return { tables: result, reads: read, whole: false };
  }
  await step();
  return { tables: await readAll(false), reads: attempts + 1, whole: true };
}
