// The rows of the day plan's timeline (r14-tp1, Paket TP1 requirement 1, TP-E6; Robin N284 „Zeitstrahl plus“, N290, N291): the
// day's time ranges are its sections (Shoji's precision Woche · Tag · Bereich · Uhrzeit). A section shows its items without a
// clock time first, then its clock times in order with the free spans between them; clock times outside every range stand
// between the sections in time order. Between ranges and on a day without ranges there is no free time, only the items.
// - Free time: the parts of a range where no item with a clock time lies – also one that began in another range or before it
//   (prototype bug 1: such a block's time showed as free). A span of 15 minutes or more is a row. The estimates of the range's
//   OPEN tasks without a clock time fill the spans in order (prototype bug 2: done ones counted on); on today only the time from
//   now on is free (the part of a span before now is gone), on a past day none.
// - Load: rangeLoads (src/core/layout/rangeLoad.ts) over the same list the calendar passes – the day's shown items and routine
//   days – so both show the same number (prototype bug 7: a second sum of its own).
// - The now line splits the free span it lies in; a running block carries it; else it stands between the rows by time.
// Taken from the prototype's timelineA.ts (Zweig varianten/tagesplan, 5399ce25) and corrected as above. Pure TypeScript.

import { estimateShown } from '../domain/duration';
import { minutesOf } from '../domain/isoWeek';
import type { Id, TimeRange } from '../domain/types';
import { type RangeLoad, rangeLoads } from '../layout/rangeLoad';
import { clockEndOf, type DayClock, type DayEntry, endMinOf, MIN_GAP_MIN, startMinOf } from './dayEntry';
import type { DayParts } from './dayParts';

export type DayRow =
  | {
      kind: 'range';
      key: string;
      range: TimeRange;
      at: number;
      /** The range's load, the calendar's number (rangeLoads). */
      load: RangeLoad;
    }
  | {
      kind: 'item';
      key: string;
      entry: DayEntry;
      at: number;
      start?: number;
      end?: number;
      rangeId?: Id;
      /** It runs now: minutes left and the part done (0–1). */
      run?: { left: number; share: number };
      past: boolean;
    }
  | {
      kind: 'gap';
      key: string;
      from: number;
      to: number;
      rangeId: Id;
      /** Minutes of the span still free before the estimates (today: from now on; a past day: 0). */
      open: number;
      /** Minutes of it the estimates of the range's open tasks without a clock time take. */
      taken: number;
      /** What is left: open − taken. */
      free: number;
      /** The now line lies in this span. */
      now?: number;
      /** The span lies before now (or the day is past). */
      past: boolean;
      /** Its own time shows (not where it repeats the line above: the range's start or a block's end). */
      labelled: boolean;
    }
  | { kind: 'now'; key: string; at: number };

export type GapRow = Extract<DayRow, { kind: 'gap' }>;
export type ItemRow = Extract<DayRow, { kind: 'item' }>;

/** The ranges in time order as the load reads them. */
export function sectionsOf(ranges: readonly TimeRange[]): { range: TimeRange; id: Id; fromMin: number; toMin: number }[] {
  return ranges.map((range) => ({ range, id: range.id, fromMin: minutesOf(range.from), toMin: minutesOf(range.to) })).sort((a, b) => a.fromMin - b.fromMin);
}

/** The minutes an open task without a clock time asks of its range's free time (its estimate; done ones and appointments none). */
function askOf(e: DayEntry): number {
  return e.done || e.event ? 0 : (estimateShown(e) ?? 0);
}

/** The timeline rows of a day (parts from dayParts, the time ranges there are, the day's clock). */
export function timelineRows(parts: Pick<DayParts, 'timed' | 'ranged'>, ranges: readonly TimeRange[], clock: DayClock): DayRow[] {
  const sections = sectionsOf(ranges);
  const loads = rangeLoads([...parts.timed, ...parts.ranged], sections);
  const now = clock.now;
  const blocks = parts.timed.map((entry) => ({ entry, s: startMinOf(entry) ?? 0, e: endMinOf(entry) ?? 0 }));
  const used = new Set<Id>();
  const rows: DayRow[] = [];
  const itemRow = (entry: DayEntry, at: number, rangeId?: Id): ItemRow => {
    const s = startMinOf(entry);
    const e = endMinOf(entry);
    const row: ItemRow = { kind: 'item', key: `i-${entry.id}`, entry, at, past: clock.past };
    if (rangeId !== undefined) row.rangeId = rangeId;
    if (s === undefined || e === undefined) return row;
    row.start = s;
    row.end = e;
    const until = clockEndOf(e);
    if (now !== undefined && until <= now) row.past = true;
    if (now !== undefined && s <= now && now < until) row.run = { left: until - now, share: (now - s) / (until - s) };
    return row;
  };
  const outside = (until: number) => {
    for (const c of blocks) {
      if (used.has(c.entry.id)) continue;
      if (c.s >= until) break;
      used.add(c.entry.id);
      rows.push(itemRow(c.entry, c.s));
    }
  };
  sections.forEach((sec, index) => {
    const { range, fromMin: from, toMin: to } = sec;
    outside(from);
    rows.push({ kind: 'range', key: `r-${range.id}`, range, at: from, load: loads[index] });
    let ask = 0;
    for (const e of parts.ranged) {
      if (e.timeRangeId !== range.id) continue;
      rows.push(itemRow(e, from, range.id));
      ask += askOf(e);
    }
    const gap = (a: number, b: number) => {
      const past = clock.past || (now !== undefined && b <= now);
      const open = past ? 0 : now !== undefined ? b - Math.max(a, now) : b - a;
      const taken = Math.min(open, ask);
      ask -= taken;
      const row: GapRow = { kind: 'gap', key: `g-${range.id}-${a}`, from: a, to: b, rangeId: range.id, open, taken, free: open - taken, past, labelled: a !== from && rows[rows.length - 1]?.kind !== 'item' };
      rows.push(row);
    };
    // a block that began before the range and reaches into it takes its time there too (bug 1)
    let cursor = from;
    for (const c of blocks) if (c.s < from && c.e > cursor) cursor = c.e;
    for (const c of blocks) {
      if (used.has(c.entry.id) || c.s < from || c.s >= to) continue;
      used.add(c.entry.id);
      if (c.s - cursor >= MIN_GAP_MIN) gap(cursor, c.s);
      rows.push(itemRow(c.entry, c.s, range.id));
      cursor = Math.max(cursor, c.e);
    }
    if (to - cursor >= MIN_GAP_MIN) gap(cursor, to);
  });
  outside(24 * 60 + 1);
  if (now === undefined) return rows;
  if (rows.some((r) => r.kind === 'item' && r.run)) return rows;
  const gapAt = rows.findIndex((r) => r.kind === 'gap' && r.from <= now && now < r.to);
  if (gapAt >= 0) {
    rows[gapAt] = { ...(rows[gapAt] as GapRow), now };
    return rows;
  }
  const atOf = (r: DayRow) => (r.kind === 'gap' ? r.from : r.at);
  let i = rows.findIndex((r) => (r.kind === 'item' ? r.start !== undefined : true) && atOf(r) > now);
  if (i < 0) i = rows.length;
  rows.splice(i, 0, { kind: 'now', key: 'now', at: now });
  return rows;
}

/** The range that holds minute `m` (from ≤ m < to), else undefined. */
export function rangeAt(ranges: readonly TimeRange[], m: number): TimeRange | undefined {
  return ranges.find((r) => minutesOf(r.from) <= m && m < minutesOf(r.to));
}
