// Spalten-Regeln (Plan §6.2/§6.5): höchstens acht Spalten, neue Spalte bekommt die erste freie Kategoriefarbe.
// Reines TypeScript, deterministisch.

import { byOrderThenId } from './order';
import { CATEGORY_COLOR_KEYS, type CategoryColorKey, type Column } from './types';

export const MAX_COLUMNS = 8;

/**
 * Recovery column (r13-s1b requirement 2, DMG-07): an item that, after merging, lies in a column deleted at the same time on
 * another device lands here instead of vanishing. Fixed id and fixed time stamps (like the default pinboard, ADR 0014 no. 3):
 * every device derives the same record, older than any change of a person. It exists only while an item needs it; once a person
 * changes it (name, colour, order), it is synced as an ordinary column.
 */
export const RECOVERED_COLUMN_ID = 'spalte-wiederhergestellt';
export const RECOVERED_COLUMN_NAME = 'Wiederhergestellt';
export const RECOVERED_COLUMN_AT = 0;

/** The recovery column as a record, placed at `order` (after the other columns). */
export function recoveredColumn(order: number): Column {
  return { id: RECOVERED_COLUMN_ID, name: RECOVERED_COLUMN_NAME, colorKey: 'olive', order, createdAt: RECOVERED_COLUMN_AT, updatedAt: RECOVERED_COLUMN_AT };
}

/**
 * The recovery column when nothing needs it (R13-S1B-H1 b): no item lies in it (`inUse` false) and no person changed it (its
 * fixed stamp). Such a column came as a record – an upload of the whole state, an import file – and goes like the derived one.
 */
export function isIdleRecoveryColumn(column: Pick<Column, 'id' | 'updatedAt'>, inUse: boolean): boolean {
  return !inUse && column.id === RECOVERED_COLUMN_ID && column.updatedAt === RECOVERED_COLUMN_AT;
}

/** Erste Kategoriefarbe, die keine der Spalten nutzt; sind alle vergeben, die am seltensten genutzte (bei Gleichstand die erste). */
export function nextColumnColorKey(columns: readonly { colorKey: CategoryColorKey }[]): CategoryColorKey {
  const counts = new Map<CategoryColorKey, number>();
  for (const c of columns) counts.set(c.colorKey, (counts.get(c.colorKey) ?? 0) + 1);
  let best: CategoryColorKey = CATEGORY_COLOR_KEYS[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const key of CATEGORY_COLOR_KEYS) {
    const n = counts.get(key) ?? 0;
    if (n < bestCount) {
      best = key;
      bestCount = n;
    }
  }
  return best;
}

export function canAddColumn(columnCount: number): boolean {
  return columnCount < MAX_COLUMNS;
}

/**
 * One rule for removing a column, in the board's edit mode and in the column manager alike (Sammel-Nachbesserung Los B, P12-B5):
 * the last VISIBLE column stays – the board would show no lane any more –, so does the only column; a hidden column may go as
 * long as a visible one stays. Before, the manager locked only the very last column and the board the last visible one.
 */
export function canRemoveColumn(hidden: boolean, visibleCount: number, total: number): boolean {
  return total > 1 && (hidden || visibleCount > 1);
}

/** The text a press on a locked removal shows (board: the lock instead of the X; manager: the disabled bin). */
export const LAST_COLUMN_REMOVE_HINT = 'Die letzte sichtbare Spalte bleibt – mindestens eine Spalte braucht das Board';

/** Where the elements of a removed column may go („wohin?“): the other columns in their order, a hidden one marked as such. */
export function removalTargets<C extends { id: string; order: number }>(columns: readonly C[], hiddenIds: readonly string[], id: string): { column: C; hidden: boolean }[] {
  return [...columns]
    .sort(byOrderThenId)
    .filter((c) => c.id !== id)
    .map((column) => ({ column, hidden: hiddenIds.includes(column.id) }));
}

/**
 * Neue Spalte an einer Stelle einfügen (Spalten-Bearbeitungsmodus, „+“ zwischen den Spalten): `index` ist die neue Position in
 * der Reihenfolge nach `order` (0 = ganz links, Länge = ganz rechts). Rückgabe: die neue Spalte mit `order = index` und alle
 * Spalten, deren `order` sich verschiebt (lückenlos 0..n), nur geänderte – bereit für putColumns. Deterministisch: der
 * Zeitstempel kommt von außen.
 */
export function insertColumnAt<C extends { id: string; order: number; updatedAt: number }>(columns: readonly C[], index: number, fresh: C, now: number): C[] {
  const sorted = [...columns].sort(byOrderThenId);
  const at = Math.max(0, Math.min(index, sorted.length));
  const next: C[] = [...sorted.slice(0, at), fresh, ...sorted.slice(at)];
  return next.flatMap((c, i) => {
    if (c === fresh) return [{ ...c, order: i }];
    return c.order === i ? [] : [{ ...c, order: i, updatedAt: now }];
  });
}

/** A column's `order` before and after a move – what the undo entry of the move keeps (r12s/p12). */
interface ColumnOrderChange {
  id: string;
  before: number;
  after: number;
}

/**
 * Move one column to `toIndex` in the order by `order` (r12s/p12: drag a column head in the edit mode, the arrows of the column
 * manager): the others close up, all are numbered 0..n-1 without gaps afterwards. Returns only the columns whose `order` changes
 * (empty: nothing to do – unknown id, or the column is already there). Ties in `order` keep the given order (stable sort).
 */
export function moveColumnOrders(columns: readonly { id: string; order: number }[], id: string, toIndex: number): ColumnOrderChange[] {
  const sorted = [...columns].sort(byOrderThenId);
  const from = sorted.findIndex((c) => c.id === id);
  if (from < 0) return [];
  const moved = sorted[from];
  const rest = sorted.filter((c) => c !== moved);
  const at = Math.max(0, Math.min(Math.round(toIndex), rest.length));
  const next = [...rest.slice(0, at), moved, ...rest.slice(at)];
  return next.flatMap((c, i) => (c.order === i ? [] : [{ id: c.id, before: c.order, after: i }]));
}
