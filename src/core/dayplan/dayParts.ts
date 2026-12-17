// The parts of one day in the day plan (r14-tp1, Paket TP1 requirement 1, TP-E5): what stands in the timeline, in „Heute ohne
// Uhrzeit“ and in „Aus dieser Woche“, the points of the week strip and what progress and day close count – from ONE pass over
// all items (requirement 6: a day of 60 among 1 000 items reads every item once). Only visible columns count. A week item whose
// days stand in the calendar one by one (weekItemInDays, passed in as `inDays`) is no item of the day: its routine days are.
// Taken from the prototype's useDayData (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx) and corrected: a range that is gone
// counts as no range, „seit …“ follows todaySince alone, „Aus dieser Woche“ keeps routines of „x times a week“, done items leave
// the lists when „Erledigte anzeigen“ is off but still count, keys tie-break by id. Pure TypeScript, deterministic.

import { durationOf } from '../domain/duration';
import { shownDone } from '../domain/doneFilter';
import { isoWeekOf, weekDays } from '../domain/isoWeek';
import { todaySince } from '../domain/slots';
import { compareBySortKey } from '../domain/sortKeys';
import type { CategoryColorKey, Column, Id, IsoDate, IsoWeek, Item, TimeRange } from '../domain/types';
import { type DayEntry, entryOfItem, entryOfRoutine, type RoutineDay, startMinOf } from './dayEntry';

/** What a day is built from. */
export interface DayInput {
  day: IsoDate;
  today: IsoDate;
  /** Every item of the store; read once. */
  items: Iterable<Item>;
  /** The routine days of the day's ISO week (all seven days: the week strip shows their points). */
  routineDays: readonly RoutineDay[];
  /** The visible columns, in their order. */
  columns: readonly Column[];
  /** The time ranges there are (a range an item names that is not here counts as none). */
  ranges: readonly Pick<TimeRange, 'id'>[];
  /** „Erledigte anzeigen“: false takes done tasks out of the lists (progress and day close still count them). */
  showDone: boolean;
  /** A week item whose days stand in the calendar one by one (ui weekItemInDays). */
  inDays: (item: Item) => boolean;
}

/** One column's items of „Aus dieser Woche“. */
export interface PoolGroup {
  column: Column;
  items: Item[];
}

export interface DayParts {
  day: IsoDate;
  week: IsoWeek;
  /** Shown items with a clock time, by start, then key and id. */
  timed: DayEntry[];
  /** Shown items in an existing range without a clock time: routine days first, then key and id (as the calendar's section). */
  ranged: DayEntry[];
  /** „Heute ohne Uhrzeit“: shown items without clock time and range – all-day appointments first, then column, key, id. */
  loose: DayEntry[];
  /** „Aus dieser Woche“: open items of the week without a day, by column (empty columns left out). */
  pool: PoolGroup[];
  poolCount: number;
  /** Every entry of the day – done ones hidden by the filter too – and on today the „seit …“ ones: progress and day close. */
  counted: DayEntry[];
  /** The columns of the dated items and routine days per day of the week (the week strip's points), in reading order. */
  dated: Map<IsoDate, Id[]>;
}

/** The parts of `input.day` (one pass over `input.items`). */
export function dayParts(input: DayInput): DayParts {
  const { day, today, showDone } = input;
  const week = isoWeekOf(day);
  const order = new Map(input.columns.map((c, i) => [c.id, i]));
  const rangeIds = new Set(input.ranges.map((r) => r.id));
  const dated = new Map<IsoDate, Id[]>(weekDays(week).map((d) => [d, []]));
  const counted: DayEntry[] = [];
  const pool = new Map<Id, Item[]>();
  for (const it of input.items) {
    if (!order.has(it.columnId) || input.inDays(it)) continue;
    if (it.date !== undefined) {
      dated.get(it.date)?.push(it.columnId);
      if (it.date === day) counted.push(entryOfItem(it));
      else if (day === today) {
        const since = todaySince(it, today);
        if (since !== undefined) counted.push(entryOfItem(it, since));
      }
    } else if (it.week === week && !shownDone(it)) {
      const list = pool.get(it.columnId);
      if (list) list.push(it);
      else pool.set(it.columnId, [it]);
    }
  }
  for (const r of input.routineDays) {
    if (!order.has(r.columnId)) continue;
    dated.get(r.date)?.push(r.columnId);
    if (r.date === day) counted.push(entryOfRoutine(r));
  }
  const timed: DayEntry[] = [];
  const ranged: DayEntry[] = [];
  const loose: DayEntry[] = [];
  for (const e of counted) {
    if (!showDone && e.done) continue;
    if (e.since !== undefined) loose.push(e);
    else if (e.start) timed.push(e);
    else if (e.timeRangeId && rangeIds.has(e.timeRangeId)) ranged.push(e);
    else loose.push(e);
  }
  timed.sort((a, b) => (startMinOf(a) ?? 0) - (startMinOf(b) ?? 0) || compareBySortKey(a, b));
  ranged.sort(compareBySortKey);
  const col = (e: { columnId: Id }) => order.get(e.columnId) ?? 0;
  loose.sort((a, b) => Number(!isAllDayEvent(a)) - Number(!isAllDayEvent(b)) || col(a) - col(b) || compareBySortKey(a, b));
  for (const list of dated.values()) list.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const groups: PoolGroup[] = [];
  let poolCount = 0;
  for (const column of input.columns) {
    const items = pool.get(column.id);
    if (!items) continue;
    items.sort(compareBySortKey);
    groups.push({ column, items });
    poolCount += items.length;
  }
  return { day, week, timed, ranged, loose, pool: groups, poolCount, counted, dated };
}

function isAllDayEvent(e: DayEntry): boolean {
  return e.event && e.since === undefined;
}

/** The points of one day in the week strip: one per dated item and routine day in its column's colour; `more` = „+“. */
export interface DayDots {
  date: IsoDate;
  colors: CategoryColorKey[];
  /** More than fit: the last place shows „+“ instead of a point. */
  more: boolean;
}

/** The week strip (TP-E5): at most `max` places per day, in column order; too many = `max − 1` points and „+“. */
export function weekDots(parts: Pick<DayParts, 'dated'>, columns: readonly Column[], max: number): DayDots[] {
  const color = new Map(columns.map((c) => [c.id, c.colorKey]));
  const out: DayDots[] = [];
  for (const [date, ids] of parts.dated) {
    const all = ids.map((id) => color.get(id) ?? 'blue');
    const more = all.length > max;
    out.push({ date, colors: more ? all.slice(0, Math.max(0, max - 1)) : all, more });
  }
  return out;
}

/**
 * Progress of the day (TP-E5): done of all tasks and routine days (no appointments), and the sum of their durations. `events`
 * (Nachbesserung r14-tp3, R14-TP3-B3/G5): the day's appointments, counted apart – a day with appointments only is not „Nichts
 * geplant“ (dayHead progressLine). Left out = none.
 */
export interface DayProgress {
  done: number;
  total: number;
  plannedMin: number;
  doneMin: number;
  events?: number;
}

export function progressOf(parts: Pick<DayParts, 'counted'>): DayProgress {
  const p: DayProgress = { done: 0, total: 0, plannedMin: 0, doneMin: 0, events: 0 };
  for (const e of parts.counted) {
    if (e.event) {
      p.events = (p.events ?? 0) + 1;
      continue;
    }
    const d = durationOf(e) ?? 0;
    p.total += 1;
    p.plannedMin += d;
    if (e.done) {
      p.done += 1;
      p.doneMin += d;
    }
  }
  return p;
}
