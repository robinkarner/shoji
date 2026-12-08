// The things of one day in the day plan (r14-tp1, Auftrag runde14-1.1-tagesplan Paket TP1, TP-E1, TP-E5; Robin N284, N290, N291):
// one shape for a stored item and for a routine day, and the clock of the day shown. The day plan is a cut through the board
// (TP-E1): it reads the items as they are and writes only the fields the board, the calendar and the details write (TP-E3).
// A routine day comes in as a plain type – the UI maps its calendar item (src/ui/calendar/routineDays.ts) to it, because
// src/core imports nothing from src/ui. Pure TypeScript, deterministic: times are strings, „now“ comes in as a minute of the
// day, never a Date (a change of daylight saving time does nothing here).

import { durationOf } from '../domain/duration';
import { shownDone } from '../domain/doneFilter';
import { isEvent } from '../domain/itemKind';
import { isoWeekOf, minutesOf } from '../domain/isoWeek';
import type { HHMM, Id, IsoDate, IsoWeek, Item, Weekday } from '../domain/types';
import { MIN_DURATION_MIN } from '../domain/validate';

/** A free span shorter than this is no row of its own (minutes, TP-E6). */
export const MIN_GAP_MIN = 15;
/** The duration of an item without one when it gets a clock time (minutes, TP-E8). */
export const DEFAULT_DURATION_MIN = 30;
/** From this minute on „Beginnen“ is not offered (23:40, TP-E8): a start of 23:45 would leave less than 15 minutes. */
export const BEGIN_LAST_MIN = 23 * 60 + 40;
/** The day close opens at 18:00 when there are no time ranges (V1093, TP-E8). */
export const CLOSE_DEFAULT_MIN = 18 * 60;
/** The last minute a clock time may end at (Plan §5.2). */
export const DAY_LAST_MIN = 23 * 60 + 59;

/** A routine day as the day plan reads it (requirement 3): start, end, range, title, column, done, appointment. */
export interface RoutineDay {
  /** The day entry's id (`<seriesId>~<key>`). */
  id: Id;
  title: string;
  columnId: Id;
  date: IsoDate;
  start?: HHMM;
  end?: HHMM;
  timeRangeId?: Id;
  done: boolean;
  event: boolean;
  /** Order among the day's routine days (the board's order of their week items); without it the id decides. */
  order?: string;
}

/** One thing of the day: a stored item or a routine day, with what the rules read of it. */
export interface DayEntry {
  id: Id;
  title: string;
  columnId: Id;
  week: IsoWeek;
  date?: IsoDate;
  /** The board key; a routine day's begins with a space, so routine days lead their list (as in the calendar). */
  sortKey: string;
  start?: HHMM;
  end?: HHMM;
  timeRangeId?: Id;
  durationMin?: number;
  /** Reads as done: a done task or routine day – an appointment never (shownDone). */
  done: boolean;
  event: boolean;
  /** The stored item; absent for a routine day. Every action takes this one. */
  item?: Item;
  /** The routine day; absent for a stored item. */
  routine?: RoutineDay;
  /** „seit Di“: an open task of an earlier day of this week that stands in today's list (todaySince). */
  since?: Weekday;
}

export function entryOfItem(item: Item, since?: Weekday): DayEntry {
  const e: DayEntry = { id: item.id, title: item.title, columnId: item.columnId, week: item.week, sortKey: item.sortKey, done: shownDone(item), event: isEvent(item), item };
  if (item.date !== undefined) e.date = item.date;
  if (item.start !== undefined) e.start = item.start;
  if (item.end !== undefined) e.end = item.end;
  if (item.timeRangeId !== undefined) e.timeRangeId = item.timeRangeId;
  if (item.durationMin !== undefined) e.durationMin = item.durationMin;
  if (since !== undefined) e.since = since;
  return e;
}

export function entryOfRoutine(day: RoutineDay): DayEntry {
  const e: DayEntry = {
    id: day.id,
    title: day.title,
    columnId: day.columnId,
    week: isoWeekOf(day.date),
    date: day.date,
    sortKey: ` ${day.order ?? ''}~${day.id}`,
    done: day.done && !day.event,
    event: day.event,
    routine: day,
  };
  if (day.start !== undefined) e.start = day.start;
  if (day.end !== undefined) e.end = day.end;
  if (day.timeRangeId !== undefined) e.timeRangeId = day.timeRangeId;
  return e;
}

/** The clock of the day shown: `now` only on today (a minute of the day), `past` for a day before today. */
export interface DayClock {
  day: IsoDate;
  today: IsoDate;
  now?: number;
  past: boolean;
}

export function dayClock(day: IsoDate, today: IsoDate, nowMin: number): DayClock {
  if (day === today) return { day, today, now: Math.max(0, Math.min(DAY_LAST_MIN, Math.floor(nowMin))), past: false };
  return { day, today, past: day < today };
}

/** Start minute of a clock time, else undefined. */
export function startMinOf(e: Pick<DayEntry, 'start'>): number | undefined {
  return e.start ? minutesOf(e.start) : undefined;
}

/** End minute of a clock time (without an end: its duration, else 30 min), else undefined. */
export function endMinOf(e: Pick<DayEntry, 'start' | 'end' | 'durationMin'>): number | undefined {
  if (!e.start) return undefined;
  const s = minutesOf(e.start);
  const end = e.end ? minutesOf(e.end) : s + (durationOf(e) ?? DEFAULT_DURATION_MIN);
  return end > s ? end : s + DEFAULT_DURATION_MIN;
}

/** The end as the clock reads it: an end of 23:59 lasts to the end of the day (it still runs at 23:59). */
export function clockEndOf(end: number): number {
  return end >= DAY_LAST_MIN ? 24 * 60 : end;
}

/** Minutes rounded down / up to five („Beginnen“ rounds down, TP-E8; a place in free time never lies before now). */
export function floor5(minutes: number): number {
  return Math.floor(minutes / 5) * 5;
}
export function ceil5(minutes: number): number {
  return Math.ceil(minutes / 5) * 5;
}

/**
 * A clock time from `start` for `wanted` minutes that never begins earlier (TP-E8: near midnight the duration gets shorter, never
 * the start earlier); undefined when less than 15 minutes are left before 23:59.
 */
export function fitBeforeMidnight(start: number, wanted: number): { start: number; duration: number } | undefined {
  const duration = Math.min(Math.max(MIN_DURATION_MIN, Math.round(wanted)), DAY_LAST_MIN - start);
  return duration >= MIN_DURATION_MIN ? { start, duration } : undefined;
}
