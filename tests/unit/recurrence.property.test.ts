// Properties of the recurrence core with fast-check (r13-u5w1, W1 requirement 3 f; early check criteria a to c), each ≥ 1,000
// runs with a fixed seed:
// (a) occurrences = a plain day-by-day counter over random sections (every pattern of G1, until, count, overlapping sections);
// (b) weekPlan is idempotent; two devices that check, skip, take back, check or skip whole weeks, split, pause, resume, write
//     notes and create in random order and sync over the real sync core (diffToOps, merge, materialize, diffSyncData – since the
//     hebung of r13-u5w1 the kinds recurrence and recurrenceDay are in the sync) with the store's keep rule for touched week items
//     (R13-U5W1-B1) end with the same data, at most one week item per series and original week and one day entry per key (G2
//     no. 1), and never lose a note or a check;
// (c) the streak breaks only at missed due occurrences: skipping, pausing days without a check, days not due and today's open
//     occurrence never lower it; a check added later restores it; for day patterns it equals a plain count after the last miss.
// The two-device case ran on a model of the merge rules in the Anlauf; it moved onto the sync core with the data stage.

import { writeFileSync } from 'node:fs';

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { addDays, civilFromDays, dateToDays, daysToDate, isoWeekday, isoWeekOf, weekRange, weeksBetween } from '../../src/core/domain/isoWeek';
import type { Recurrence, RecurrenceDay, Weekday } from '../../src/core/domain/types';
import { validateRecurrence } from '../../src/core/domain/validate';
import { dayEntryId, originWeekOf, type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';
import { hasPoints, isWeekPattern, occurrences } from '../../src/core/recurrence/pattern';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { resumeSeries, splitSeries } from '../../src/core/recurrence/splitSeries';
import { isEmptyPlan, weekPlan, type WeekPlan } from '../../src/core/recurrence/weekPlan';
import { weekItemsToKeep } from '../../src/core/recurrence/syncKeep';
import { canonicalJson } from '../../src/core/sync/canonical';
import { type Hlc, packHlc, receiveHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { diffSyncData, materialize, omitFromDiff, syncRecordKey } from '../../src/core/sync/materialize';
import { applyLine, createSyncState, maxHlcOf } from '../../src/core/sync/merge';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { LOG_VERSION, type LogLine, type SyncOp } from '../../src/core/sync/types';

const RUNS = 1000;
const SEED = 20261029;
const params = (offset: number) => ({ seed: SEED + offset, numRuns: RUNS });
const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const BASE = '2026-09-07'; // a Monday

// ---------------------------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------------------------

type Pattern = Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek' | 'monthBy'>;

const arbWeekdays: fc.Arbitrary<Weekday[]> = fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 7 }).map((a) => [...a].sort((x, y) => x - y) as Weekday[]);

const arbPattern: fc.Arbitrary<Pattern> = fc.oneof(
  fc.record({ unit: fc.constant('day' as const), every: fc.oneof(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 7, max: 30 })) }),
  fc.record({ unit: fc.constant('week' as const), every: fc.integer({ min: 1, max: 4 }), weekdays: arbWeekdays }),
  fc.record({ unit: fc.constant('week' as const), every: fc.integer({ min: 1, max: 4 }) }),
  fc.record({ unit: fc.constant('week' as const), every: fc.constant(1), timesPerWeek: fc.integer({ min: 1, max: 7 }) }),
  fc.record({ unit: fc.constant('month' as const), every: fc.integer({ min: 1, max: 3 }), monthBy: fc.constantFrom('day' as const, 'weekday' as const, 'lastWeekday' as const) }),
  fc.record({ unit: fc.constant('year' as const), every: fc.integer({ min: 1, max: 2 }) }),
);

type End = { until?: number; count?: number };
const arbEnd: fc.Arbitrary<End> = fc.oneof(fc.constant({}), fc.record({ until: fc.integer({ min: 0, max: 400 }) }), fc.record({ count: fc.integer({ min: 1, max: 40 }) }));

/** A section from a pattern; 'lastWeekday' only where the start is the last such weekday (else 'weekday', as validation demands). */
function section(id: string, seriesId: string, from: string, p: Pattern, end: End = {}): Recurrence {
  const s: Recurrence = { id, seriesId, title: 'Routine', columnId: 'c1', ...p, from, createdAt: T, updatedAt: T };
  if (s.unit === 'month' && s.monthBy === 'lastWeekday') {
    const d = dateToDays(from);
    const { y, m } = civilFromDays(d);
    const nextMonth = m === 12 ? dateToDays(`${y + 1}-01-01`) : dateToDays(`${y}-${String(m + 1).padStart(2, '0')}-01`);
    if (d + 7 < nextMonth) s.monthBy = 'weekday';
  }
  if (end.until !== undefined) s.until = addDays(from, end.until);
  if (end.count !== undefined) s.count = end.count;
  return s;
}

// ---------------------------------------------------------------------------------------------
// (a) Oracle: a plain day-by-day counter
// ---------------------------------------------------------------------------------------------

function monthsBetween(a: number, b: number): number {
  const x = civilFromDays(a);
  const y = civilFromDays(b);
  return (y.y - x.y) * 12 + (y.m - x.m);
}

function lastDayOfMonth(d: number): number {
  const { y, m } = civilFromDays(d);
  const next = m === 12 ? dateToDays(`${y + 1}-01-01`) : dateToDays(`${y}-${String(m + 1).padStart(2, '0')}-01`);
  return next - 1;
}

/** Does the date pattern of `s` fall on day `d` (no end)? */
function matchesDay(s: Recurrence, d: number): boolean {
  const from = dateToDays(s.from);
  if (d < from) return false;
  const date = daysToDate(d);
  const fc0 = civilFromDays(from);
  const fc1 = civilFromDays(d);
  switch (s.unit) {
    case 'day':
      return (d - from) % s.every === 0;
    case 'week':
      return (s.weekdays ?? []).includes(isoWeekday(date) as Weekday) && weeksBetween(isoWeekOf(s.from), isoWeekOf(date)) % s.every === 0;
    case 'month': {
      if (monthsBetween(from, d) % s.every !== 0) return false;
      if (s.monthBy === 'day') return fc1.d === fc0.d;
      if (isoWeekday(date) !== isoWeekday(s.from)) return false;
      if (s.monthBy === 'weekday') return Math.ceil(fc1.d / 7) === Math.ceil(fc0.d / 7);
      return d + 7 > lastDayOfMonth(d);
    }
    case 'year':
      return fc1.m === fc0.m && fc1.d === fc0.d && (fc1.y - fc0.y) % s.every === 0;
  }
}

/** Is `week` (by its Monday) a due week of the week pattern of `s`? */
function matchesWeek(s: Recurrence, monday: number): boolean {
  const first = dateToDays(weekRange(isoWeekOf(s.from)).monday);
  if (monday < first) return false;
  return ((monday - first) / 7) % (s.timesPerWeek !== undefined ? 1 : s.every) === 0;
}

/** Own last day of `s` by its until or count (counted day by day from its start), up to `horizon`. */
function oracleOwnEnd(s: Recurrence, horizon: number): number {
  let end = s.until !== undefined ? dateToDays(s.until) : Infinity;
  if (s.count !== undefined) {
    let n = 0;
    const week = isWeekPattern(s);
    for (let d = week ? dateToDays(weekRange(isoWeekOf(s.from)).monday) : dateToDays(s.from); d <= horizon; d += week ? 7 : 1) {
      if (week ? matchesWeek(s, d) : matchesDay(s, d)) n++;
      if (n === s.count) {
        end = Math.min(end, week ? d + 6 : d);
        break;
      }
    }
  }
  return end;
}

function oracle(sections: Recurrence[], from: string, to: string): string[] {
  const sorted = [...sections].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const horizon = dateToDays(to);
  const ends = new Map(sorted.map((s) => [s.id, oracleOwnEnd(s, horizon)]));
  const out: string[] = [];
  const weeks = new Map<string, string>();
  for (let d = dateToDays(from); d <= horizon; d++) {
    let active: Recurrence | undefined;
    for (const s of sorted) if (dateToDays(s.from) <= d) active = s;
    if (!active || d > (ends.get(active.id) as number)) continue;
    if (!isWeekPattern(active)) {
      if (matchesDay(active, d)) out.push(`${daysToDate(d)}|${active.id}`);
      continue;
    }
    const week = isoWeekOf(daysToDate(d));
    if (matchesWeek(active, dateToDays(weekRange(week).monday))) weeks.set(week, active.id);
  }
  for (const [w, id] of weeks) out.push(`${w}|${id}`);
  return out.sort();
}

describe('(a) occurrences against a plain day-by-day counter', () => {
  const arbSection = fc.record({
    id: fc.constantFrom('a', 'b', 'c', 'd'),
    start: fc.integer({ min: 0, max: 90 }),
    pattern: arbPattern,
    end: arbEnd,
  });

  it('every pattern of G1 with until and count, alone and in several (also overlapping) sections', () => {
    fc.assert(
      fc.property(fc.uniqueArray(arbSection, { minLength: 1, maxLength: 3, selector: (s) => s.id }), fc.integer({ min: 0, max: 120 }), fc.integer({ min: 0, max: 300 }), (raw, qFrom, qLen) => {
        const sections = raw.map((r) => section(r.id, 's', addDays(BASE, r.start), r.pattern, r.end));
        const from = addDays(BASE, qFrom);
        const to = addDays(from, qLen);
        const got = occurrences(sections, from, to)
          .map((o) => `${o.key}|${o.section.id}`)
          .sort();
        expect(got).toEqual(oracle(sections, from, to));
      }),
      params(1),
    );
  });

  it('every generated section is valid, and occurrences come in time order without duplicates', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 90 }), arbPattern, arbEnd, (start, p, end) => {
        const s = section('s', 's', addDays(BASE, start), p, end);
        expect(validateRecurrence(s, { columns: [{ id: 'c1' }] })).toEqual([]);
        const occ = occurrences([s], BASE, addDays(BASE, 500));
        const keys = occ.map((o) => o.key);
        expect(new Set(keys).size).toBe(keys.length);
        const pos = occ.map((o) => (o.date !== undefined ? o.first : o.last + 0.5));
        expect([...pos].sort((x, y) => x - y)).toEqual(pos);
      }),
      params(2),
    );
  });
});

// ---------------------------------------------------------------------------------------------
// (b) Week plan: idempotent, and two replicas
// ---------------------------------------------------------------------------------------------

function applyPlan(items: readonly SeriesItem[], plan: WeekPlan): SeriesItem[] {
  const gone = new Set(plan.deleteItemIds);
  const byId = new Map(items.filter((i) => !gone.has(i.id)).map((i) => [i.id, { ...i }]));
  for (const it of plan.items) byId.set(it.id, { ...it });
  for (const p of plan.itemPatches) {
    const cur = byId.get(p.itemId);
    if (!cur) continue;
    const next = { ...cur, ...p.after } as Record<string, unknown>;
    for (const [k, v] of Object.entries(p.after)) if (v === undefined) delete next[k];
    byId.set(p.itemId, next as unknown as SeriesItem);
  }
  return [...byId.values()];
}

/** Week items of a series by original week: at most one each (G2 no. 1). */
function claimsPerWeek(items: readonly SeriesItem[], seriesId: string, sections: readonly Recurrence[]): number {
  const start = (sections.find((s) => s.id === seriesId) ?? [...sections].sort((a, b) => (a.from < b.from ? -1 : 1))[0])?.from;
  const counts = new Map<string, number>();
  for (const it of items) if (it.recurrenceId === seriesId) counts.set(originWeekOf(it, seriesId, start), (counts.get(originWeekOf(it, seriesId, start)) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}

const TODAY0 = '2026-10-29';

/** A random series with entries and items around today (also moved, noted, duplicated, foreign ones). */
const arbWorld = fc
  .record({
    start: fc.integer({ min: -140, max: 30 }),
    pattern: arbPattern,
    end: arbEnd,
    split: fc.option(fc.record({ at: fc.integer({ min: -60, max: 60 }), pattern: arbPattern }), { nil: undefined }),
    pause: fc.option(fc.record({ at: fc.integer({ min: -60, max: 60 }), resume: fc.option(fc.integer({ min: 1, max: 40 }), { nil: undefined }) }), { nil: undefined }),
    days: fc.array(fc.record({ offset: fc.integer({ min: -120, max: 60 }), what: fc.constantFrom('done', 'skip', 'move', 'week-skip') }), { maxLength: 30 }),
    items: fc.array(fc.record({ week: fc.integer({ min: -16, max: 12 }), kind: fc.constantFrom('derived', 'source', 'moved', 'note', 'done') }), { maxLength: 12 }),
    today: fc.integer({ min: -3, max: 3 }),
    event: fc.boolean(),
  })
  .map((w) => {
    const today = addDays(TODAY0, w.today);
    let sections = [{ ...section('s1', 's1', addDays(TODAY0, w.start), w.pattern, w.end), ...(w.event ? { kind: 'event' as const } : {}) }];
    if (w.split) sections = mergeRows(sections, splitSeries(sections, addDays(TODAY0, w.split.at), { now: T + 1, change: w.split.pattern }));
    if (w.pause) {
      const at = addDays(TODAY0, w.pause.at);
      sections = mergeRows(sections, splitSeries(sections, at, { now: T + 2, pause: { resumeOn: w.pause.resume === undefined ? undefined : addDays(at, w.pause.resume) } }));
    }
    const days = new Map<string, RecurrenceDay>();
    for (const d of w.days) {
      const date = addDays(TODAY0, d.offset);
      const key = d.what === 'week-skip' ? isoWeekOf(date) : date;
      const e: RecurrenceDay = days.get(key) ?? { id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T };
      if (d.what === 'done') e.doneAt = T + d.offset;
      else if (d.what === 'move') e.movedDate = weekRange(isoWeekOf(date)).sunday;
      else e.skipped = true;
      days.set(key, e);
    }
    const items: SeriesItem[] = [];
    for (const it of w.items) {
      const week = isoWeekOf(addDays(TODAY0, 7 * it.week));
      const id = it.kind === 'source' ? 's1' : it.kind === 'derived' ? weekItemId('s1', week) : `${weekItemId('s1', week)}x${items.length}`;
      if (items.some((x) => x.id === id)) continue;
      const base: SeriesItem = { id, title: 'Alt', columnId: 'c1', week, sortKey: `a${items.length}`, recurrenceId: 's1', createdAt: T, updatedAt: T };
      if (it.kind === 'moved') base.date = weekRange(week).sunday;
      if (it.kind === 'note') base.note = 'Notiz';
      if (it.kind === 'done') base.doneAt = T;
      items.push(base);
    }
    return { sections, days: [...days.values()], items, today };
  });

function mergeRows(sections: Recurrence[], rows: Recurrence[] | undefined): Recurrence[] {
  if (!rows) return sections;
  const byId = new Map(sections.map((s) => [s.id, s]));
  for (const r of rows) byId.set(r.id, r);
  return [...byId.values()];
}

describe('(b) weekPlan is idempotent and keeps one week item per series and week', () => {
  it('a second run on its own result returns nothing; afterwards at most one item per original week', () => {
    fc.assert(
      fc.property(arbWorld, (w) => {
        const series = { seriesId: 's1', sections: w.sections, days: w.days };
        const first = weekPlan(series, w.items, w.today, { now: T + 10 });
        const after = applyPlan(w.items, first);
        const second = weekPlan(series, after, w.today, { now: T + 20 });
        expect(second).toEqual({ items: [], deleteItemIds: [], itemPatches: [] });
        expect(claimsPerWeek(after, 's1', w.sections)).toBeLessThanOrEqual(1);
        // no appointment is ever done (U-E11): new ones never, and the mirror never sets doneAt in an appointment series
        for (const it of first.items) expect(it.recurrenceId).toBe('s1');
        for (const it of after) if (it.kind === 'event') expect(it.doneAt).toBeUndefined();
        if (w.sections.every((s) => s.kind === 'event')) for (const p of first.itemPatches) expect(p.after.doneAt).toBeUndefined();
      }),
      params(3),
    );
  });
});

// --- Two devices over the real sync core: diffToOps → log lines → merge (applyLine) → materialize → diffSyncData, with the
// store's keep rule for touched week items (weekItemsToKeep, R13-U5W1-B1) and a sync base per device, as syncStore does ----

type TableName = 'rec' | 'day' | 'item';
const LIST: Record<TableName, 'recurrences' | 'recurrenceDays' | 'items'> = { rec: 'recurrences', day: 'recurrenceDays', item: 'items' };
const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };

/** What the two-device runs did (written to .werkstatt with RECURRENCE_STATS=1; the Nachweis names the numbers). */
const STATS = { outlived: 0, removedByPerson: 0, notedWhileRemoved: 0, runs: 0, steps: 0, syncs: 0, splits: 0, pauses: 0, resumeWrote: 0, created: 0, autoRemoved: 0, mirror: 0, notes: 0, checks: 0, kept: 0, skipWeeks: 0, duplicates: 0 };

/** One clock for both devices: every step is a millisecond-second later (device times never tie). */
let worldTime = T;

/** The fields of a record without the undefined ones (as a stored record has them). */
function clean<V extends object>(row: V): V {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v;
  return out as V;
}

class Replica {
  data: SyncData = { ...emptySyncData(), columns: [COLUMN] };
  base: SyncData | undefined;
  hlc: Hlc;
  seq = 0;
  constructor(
    readonly dev: string,
    readonly folder: LogLine[],
  ) {
    this.hlc = zeroHlc(dev);
  }

  /** Steps of the shared clock so far (the old model's counter: rows stamped by it). */
  get clock(): number {
    return Math.round((worldTime - T) / 1000);
  }

  rows<R>(t: TableName): R[] {
    return [...(this.data[LIST[t]] as unknown as R[])].sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1));
  }

  /** A local write as the store makes it: the record replaced (undefined fields dropped) or removed. */
  write(t: TableName, id: string, next: Record<string, unknown> | undefined): void {
    const list = (this.data[LIST[t]] as unknown as Record<string, unknown>[]).filter((r) => r.id !== id);
    if (next !== undefined) list.push(clean({ ...next, id }));
    (this.data as unknown as Record<string, unknown>)[LIST[t]] = list;
  }

  /** One sync run: own ops since the base into the folder (stamped as syncStore.stampOps does), everything merged, the result applied with the keep rule. */
  sync(): void {
    STATS.syncs++;
    worldTime += 1000;
    const last = this.hlc;
    const fresh = tickHlc(last, worldTime);
    this.hlc = fresh;
    const base = this.base ?? emptySyncData();
    const ops = stampLikeTheStore(diffToOps(base, this.data, packHlc(fresh), this.dev), this.data, base, last, fresh);
    for (const op of ops) this.folder.push({ ...op, v: LOG_VERSION, seq: ++this.seq, sha256: '' });
    const state = createSyncState();
    for (const line of this.folder) applyLine(state, line);
    const result = materialize(state);
    expect(result.invalid, 'invalid after the merge').toEqual([]);
    // week items the merge keeps although removed (a change younger than the removal, materialize)
    const alive = new Set(result.data.items.map((i) => i.id));
    for (const [id, rec] of state.tables.item) if (rec.presence && !rec.presence.alive && alive.has(id)) STATS.outlived++;
    const diff = diffSyncData(this.data, result.data, result.invalid);
    const kept = weekItemsToKeep(this.base?.items, this.data.items, diff.items.remove, diff.items.put);
    STATS.kept += kept.length;
    const keep = kept.map((k) => k.id);
    const keys = new Set(keep.map((id) => syncRecordKey('item', id)));
    const left = omitFromDiff(diff, keys);
    // a kept item joined with the other device's version is put here (as the store's withKept does)
    const mine = new Map(this.data.items.map((i) => [i.id, i]));
    const joinedPuts = kept.filter((k) => canonicalJson(k.item) !== canonicalJson(mine.get(k.id))).map((k) => k.item);
    const applied = { ...left, items: { put: [...left.items.put, ...joinedPuts], remove: left.items.remove } };
    const next = { ...this.data } as unknown as Record<string, { id: string }[]>;
    for (const list of ['columns', 'items', 'recurrences', 'recurrenceDays'] as const) {
      const d = applied[list] as { put: { id: string }[]; remove: string[] };
      const byId = new Map((next[list] ?? []).map((r) => [r.id, r] as const));
      for (const id of d.remove) byId.delete(id);
      for (const r of d.put) byId.set(r.id, r);
      next[list] = [...byId.values()];
    }
    this.data = next as unknown as SyncData;
    // the base: the result without the kept items – the next run sends them as new (younger than the removal)
    this.base = { ...result.data, items: result.data.items.filter((i) => !keep.includes(i.id)) };
    const max = unpackHlc(maxHlcOf(state));
    if (max) this.hlc = receiveHlc(this.hlc, max, worldTime);
  }

  /** The data in a fixed form (key order as the merge writes it does not matter). */
  snapshot(): string {
    return canonicalJson({ rec: this.rows('rec'), day: this.rows('day'), item: this.rows('item') });
  }
}

/**
 * The stamps of syncStore.stampOps: a put or patch at the time of its record's last change (never older than the last sync,
 * never younger than now), the removal of a week item just after the last sync (R13-U5W1-B1), any other removal now.
 */
function stampLikeTheStore(ops: readonly SyncOp[], after: SyncData, base: SyncData, last: Hlc, fresh: Hlc): SyncOp[] {
  const now = packHlc(fresh);
  const changed = new Map<string, number>();
  for (const i of after.items) changed.set(`item:${i.id}`, i.updatedAt);
  for (const r of after.recurrences) changed.set(`recurrence:${r.id}`, r.updatedAt);
  for (const d of after.recurrenceDays) changed.set(`recurrenceDay:${d.id}`, d.updatedAt);
  const weekItems = new Set(base.items.filter((i) => i.recurrenceId !== undefined).map((i) => i.id));
  const afterLastSync = packHlc(tickHlc(last, 0));
  return ops.map((op) => {
    if (op.kind === 'del') return { ...op, hlc: op.entity === 'item' && weekItems.has(op.id) ? afterLastSync : now };
    const at = changed.get(`${op.entity}:${op.id}`);
    if (at === undefined) return { ...op, hlc: now };
    const own = packHlc(tickHlc(last, at));
    return { ...op, hlc: own < now ? own : now };
  });
}

const SID = 's1';
type Op =
  | { k: 'check' | 'uncheck' | 'skip' | 'unskip' | 'checkWeek' | 'skipWeek'; dev: 0 | 1; offset: number }
  | { k: 'split'; dev: 0 | 1; offset: number; pattern: Pattern }
  | { k: 'pause'; dev: 0 | 1; offset: number; resume?: number }
  | { k: 'pauseResume'; dev: 0 | 1; offset: number; gap: number }
  | { k: 'resume'; dev: 0 | 1; offset: number }
  | { k: 'rename'; dev: 0 | 1; title: string }
  | { k: 'note'; dev: 0 | 1; pick: number }
  | { k: 'checkItem'; dev: 0 | 1; pick: number }
  | { k: 'removeWhileNoted'; dev: 0 | 1; pick: number }
  | { k: 'generate'; dev: 0 | 1 }
  | { k: 'sync'; dev: 0 | 1 }
  | { k: 'nextDay'; n: number };

const arbDev = fc.constantFrom(0 as const, 1 as const);
const arbOp: fc.Arbitrary<Op> = fc.oneof(
  { arbitrary: fc.record({ k: fc.constantFrom('check' as const, 'uncheck' as const, 'skip' as const, 'unskip' as const), dev: arbDev, offset: fc.integer({ min: -21, max: 21 }) }), weight: 6 },
  // whole past weeks (all due days checked): the mirror of points weeks (R13-U5W1-B3)
  { arbitrary: fc.record({ k: fc.constant('checkWeek' as const), dev: arbDev, offset: fc.integer({ min: -28, max: 0 }) }), weight: 3 },
  // a whole week skipped: no due day left – weekPlan removes its untouched item (the case of R13-U5W1-B1)
  { arbitrary: fc.record({ k: fc.constant('skipWeek' as const), dev: arbDev, offset: fc.integer({ min: -14, max: 28 }) }), weight: 2 },
  { arbitrary: fc.record({ k: fc.constant('split' as const), dev: arbDev, offset: fc.integer({ min: -14, max: 28 }), pattern: arbPattern }), weight: 1 },
  { arbitrary: fc.record({ k: fc.constant('pause' as const), dev: arbDev, offset: fc.integer({ min: 0, max: 14 }), resume: fc.option(fc.integer({ min: 1, max: 21 }), { nil: undefined }) }), weight: 1 },
  // pausing and later resuming on one device (R13-U5W1-B3: resumes that write were rare)
  { arbitrary: fc.record({ k: fc.constant('pauseResume' as const), dev: arbDev, offset: fc.integer({ min: -7, max: 7 }), gap: fc.integer({ min: 1, max: 14 }) }), weight: 2 },
  { arbitrary: fc.record({ k: fc.constant('resume' as const), dev: arbDev, offset: fc.integer({ min: 0, max: 40 }) }), weight: 1 },
  { arbitrary: fc.record({ k: fc.constant('rename' as const), dev: arbDev, title: fc.constantFrom('Laufen', 'Lesen', 'Yoga') }), weight: 1 },
  // a note on, and a check of, one of the device's week items (R13-U5W1-B1: what a person wrote is never lost)
  { arbitrary: fc.record({ k: fc.constant('note' as const), dev: arbDev, pick: fc.nat(40) }), weight: 3 },
  { arbitrary: fc.record({ k: fc.constant('checkItem' as const), dev: arbDev, pick: fc.nat(40) }), weight: 3 },
  // a person removes a week item on one device while a person on the other writes a note on it (R13-U5W1-B6: the merge rule)
  { arbitrary: fc.record({ k: fc.constant('removeWhileNoted' as const), dev: arbDev, pick: fc.nat(40) }), weight: 3 },
  { arbitrary: fc.record({ k: fc.constant('generate' as const), dev: arbDev }), weight: 3 },
  { arbitrary: fc.record({ k: fc.constant('sync' as const), dev: arbDev }), weight: 3 },
  { arbitrary: fc.record({ k: fc.constant('nextDay' as const), n: fc.integer({ min: 1, max: 9 }) }), weight: 1 },
);

function generate(r: Replica, today: string): WeekPlan {
  worldTime += 1000;
  const sections = r.rows<Recurrence>('rec');
  const plan = weekPlan({ seriesId: SID, sections, days: r.rows<RecurrenceDay>('day') }, r.rows<SeriesItem>('item'), today, { now: worldTime });
  STATS.created += plan.items.length;
  STATS.autoRemoved += plan.deleteItemIds.length;
  for (const it of plan.items) r.write('item', it.id, it as unknown as Record<string, unknown>);
  for (const id of plan.deleteItemIds) r.write('item', id, undefined);
  const items = new Map(r.rows<SeriesItem>('item').map((i) => [i.id, i]));
  for (const p of plan.itemPatches) {
    const cur = items.get(p.itemId);
    if ('doneAt' in p.after && p.after.doneAt !== undefined) STATS.mirror++;
    if (cur) r.write('item', p.itemId, { ...cur, ...p.after } as Record<string, unknown>);
  }
  return plan;
}

/** What a person did to a week item (the property of R13-U5W1-B1: a note or a check is never lost). */
interface Touches {
  noted: Set<string>;
  checked: Set<string>;
  unchecked: Set<string>;
}

/** Checks one due occurrence on `date` (≤ today) like the app: a day entry for points, the week item otherwise. */
function checkOn(r: Replica, sections: Recurrence[], date: string, done: boolean, now: number, touches: Touches): void {
  const occ = occurrences(sections, date, date).find((o) => o.date === date);
  if (!occ) return;
  if (hasPoints(occ.section)) {
    const cur = r.rows<RecurrenceDay>('day').find((d) => d.key === date) ?? { id: dayEntryId(SID, date), seriesId: SID, key: date, updatedAt: now };
    r.write('day', cur.id, { ...cur, doneAt: done ? now : undefined, skipped: undefined, updatedAt: now });
    return;
  }
  const it = r.rows<SeriesItem>('item').find((i) => i.id === weekItemId(SID, isoWeekOf(date)));
  if (it && it.kind !== 'event') {
    r.write('item', it.id, { ...it, doneAt: done ? now : undefined, updatedAt: now });
    STATS.checks++;
    (done ? touches.checked : touches.unchecked).add(it.id);
  }
}

function skipOn(r: Replica, key: string, skip: boolean, now: number): void {
  const cur = r.rows<RecurrenceDay>('day').find((d) => d.key === key) ?? { id: dayEntryId(SID, key), seriesId: SID, key, updatedAt: now };
  r.write('day', cur.id, { ...cur, skipped: skip ? true : undefined, doneAt: skip ? undefined : cur.doneAt, updatedAt: now });
}

function act(r: Replica, op: Exclude<Op, { k: 'sync' | 'nextDay' | 'generate' | 'removeWhileNoted' }>, today: string, touches: Touches): void {
  worldTime += 1000;
  const sections = r.rows<Recurrence>('rec');
  const now = T + r.clock * 1000;
  if (op.k === 'rename') {
    // „Titel → die ganze Serie“: every section at once
    for (const s of sections) r.write('rec', s.id, { ...s, title: op.title, updatedAt: now } as unknown as Record<string, unknown>);
    return;
  }
  if (op.k === 'note' || op.k === 'checkItem') {
    const own = r.rows<SeriesItem>('item').filter((i) => i.recurrenceId === SID);
    const it = own[op.pick % Math.max(1, own.length)];
    if (!it) return;
    if (op.k === 'checkItem') {
      // a single day that has come (future days are skipped, never checked – W-E3); points are checked by day
      if (it.date !== undefined && it.date <= today) checkOn(r, sections, it.date, true, now, touches);
      return;
    }
    r.write('item', it.id, { ...it, note: `Notiz ${now}`, updatedAt: now });
    STATS.notes++;
    touches.noted.add(it.id);
    return;
  }
  const date = addDays(today, op.offset);
  if (op.k === 'checkWeek' || op.k === 'skipWeek') {
    const { monday, sunday } = weekRange(isoWeekOf(date));
    if (op.k === 'skipWeek') {
      STATS.skipWeeks++;
      for (const o of occurrences(sections, monday, sunday)) if (o.date !== undefined) skipOn(r, o.date, true, now);
      return;
    }
    for (let d = monday; d <= today && d <= sunday; d = addDays(d, 1)) checkOn(r, sections, d, true, now, touches);
    return;
  }
  if (op.k === 'split' || op.k === 'pause' || op.k === 'resume' || op.k === 'pauseResume') {
    const write = (rows: Recurrence[] | undefined) => {
      for (const row of rows ?? []) r.write('rec', row.id, row as unknown as Record<string, unknown>);
      return (rows ?? []).length;
    };
    if (op.k === 'split') {
      STATS.splits++;
      write(splitSeries(sections, date, { now, change: op.pattern }));
    } else if (op.k === 'pause') {
      STATS.pauses++;
      write(splitSeries(sections, date, { now, pause: { resumeOn: op.resume === undefined ? undefined : addDays(date, op.resume) } }));
    } else if (op.k === 'resume') {
      if (write(resumeSeries(sections, date, now)) > 0) STATS.resumeWrote++;
    } else {
      STATS.pauses++;
      write(splitSeries(sections, date, { now, pause: {} }));
      if (write(resumeSeries(r.rows<Recurrence>('rec'), addDays(date, op.gap), now + 1)) > 0) STATS.resumeWrote++;
    }
    return;
  }
  if (op.k === 'check' || op.k === 'uncheck') {
    if (date <= today) checkOn(r, sections, date, op.k === 'check', now, touches);
    return;
  }
  skipOn(r, date, op.k === 'skip', now);
}

/**
 * R13-U5W1-B6: a person removes a week item on one device – „Nur diese Woche“ (W-E7): the open due days of its week skipped, the
 * item removed – while a person on the other device writes a note on it, both after their last sync. The removal is stamped just
 * after the remover's last sync, the note is younger: the merge keeps the item with the note (materialize,
 * weekItemOutlivesRemoval; counted in STATS.outlived), and the remover's next sync puts it back.
 */
function removeWhileNoted(remover: Replica, writer: Replica, pick: number, touches: Touches): void {
  // a week item the remover sees untouched – a person removes what they see; one with a note or a check they would keep
  const candidates = remover.rows<SeriesItem>('item').filter((i) => i.recurrenceId === SID && i.note === undefined && i.doneAt === undefined);
  const it = candidates[pick % Math.max(1, candidates.length)];
  if (!it) return;
  worldTime += 1000;
  const now = T + remover.clock * 1000;
  const { monday, sunday } = weekRange(it.week);
  const done = new Set(remover.rows<RecurrenceDay>('day').filter((d) => d.doneAt !== undefined).map((d) => d.key));
  for (const o of occurrences(remover.rows<Recurrence>('rec'), monday, sunday)) if (!done.has(o.key)) skipOn(remover, o.key, true, now);
  remover.write('item', it.id, undefined);
  STATS.removedByPerson++;
  const theirs = writer.rows<SeriesItem>('item').find((i) => i.id === it.id);
  if (!theirs) return;
  worldTime += 1000;
  const at = T + writer.clock * 1000;
  writer.write('item', it.id, { ...theirs, note: `Notiz ${at}`, updatedAt: at });
  STATS.notes++;
  STATS.notedWhileRemoved++;
  touches.noted.add(it.id);
}

describe('(b) two devices over merge and materialize meet the same data, never duplicate a week and never lose a note or a check', () => {
  it('check, skip, take back, whole weeks, split, pause, resume, notes and create in random order, synced through the real sync core', () => {
    fc.assert(
      fc.property(arbPattern, arbEnd, fc.integer({ min: -60, max: 0 }), fc.boolean(), fc.array(arbOp, { minLength: 1, maxLength: 24 }), (p, end, start, fromItem, ops) => {
        STATS.runs++;
        STATS.steps += ops.length;
        worldTime = T;
        const folder: LogLine[] = [];
        const seed = new Replica('dev-seed', folder);
        seed.write('rec', SID, section(SID, SID, addDays(TODAY0, start), p, end) as unknown as Record<string, unknown>);
        if (fromItem) seed.write('item', SID, { title: 'Routine', columnId: 'c1', week: isoWeekOf(addDays(TODAY0, start)), sortKey: 'a0', recurrenceId: SID, createdAt: T, updatedAt: T });
        seed.sync();
        const reps = [new Replica('dev-a', folder), new Replica('dev-b', folder)];
        for (const r of reps) r.sync();
        // both devices derive their week items before they know of each other (the same ids, G2 no. 1)
        for (const r of reps) generate(r, TODAY0);
        const touches: Touches = { noted: new Set(), checked: new Set(), unchecked: new Set() };
        const splits = ops.some((op) => op.k === 'split');
        let today = TODAY0;
        for (const op of ops) {
          if (op.k === 'sync') reps[op.dev].sync();
          else if (op.k === 'nextDay') today = addDays(today, op.n);
          else if (op.k === 'generate') generate(reps[op.dev], today);
          else if (op.k === 'removeWhileNoted') removeWhileNoted(reps[op.dev], reps[1 - op.dev], op.pick, touches);
          else act(reps[op.dev], op, today, touches);
        }
        // settle: sync, both create, until nothing changes (a kept item needs one more run to come back everywhere)
        for (let round = 0; round < 4; round++) {
          reps[0].sync();
          reps[1].sync();
          reps[0].sync();
          for (const r of reps) generate(r, today);
        }
        reps[0].sync();
        reps[1].sync();
        reps[0].sync();
        expect(reps[0].snapshot()).toBe(reps[1].snapshot());
        for (const r of reps) {
          const sections = r.rows<Recurrence>('rec');
          const items = r.rows<SeriesItem>('item');
          const dup = claimsPerWeek(items, SID, sections);
          if (dup > 1) STATS.duplicates++;
          expect(dup, 'duplicate week item').toBeLessThanOrEqual(1);
          const days = r.rows<RecurrenceDay>('day');
          for (const d of days) expect(d.id).toBe(dayEntryId(SID, d.key));
          expect(isEmptyPlan(weekPlan({ seriesId: SID, sections, days }, items, today, { now: T })), 'weekPlan not idempotent after the merge').toBe(true);
          // R13-U5W1-B1: a week item a person wrote a note on is there on both devices, with a note
          const byId = new Map(items.map((i) => [i.id, i]));
          for (const id of touches.noted) expect(byId.get(id)?.note, `note on ${id} lost`).toBeTruthy();
          // a check nobody took back stays – where the series keeps single days (a split to points makes the item a mirror)
          if (!splits && !hasPoints(sections[0]))
            for (const id of touches.checked) if (!touches.unchecked.has(id)) expect(byId.get(id)?.doneAt, `check on ${id} lost`).toBeDefined();
        }
      }),
      params(4),
    );
    if (process.env.RECURRENCE_STATS) writeFileSync('.werkstatt/r13u/r13-u5w1/rest/stats-zwei-geraete.json', `${JSON.stringify(STATS, null, 2)}\n`);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------
// (c) The streak breaks only at missed due occurrences
// ---------------------------------------------------------------------------------------------

type Status = 'done' | 'skip' | 'none';

interface Scenario {
  sections: Recurrence[];
  days: RecurrenceDay[];
  items: SeriesItem[];
  today: string;
  /** Status of each occurrence key the scenario set (item-based occurrences of one week share it). */
  status: Map<string, Status>;
}

/** A series up to today with a status for each occurrence: day entries for points and x times a week, week items otherwise. */
function buildScenario(sections: Recurrence[], today: string, choices: readonly Status[], checksPerWeek: readonly number[]): Scenario {
  const sunday = weekRange(isoWeekOf(today)).sunday;
  const first = [...sections].sort((a, b) => (a.from < b.from ? -1 : 1))[0].from;
  const occ = occurrences(sections, first, sunday);
  const days = new Map<string, RecurrenceDay>();
  const items = new Map<string, SeriesItem>();
  const status = new Map<string, Status>();
  const entry = (key: string): RecurrenceDay => days.get(key) ?? { id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T };
  occ.forEach((o, i) => {
    let st = choices[i % choices.length];
    if (st === 'done' && o.first > dateToDays(today)) st = 'none';
    status.set(o.key, st);
    const s = o.section;
    if (s.timesPerWeek !== undefined) {
      if (st === 'skip') days.set(o.week, { ...entry(o.week), skipped: true });
      if (st === 'done') {
        const n = checksPerWeek[i % checksPerWeek.length];
        for (let d = o.first; d <= Math.min(o.last, dateToDays(today)) && d < o.first + n; d++) days.set(daysToDate(d), { ...entry(daysToDate(d)), doneAt: T + d });
      }
      return;
    }
    if (o.date !== undefined && hasPoints(s)) {
      if (st === 'done') days.set(o.date, { ...entry(o.date), doneAt: T + i });
      if (st === 'skip') days.set(o.date, { ...entry(o.date), skipped: true });
      return;
    }
    if (st === 'skip') {
      const key = o.date ?? o.week;
      days.set(key, { ...entry(key), skipped: true });
    }
    if (st === 'done') {
      const id = weekItemId('s1', o.week);
      items.set(id, { id, title: 'Routine', columnId: 'c1', week: o.week, date: o.date, sortKey: 'a0', recurrenceId: 's1', doneAt: T + i, createdAt: T, updatedAt: T });
    }
  });
  // item-based occurrences of one week share their item: done when it is done
  for (const o of occ) if (!hasPoints(o.section) && items.get(weekItemId('s1', o.week))?.doneAt !== undefined) status.set(o.key, 'done');
  return { sections, days: [...days.values()], items: [...items.values()], today, status };
}

const streak = (sc: Pick<Scenario, 'sections' | 'days' | 'items' | 'today'>) => seriesStats(sc.sections, sc.days, sc.items, sc.today);

const arbScenario = (dayOnly = false, withCount = true) =>
  fc
    .record({
      pattern: dayOnly ? fc.record({ unit: fc.constant('day' as const), every: fc.integer({ min: 1, max: 12 }) }) : arbPattern,
      end: withCount ? arbEnd : fc.oneof(fc.constant({}), fc.record({ until: fc.integer({ min: 0, max: 400 }) })),
      start: fc.integer({ min: 7, max: 150 }),
      split: fc.option(fc.record({ at: fc.integer({ min: 1, max: 140 }), pattern: dayOnly ? fc.record({ unit: fc.constant('day' as const), every: fc.integer({ min: 1, max: 12 }) }) : arbPattern }), { nil: undefined }),
      today: fc.integer({ min: 0, max: 6 }),
      choices: fc.array(fc.constantFrom<Status>('done', 'done', 'done', 'skip', 'none'), { minLength: 1, maxLength: 40 }),
      checks: fc.array(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 5 }),
    })
    .map((g) => {
      const today = addDays('2026-10-26', g.today);
      let sections = [section('s1', 's1', addDays(today, -g.start), g.pattern, g.end)];
      if (g.split) {
        const rows = splitSeries(sections, addDays(today, -g.start + g.split.at), { now: T, change: g.split.pattern });
        if (rows) sections = mergeRows(sections, rows.map((r) => (withCount ? r : { ...r, count: undefined })));
      }
      return { sc: buildScenario(sections, today, g.choices, g.checks), g };
    });

// 1,000 runs each over whole series: seconds under coverage and parallel workers – a timeout of their own, the assertions unchanged
describe('(c) the streak breaks only at missed due occurrences', { timeout: 30_000 }, () => {
  it('skipping an open occurrence never lowers it', () => {
    fc.assert(
      fc.property(arbScenario(), fc.nat(), ({ sc }, pick) => {
        const open = [...sc.status].filter(([, s]) => s === 'none');
        fc.pre(open.length > 0);
        const [key] = open[pick % open.length];
        const before = streak(sc).streak;
        const e = sc.days.find((d) => d.key === key) ?? { id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T };
        const days = [...sc.days.filter((d) => d.key !== key), { ...e, skipped: true }];
        expect(streak({ ...sc, days }).streak).toBeGreaterThanOrEqual(before);
      }),
      params(5),
    );
  });

  it('a pause over days without a check never lowers it', () => {
    fc.assert(
      fc.property(arbScenario(false, false), fc.integer({ min: 1, max: 140 }), fc.integer({ min: 1, max: 21 }), ({ sc, g }, at, len) => {
        const from = addDays(sc.today, -g.start + at);
        const to = addDays(from, len - 1);
        const inside = occurrences(sc.sections, from, to);
        fc.pre(inside.every((o) => sc.status.get(o.key) !== 'done'));
        // a week occurrence that only partly lies in the pause keeps its checks outside: leave such weeks out
        fc.pre(inside.every((o) => o.date !== undefined));
        const rows = splitSeries(sc.sections, from, { now: T + 5, pause: { resumeOn: addDays(to, 1) } });
        fc.pre(rows !== undefined);
        const before = streak(sc).streak;
        const paused = { ...sc, sections: mergeRows(sc.sections, rows) };
        expect(streak(paused).streak).toBeGreaterThanOrEqual(before);
      }),
      params(6),
    );
  });

  it('days that are not due never change it (outside x times a week, where every day may be checked)', () => {
    fc.assert(
      fc.property(arbScenario(), fc.array(fc.integer({ min: -160, max: 0 }), { minLength: 1, maxLength: 10 }), ({ sc }, offsets) => {
        fc.pre(sc.sections.every((s) => s.timesPerWeek === undefined));
        const due = new Set(occurrences(sc.sections, '2026-01-01', '2027-12-31').map((o) => o.key));
        const extra = offsets.map((o) => addDays(sc.today, o)).filter((d) => !due.has(d) && !sc.days.some((x) => x.key === d));
        const days = [...sc.days, ...[...new Set(extra)].map((d) => ({ id: dayEntryId('s1', d), seriesId: 's1', key: d, doneAt: T, skipped: true, updatedAt: T }))];
        expect(streak({ ...sc, days })).toEqual(streak(sc));
      }),
      params(7),
    );
  });

  it('today while open never breaks: checking or skipping it adds at most the one unit it completes', () => {
    fc.assert(
      fc.property(arbScenario(), ({ sc }) => {
        const todays = occurrences(sc.sections, sc.today, sc.today).filter((o) => o.date === sc.today && sc.status.get(o.key) === 'none');
        fc.pre(todays.length > 0);
        // a week split by „Ab hier“ shares its one week item between both sections (G2 no. 1): one check completes both
        const { monday, sunday } = weekRange(isoWeekOf(sc.today));
        fc.pre(new Set(occurrences(sc.sections, monday, sunday).map((x) => x.section.id)).size === 1);
        const o = todays[0];
        const open = streak(sc).streak;
        const skippedDays = [...sc.days.filter((d) => d.key !== sc.today), { id: dayEntryId('s1', sc.today), seriesId: 's1', key: sc.today, skipped: true, updatedAt: T }];
        const checked = hasPoints(o.section)
          ? { ...sc, days: [...sc.days.filter((d) => d.key !== sc.today), { id: dayEntryId('s1', sc.today), seriesId: 's1', key: sc.today, doneAt: T, updatedAt: T }] }
          : { ...sc, items: [...sc.items.filter((i) => i.id !== weekItemId('s1', o.week)), { id: weekItemId('s1', o.week), title: 'Routine', columnId: 'c1', week: o.week, date: sc.today, sortKey: 'a0', recurrenceId: 's1', doneAt: T, createdAt: T, updatedAt: T }] };
        // an open today that broke the streak would show here as a jump of more than one
        expect([0, 1]).toContain(streak({ ...sc, days: skippedDays }).streak - open);
        expect([0, 1]).toContain(streak(checked).streak - open);
        // a day pattern: checking today always adds exactly its own day
        if (o.section.unit === 'day') expect(streak(checked).streak - open).toBe(1);
      }),
      params(8),
    );
  });

  it('a check added later restores the old number (Nachtragen)', () => {
    fc.assert(
      fc.property(arbScenario(), fc.nat(), ({ sc }, pick) => {
        const checked = sc.days.filter((d) => d.doneAt !== undefined);
        fc.pre(checked.length > 0);
        const e = checked[pick % checked.length];
        const before = streak(sc);
        const removed = { ...sc, days: sc.days.filter((d) => d.key !== e.key) };
        const missed = streak(removed);
        expect(missed.streak).toBeLessThanOrEqual(before.streak);
        const late = { ...sc, days: [...removed.days, { ...e, doneAt: T + 1_000_000_000 }] };
        expect(streak(late)).toEqual(before);
      }),
      params(9),
    );
  });

  it('day patterns: the streak equals the checks after the last missed due day', () => {
    fc.assert(
      fc.property(arbScenario(true), ({ sc }) => {
        const t = dateToDays(sc.today);
        const past = occurrences(sc.sections, '2026-01-01', sc.today).filter((o) => o.date !== undefined);
        const lastMiss = Math.max(-Infinity, ...past.filter((o) => sc.status.get(o.key) === 'none' && o.first < t).map((o) => o.first));
        const expected = past.filter((o) => o.first > lastMiss && sc.status.get(o.key) === 'done').length;
        expect(streak(sc).streak).toBe(expected);
      }),
      params(10),
    );
  });
});
