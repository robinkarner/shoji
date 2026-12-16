// The default columns and time ranges of a data set, told apart from the person's own (r13-sr1, Auftrag runde13-release-1.0 Paket
// SR1 requirement 5: compared without ids and time stamps with core/domain/defaults.ts), and a data set without its unchanged
// default records (`withoutUnchangedDefaults`), by one of two rules:
// - 'join' (a device joins a workspace with data of its own, ownData.ts): never takes them over. What lies in such a column moves
//   to the target's column of the same name, else the one at the same place, else the first (an item needs a column); what lies
//   in such a time range moves to the target's range with the same from–to, else the one it overlaps most, else it loses the range
//   and keeps its day – never to a range at another time of day (R13-SR1-B1 b).
// - 'import' (a file or a backup comes in with „Zusammenführen“, importModes.ts planImport … 'merge'; the way for the data of the
//   old iPad app): drops a default record only when the target has a counterpart – a column of the same name, a time range with
//   the same or an overlapping from–to – and moves what lies in it there; without one the record comes in as before r13-sr1, so a
//   default column or time range deleted here comes back from an own backup with its items (R13-SR1-B1 a).
// Pure TypeScript, deterministic.

import { RECOVERED_COLUMN_AT, RECOVERED_COLUMN_ID } from '../domain/columns';
import { DEFAULT_COLUMNS, DEFAULT_TIME_RANGES } from '../domain/defaults';
import { minutesOf } from '../domain/isoWeek';
import { byOrderThenId } from '../domain/order';
import type { Column, Id, TimeRange } from '../domain/types';
import type { ExportBundle } from '../store/repository';

/** A column exactly like a default one – name and colour, without compartments; id, place and time stamps do not count. */
export function isDefaultColumn(c: Column): boolean {
  if ((c.slots?.length ?? 0) > 0 || c.slotMode !== undefined) return false;
  return DEFAULT_COLUMNS.some((d) => d.name === c.name && d.colorKey === c.colorKey);
}

/** A time range exactly like a default one – name, from and to, no colour of its own; id and place do not count. */
export function isDefaultTimeRange(t: TimeRange): boolean {
  if (t.colorKey !== undefined) return false;
  return DEFAULT_TIME_RANGES.some((d) => d.name === t.name && d.from === t.from && d.to === t.to);
}

/** The recovery column as a derived record nobody changed (it comes and goes with the sync, never the person's). */
const idleRecovery = (c: Column) => c.id === RECOVERED_COLUMN_ID && c.updatedAt === RECOVERED_COLUMN_AT;

/** The columns are the defaults in their order (ids and time stamps aside; an idle recovery column does not count). */
export function isDefaultColumnList(columns: readonly Column[]): boolean {
  const list = columns.filter((c) => !idleRecovery(c)).sort(byOrderThenId);
  return list.length === DEFAULT_COLUMNS.length && list.every((c, i) => isDefaultColumn(c) && c.name === DEFAULT_COLUMNS[i].name);
}

/** The time ranges are the defaults in their order (ids aside). */
export function isDefaultTimeRangeList(ranges: readonly TimeRange[]): boolean {
  const list = [...ranges].sort(byOrderThenId);
  return list.length === DEFAULT_TIME_RANGES.length && list.every((t, i) => isDefaultTimeRange(t) && t.from === DEFAULT_TIME_RANGES[i].from);
}

const norm = (s: string) => s.trim().toLowerCase();

/** Minutes two time ranges share (0: none – they only touch or lie apart). */
function sharedMinutes(a: TimeRange, b: TimeRange): number {
  return Math.max(0, Math.min(minutesOf(a.to), minutesOf(b.to)) - Math.max(minutesOf(a.from), minutesOf(b.from)));
}

/**
 * The target's counterpart of a default time range: the same from–to, else the one it overlaps most (the earlier on a tie); none
 * when no target range shares a minute with it. Never by name or place: a range at another time of day would put a 14:00
 * appointment into the evening (R13-SR1-B1 b).
 */
function rangeCounterpart(own: TimeRange, targets: readonly TimeRange[]): Id | undefined {
  const same = targets.find((x) => x.from === own.from && x.to === own.to);
  if (same) return same.id;
  let best: TimeRange | undefined;
  let most = 0;
  for (const x of targets) {
    const shared = sharedMinutes(own, x);
    if (shared > most) {
      best = x;
      most = shared;
    }
  }
  return best?.id;
}

/**
 * How `withoutUnchangedDefaults` treats a default record the target has no counterpart for: 'join' drops it anyway (requirement 5:
 * never the joining device's defaults – a column's items go to the one at the same place, else the first; a time range's items
 * lose the range), 'import' keeps it (the merge brings it in, as before r13-sr1).
 */
export type DefaultsRule = 'join' | 'import';

/**
 * `own` without its unchanged default columns and time ranges (see the rules at the top), every reference moved to the target's
 * record. A default record the target holds under the same id (both data sets of one history: an own export, a backup, devices
 * synced before) stays: the merge decides by id. Without any column in the target the default columns stay (an item needs one).
 */
export function withoutUnchangedDefaults(own: ExportBundle, target: { columns: readonly Column[]; timeRanges: readonly TimeRange[] }, rule: DefaultsRule): ExportBundle {
  const targetColumns = target.columns.filter((c) => !idleRecovery(c)).sort(byOrderThenId);
  const targetRanges = [...target.timeRanges].sort(byOrderThenId);
  const ownColumns = [...own.columns].sort(byOrderThenId);
  const ownRanges = [...own.timeRanges].sort(byOrderThenId);
  const columnTo = new Map<Id, Id>();
  const rangeTo = new Map<Id, Id | undefined>();
  if (targetColumns.length > 0) {
    for (const c of ownColumns) {
      if (!isDefaultColumn(c) || targetColumns.some((t) => t.id === c.id)) continue;
      const to = targetColumns.find((t) => norm(t.name) === norm(c.name)) ?? (rule === 'join' ? (targetColumns[ownColumns.indexOf(c)] ?? targetColumns[0]) : undefined);
      if (to) columnTo.set(c.id, to.id);
    }
  }
  for (const t of ownRanges) {
    if (!isDefaultTimeRange(t) || targetRanges.some((x) => x.id === t.id)) continue;
    const to = rangeCounterpart(t, targetRanges);
    if (to !== undefined || rule === 'join') rangeTo.set(t.id, to);
  }
  if (columnTo.size === 0 && rangeTo.size === 0) return own;
  const column = (id: Id) => columnTo.get(id) ?? id;
  /** A record with its time range reference moved, or without it when the range went. */
  const withRange = <T extends object, K extends keyof T>(record: T, key: K, id: Id | undefined): T => {
    const next = { ...record };
    if (id === undefined) delete next[key];
    else (next as Record<K, unknown>)[key] = id;
    return next;
  };
  const moved = (id: Id | undefined): id is Id => id !== undefined && rangeTo.has(id);
  return {
    ...own,
    columns: own.columns.filter((c) => !columnTo.has(c.id)),
    timeRanges: own.timeRanges.filter((t) => !rangeTo.has(t.id)),
    items: own.items.map((it) => {
      const next = columnTo.has(it.columnId) ? { ...it, columnId: column(it.columnId) } : it;
      return moved(it.timeRangeId) ? withRange(next, 'timeRangeId', rangeTo.get(it.timeRangeId)) : next;
    }),
    recurrences: (own.recurrences ?? []).map((r) => {
      const next = columnTo.has(r.columnId) ? { ...r, columnId: column(r.columnId) } : r;
      return moved(r.timeRangeId) ? withRange(next, 'timeRangeId', rangeTo.get(r.timeRangeId)) : next;
    }),
    recurrenceDays: (own.recurrenceDays ?? []).map((d) => (moved(d.movedTimeRangeId) ? withRange(d, 'movedTimeRangeId', rangeTo.get(d.movedTimeRangeId)) : d)),
    labels: (own.labels ?? []).map((l) => (l.columnId !== undefined && columnTo.has(l.columnId) ? { ...l, columnId: column(l.columnId) } : l)),
    canvases: own.canvases.map((c) => (c.columnId !== undefined && columnTo.has(c.columnId) ? { ...c, columnId: column(c.columnId) } : c)),
  };
}
