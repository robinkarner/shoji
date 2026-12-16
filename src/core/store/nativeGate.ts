// Backup before the native migrations (r12s/p13 requirement 0 on iOS/Android; P13-B5 of the early check): the native data are
// SQLite with Drizzle migrations (drizzle/migrations.js, run by DbGate.native.tsx). Before a pending migration lifts Robin's data,
// the gate takes the same backup as the web (upgradeGate, „vor-hebung-v<alt>-v<neu>“, at most three). The pure parts live here:
// which migrations are pending, and the raw SQLite rows turned into the shape the backup bundle reads (the domain fields of the
// version the data are in – read with SELECT *, since the current schema may name columns the old data do not have yet).

/** Version of the native data: the number of migrations applied; the code's version: the number in the journal. */
interface NativeMigrationState {
  from: number;
  to: number;
  /** A migration is pending on data that exist: back up first. A fresh database (nothing applied yet) has nothing to back up. */
  pending: boolean;
}

/**
 * `lastApplied` = created_at of the newest row of `__drizzle_migrations` (Drizzle stores the migration's folder time there and
 * applies every journal entry with a later `when`), null when the table is missing (fresh database); `journalWhens` = the
 * journal's `when` values in order.
 */
export function nativeMigrationState(lastApplied: number | null, journalWhens: readonly number[]): NativeMigrationState {
  const to = journalWhens.length;
  const from = lastApplied === null ? 0 : journalWhens.filter((w) => w <= lastApplied).length;
  return { from, to, pending: from > 0 && from < to };
}

/** The tables a native backup reads (the same names as the Dexie stores). */
export const NATIVE_TABLES = ['items', 'columns', 'time_ranges', 'settings', 'undo_log', 'documents', 'item_documents', 'canvases', 'canvas_cards', 'assets', 'labels', 'recurrences', 'recurrence_days', 'canvas_edges'] as const;

const camel = (key: string) => key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/** JSON columns of the domain records (stored as text natively). */
const JSON_COLUMNS: Readonly<Record<string, readonly string[]>> = { columns: ['slots'], assets: ['preview', 'origin'], recurrences: ['weekdays', 'pause', 'goal'] };

/** Boolean columns of the domain records (stored as 0/1 natively, r12c/p17a: a card's `collapsed`; r13-u5w1: `counts`, `skipped`). */
const BOOLEAN_COLUMNS: Readonly<Record<string, readonly string[]>> = { canvas_cards: ['collapsed'], recurrences: ['counts'], recurrence_days: ['skipped'] };

/**
 * Raw SQLite rows → the records the backup bundle reads (backupBundleFromTables): snake_case columns to the domain's camelCase,
 * NULL to an absent field, JSON columns of domain records parsed (a broken value is left out). The settings table and the undo
 * log keep their raw shape (key/value text; the undo payload as stored) – the bundle reads them as they are.
 */
export function sqliteRowsToTables(raw: Readonly<Record<string, readonly Record<string, unknown>[]>>): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const [table, rows] of Object.entries(raw)) {
    if (table === 'settings' || table === 'undo_log') {
      out[table] = rows.map((r) => ({ ...r }));
      continue;
    }
    const json = JSON_COLUMNS[table] ?? [];
    const bools = BOOLEAN_COLUMNS[table] ?? [];
    out[table] = rows.map((r) => {
      const rec: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (v === null || v === undefined) continue;
        if (bools.includes(k)) {
          rec[camel(k)] = v === true || v === 1 || v === '1';
          continue;
        }
        if (json.includes(k) && typeof v === 'string') {
          try {
            rec[camel(k)] = JSON.parse(v);
          } catch {
            // a broken JSON value is left out (the backup keeps the rest of the row)
          }
          continue;
        }
        rec[camel(k)] = v;
      }
      return rec;
    });
  }
  return out;
}
