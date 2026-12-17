// An import as ONE undo entry (r13-s5 requirement 3): the rows a data-set change touched, per table, before and after
// (DatasetEdit in domain/types.ts) – built from the diff the store applies, and turned back into a diff for undo (rows before)
// and redo (rows after). The store applies both like a sync (applyImport); `datasetViolations` refuses an undo or redo that
// would leave an item without its column or time range, or overlapping time ranges (I7), because a sync changed things since.
// Pure TypeScript, deterministic.

import type { Asset, Column, DatasetEdit, Id, Item, SectionEdit, Settings, TimeRange } from '../domain/types';
import { validateTimeRangeSet } from '../domain/validate';
import type { SyncDataDiff, TableDiff } from '../sync/materialize';
import { linkId, RECORD_ENTITIES, type SyncData, SYNC_LIST_OF, type SyncListKey } from '../sync/schema';
import { byId, guardedMemoryRows, guardedSettingsPatch } from './rowMerge';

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
 * R14-WN1-B3 (W1-4): the rows as an import's entry left them – the bases of its guarded undo (each row after the import) or redo
 * (each row before it), per list; a row the entry created or removed on that side has none. `settings`: the keys as it left them.
 */
export interface DatasetBases {
  lists: Partial<Record<SyncListKey, readonly unknown[]>>;
  settings: Record<string, unknown>;
}

/** The bases of an import's undo or redo (DatasetBases). */
export function datasetEditBases(edit: DatasetEdit, direction: 'undo' | 'redo'): DatasetBases {
  const lists: Partial<Record<SyncListKey, unknown[]>> = {};
  for (const table of TABLES) {
    const rows = (edit as Record<string, SectionEdit<unknown>[] | undefined>)[table] ?? [];
    const left = rows.flatMap((row) => {
      const source = direction === 'undo' ? row.after : row.before;
      return source ? [source] : [];
    });
    if (left.length) lists[table] = left;
  }
  const side = edit.settings ? (direction === 'undo' ? edit.settings.after : edit.settings.before) : {};
  return { lists, settings: { ...side } };
}

/** The base rows of one list (DatasetBases), typed. */
export function basesIn<T>(bases: DatasetBases, list: SyncListKey): readonly T[] {
  return (bases.lists[list] ?? []) as readonly T[];
}

/** What memory holds of the lists guardedDiffOnMemory works out (the store's state). */
export interface DatasetMemory {
  items: Readonly<Record<Id, Item>>;
  columns: readonly Column[];
  timeRanges: readonly TimeRange[];
  assets: ReadonlyMap<Id, Asset>;
  settings: Settings;
}

/**
 * R14-WN1-B3, RV-W1-6: the part of an import's undo or redo that memory takes – what the guarded write will keep, worked out on
 * memory's rows: a row put field by field where memory still shows its base, removed only while memory shows it as its base (else
 * it stays, as another tab changed it), a setting only while memory shows it as the entry left it. Items, columns, time ranges,
 * media and settings; pinboards and the rows of data stage v6 take theirs in their slices, documents and links after the write.
 * `skipped`: something stays as memory shows it changed since (the toast says so).
 */
export function guardedDiffOnMemory(memory: DatasetMemory, diff: SyncDataDiff, bases: DatasetBases): { diff: SyncDataDiff; skipped: boolean } {
  let skipped = false;
  const table = <T extends { id: Id }>(rows: Iterable<T>, d: TableDiff<T>, list: SyncListKey): TableDiff<T> => {
    const out = guardedMemoryRows(byId([...rows]), d.put, byId(basesIn<T>(bases, list)), d.remove);
    if (out.skipped) skipped = true;
    return { put: out.put, remove: out.remove };
  };
  const kept = guardedSettingsPatch(memory.settings as unknown as Record<string, unknown>, bases.settings, diff.settings as Record<string, unknown>);
  if (kept.skipped) skipped = true;
  const settings = kept.patch;
  return {
    diff: {
      ...diff,
      items: table(Object.values(memory.items), diff.items, 'items'),
      columns: table(memory.columns, diff.columns, 'columns'),
      timeRanges: table(memory.timeRanges, diff.timeRanges, 'timeRanges'),
      assets: table(memory.assets.values(), diff.assets, 'assets'),
      settings: settings as SyncDataDiff['settings'],
    },
    skipped,
  };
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
