// An import as ONE undo entry (r13-s5 requirement 3): the rows a data-set change touched, per table, before and after
// (DatasetEdit in domain/types.ts) – built from the diff the store applies, and turned back into a diff for undo (rows before)
// and redo (rows after). The store applies both like a sync (applyImport); `datasetViolations` refuses an undo or redo that
// would leave an item without its column or time range, or overlapping time ranges (I7), because a sync changed things since.
// Pure TypeScript, deterministic.

import type { Column, DatasetEdit, Id, Item, SectionEdit, TimeRange } from '../domain/types';
import { validateTimeRangeSet } from '../domain/validate';
import type { SyncDataDiff, TableDiff } from '../sync/materialize';
import { linkId, RECORD_ENTITIES, type SyncData, SYNC_LIST_OF, type SyncListKey } from '../sync/schema';

/** Every list of the data set (r13-u5w1: from the sync's register SYNC_LIST_OF, so a new table is never forgotten here). */
const TABLES: readonly SyncListKey[] = RECORD_ENTITIES.map((e) => SYNC_LIST_OF[e]);
type Table = SyncListKey;

const idOf = (table: Table, row: unknown): Id => {
  if (table === 'itemDocuments') {
    const l = row as { itemId: Id; documentId: Id };
    return linkId(l.itemId, l.documentId);
  }
  return (row as { id: Id }).id;
};

/** The edit of a diff against the data set before it: each put row with its old row (or null), each removed row with null. */
export function datasetEditOf(before: SyncData, diff: SyncDataDiff): DatasetEdit {
  const edit: DatasetEdit = {};
  for (const table of TABLES) {
    // a list a later step brought (r13-s6: assets) may be missing in data of before: empty
    const old = new Map(((before[table] as unknown[] | undefined) ?? []).map((row) => [idOf(table, row), row] as const));
    const d = (diff[table] as TableDiff<unknown> | undefined) ?? { put: [], remove: [] };
    const rows: SectionEdit<unknown>[] = [
      ...d.put.map((row) => ({ id: idOf(table, row), before: old.get(idOf(table, row)) ?? null, after: row })),
      // a removed id is one of the rows before (diffList)
      ...d.remove.map((id) => ({ id, before: old.get(id) as unknown, after: null })),
    ];
    if (rows.length) Object.assign(edit, { [table]: rows });
  }
  const keys = Object.keys(diff.settings);
  if (keys.length) {
    const was = before.settings as Record<string, unknown>;
    edit.settings = { before: Object.fromEntries(keys.map((k) => [k, was[k]])), after: { ...diff.settings } };
  }
  return edit;
}

/** The diff that brings the rows of `edit` to their state before (undo) or after (redo). */
export function datasetEditDiff(edit: DatasetEdit, direction: 'undo' | 'redo'): SyncDataDiff {
  let changes = 0;
  const table = <T>(rows: readonly SectionEdit<T>[] | undefined): TableDiff<T> => {
    const put: T[] = [];
    const remove: Id[] = [];
    for (const row of rows ?? []) {
      const target = direction === 'undo' ? row.before : row.after;
      if (target) put.push(target);
      else remove.push(row.id);
    }
    changes += put.length + remove.length;
    return { put, remove };
  };
  const settingsSide = edit.settings ? (direction === 'undo' ? edit.settings.before : edit.settings.after) : {};
  // a setting that was missing before goes back to missing: left out (the stored settings keep their value)
  const settings = Object.fromEntries(Object.entries(settingsSide).filter(([, v]) => v !== undefined));
  changes += Object.keys(settings).length;
  const lists = {} as Record<Table, TableDiff<unknown>>;
  for (const key of TABLES) lists[key] = table((edit as Record<string, SectionEdit<unknown>[] | undefined>)[key]);
  return { ...lists, settings, changes } as SyncDataDiff;
}

/**
 * What would be wrong after applying `diff` to the columns, time ranges and items now: overlapping time ranges (I7), an item in a
 * column or time range that is gone. Empty = fine.
 */
export function datasetViolations(now: { columns: readonly Column[]; timeRanges: readonly TimeRange[]; items: Readonly<Record<Id, Item>> }, diff: SyncDataDiff): string[] {
  const apply = <T extends { id: Id }>(list: readonly T[], d: TableDiff<T>): T[] => {
    const drop = new Set([...d.remove, ...d.put.map((t) => t.id)]);
    return [...list.filter((t) => !drop.has(t.id)), ...d.put];
  };
  const columns = new Set(apply(now.columns, diff.columns).map((c) => c.id));
  const ranges = apply(now.timeRanges, diff.timeRanges);
  const rangeIds = new Set(ranges.map((t) => t.id));
  const out = validateTimeRangeSet(ranges).map((e) => e.message);
  const items = apply(Object.values(now.items), diff.items);
  if (items.some((i) => !columns.has(i.columnId))) out.push('Elemente liegen inzwischen in einer Spalte, die es dann nicht mehr gäbe');
  if (items.some((i) => i.timeRangeId !== undefined && !rangeIds.has(i.timeRangeId))) out.push('Elemente liegen inzwischen in einem Zeitbereich, den es dann nicht mehr gäbe');
  return out;
}

/** Rough size of an edit (its JSON in characters) – the import keeps an undo entry only up to IMPORT_UNDO_MAX_CHARS. */
export function datasetEditSize(edit: DatasetEdit): number {
  return JSON.stringify(edit).length;
}
