// Routine days in the calendar (W5 requirements 1 and 4; W-E10, W-E12, W-E14; r13-w5): every due day of a routine with points
// stands in the calendar like an item – on the day it lies now (moved within its week), at its time (moved, else the rule's),
// with the state of its day. Only patterns with points and a date (daily and every 2 to 6 days, several weekdays): x times a week
// stands in the tray as its week item (W-E14), patterns with at most one day a week are real items. Skipped, paused and not due
// days do not appear (a pause is a gap without occurrences). Computed per series and ISO week from rules, day entries and the
// week's item (title, column and label of this week); the calendar caches it per week and data state, never per frame.
// `moveDay` writes a move into the day's entry – only within its week (W-E10), only where the data can say it (a day of a rule
// with a time cannot become an all-day day: no field says „no time“). Pure TypeScript, deterministic.

import { daysToDate, isIsoDate, isoWeekOf } from '../domain/isoWeek';
import type { HHMM, Id, IsoDate, IsoWeek, Millis, Recurrence, RecurrenceDay, SectionEdit } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, weekItemOf } from './days';
import { dayEntryId, type SeriesItem } from './ids';
import { dayOf, hasPoints, mondayOfWeek } from './pattern';
import { withoutUndefined } from './splitSeries';
import type { Series } from './weekPlan';

/**
 * The state of a routine day (W5 requirement 1): its circle shows it; missed is grey with an empty circle. `past`: a day of an
 * appointment series before today (W-E12: no circle, never missed – R13-W5-B4).
 */
export type CalendarDayState = 'done' | 'missed' | 'open' | 'upcoming' | 'past';

/** Where a day stands in the calendar: the all-day row, a time range or a clock time. */
export type DayTime = { kind: 'allDay' } | { kind: 'range'; timeRangeId: Id } | { kind: 'time'; start: HHMM; end: HHMM };

/** One due day of a routine with points as the calendar shows it. */
export interface CalendarDay {
  seriesId: Id;
  /** Its identity: the original date (RECURRENCE-ID, WDH-04); its day entry is `<seriesId>~<key>`. */
  key: IsoDate;
  /** The day it lies on now (moved within its week, W-E10). */
  date: IsoDate;
  /** The ISO week of `key` (and of `date`). */
  week: IsoWeek;
  state: CalendarDayState;
  /** An appointment series (W-E12): no circle, never done. */
  event: boolean;
  /** „Als Routine zählen“ (W-E13: a „Routine“, else a „Wiederholung“). */
  counts: boolean;
  /** When it was checked (the day entry's `doneAt`). */
  doneAt?: Millis;
  /** Where it stands now. */
  time: DayTime;
  /** The time the rule gives it (a move back to it clears the moved time). */
  ruleTime: DayTime;
  /** Title, column and label of this week's item (the template's without one). */
  title: string;
  columnId: Id;
  labelId?: Id;
  /** The sortKey of the week's item ('' without): the routine days of a day keep the board's order among themselves. */
  order: string;
  /** The original date when it was moved away from it. */
  movedFrom?: IsoDate;
  /** The week item of its week (W-E1; the detail card's „Details“ opens it), when there is one. */
  itemId?: Id;
}

/** The patterns whose due days the calendar shows one by one (W5 requirement 1): points, not x times a week. */
export function showsDaysInCalendar(s: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek'>): boolean {
  return hasPoints(s) && s.timesPerWeek === undefined;
}

/** The time a rule gives its days. */
export function ruleTimeOf(s: Pick<Recurrence, 'timeRangeId' | 'start' | 'end'>): DayTime {
  if (s.timeRangeId !== undefined) return { kind: 'range', timeRangeId: s.timeRangeId };
  if (s.start !== undefined && s.end !== undefined) return { kind: 'time', start: s.start, end: s.end };
  return { kind: 'allDay' };
}

/** The moved time of a day entry, or undefined when its time is not moved (only its day, or nothing). */
export function movedTimeOf(e: RecurrenceDay | undefined): DayTime | undefined {
  if (e?.movedTimeRangeId !== undefined) return { kind: 'range', timeRangeId: e.movedTimeRangeId };
  if (e?.movedStart !== undefined && e.movedEnd !== undefined) return { kind: 'time', start: e.movedStart, end: e.movedEnd };
  return undefined;
}

export function sameDayTime(a: DayTime, b: DayTime): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'range' && b.kind === 'range') return a.timeRangeId === b.timeRangeId;
  if (a.kind === 'time' && b.kind === 'time') return a.start === b.start && a.end === b.end;
  return true;
}

function stateOf(r: Resolved, today: number): CalendarDayState {
  // R13-W5-B4: an appointment's day is never done nor missed – a past one reads like any past appointment (W-E12, BM-10)
  if (r.event) return (r.day as number) < today ? 'past' : r.day === today ? 'open' : 'upcoming';
  if (r.done) return 'done';
  if (r.deadline < today) return 'missed';
  return r.day === today ? 'open' : 'upcoming';
}

/** The days of one occurrence list that the calendar shows (points, a date, not skipped). */
function shown(r: Resolved): boolean {
  return r.points && r.occ.date !== undefined && r.occ.section.timesPerWeek === undefined && !r.skipped && r.day !== undefined;
}

/**
 * The routine days of `series` in the ISO week `week` (W5 requirement 1), ascending by the day they lie on, then by key. `items`
 * = the items (the series' own: the week's item for title, column and label). Empty for a series without points that week.
 */
export function calendarDaysOfWeek(series: Series, items: readonly SeriesItem[], week: IsoWeek, today: IsoDate): CalendarDay[] {
  const { seriesId } = series;
  const own = items.filter((i) => i.recurrenceId === seriesId);
  const idx = indexSeries(seriesId, series.sections, series.days, own);
  const monday = mondayOfWeek(week);
  const t = dayOf(today);
  const item = weekItemOf(idx, week);
  const out: CalendarDay[] = [];
  for (const r of resolvedIn(idx, monday, monday + 6)) {
    if (!shown(r) || r.occ.date === undefined || r.day === undefined) continue;
    const s = r.occ.section;
    const key = r.occ.date;
    const event = s.kind === 'event';
    const ruleTime = ruleTimeOf(s);
    const entry = idx.entries.get(key);
    const day: CalendarDay = {
      seriesId,
      key,
      date: daysToDate(r.day),
      week,
      state: stateOf(r, t),
      event,
      counts: !!s.counts,
      time: movedTimeOf(entry) ?? ruleTime,
      ruleTime,
      title: item?.title ?? s.title,
      columnId: item?.columnId ?? s.columnId,
      order: item?.sortKey ?? '',
    };
    if (!event && r.done && entry?.doneAt !== undefined) day.doneAt = entry.doneAt;
    const labelId = item ? item.labelId : s.labelId;
    if (labelId !== undefined) day.labelId = labelId;
    if (r.movedFrom !== undefined) day.movedFrom = daysToDate(r.movedFrom);
    if (item) day.itemId = item.id;
    out.push(day);
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Where a routine day goes (W5 requirement 4): a day of its week and a place there. */
export interface DayMove {
  date: IsoDate;
  time: DayTime;
}

/**
 * Move the routine day `key` of `series` to `to` (W5 requirement 4, W-E10): the move goes into its day entry (created when there is
 * none; a move back to the original day and the rule's time clears the fields and keeps the entry, G2 no. 2). undefined = not
 * allowed or no change: another week, a day that is not shown in the calendar (no points, x times a week, skipped, not due), the
 * all-day row for a day whose rule has a time (no field says „no time“), the place it stands on already. `ruleTime`: the time its
 * rule gives the day (the toast offers „Ab hier übernehmen“ for another one).
 */
export function moveDay(series: Series, key: IsoDate, to: DayMove, now: Millis): (SectionEdit<RecurrenceDay> & { after: RecurrenceDay; ruleTime: DayTime }) | undefined {
  if (!isIsoDate(key) || !isIsoDate(to.date) || isoWeekOf(to.date) !== isoWeekOf(key)) return undefined;
  const { seriesId } = series;
  const idx = indexSeries(seriesId, series.sections, series.days, []);
  const d = dayOf(key);
  const r = resolvedIn(idx, d, d).find((x) => x.occ.date === key);
  if (!r || !shown(r)) return undefined;
  const ruleTime = ruleTimeOf(r.occ.section);
  if (to.time.kind === 'allDay' && ruleTime.kind !== 'allDay') return undefined;
  if (to.time.kind === 'time' && to.time.start >= to.time.end) return undefined;
  const id = dayEntryId(seriesId, key);
  const before = series.days.find((e) => e.id === id) ?? null;
  const ruled = sameDayTime(to.time, ruleTime);
  const after = withoutUndefined<RecurrenceDay>({
    ...(before ?? { id, seriesId, key }),
    movedDate: to.date === key ? undefined : to.date,
    movedStart: !ruled && to.time.kind === 'time' ? to.time.start : undefined,
    movedEnd: !ruled && to.time.kind === 'time' ? to.time.end : undefined,
    movedTimeRangeId: !ruled && to.time.kind === 'range' ? to.time.timeRangeId : undefined,
    updatedAt: now,
  });
  const same = (a: RecurrenceDay | null, b: RecurrenceDay) =>
    (a?.movedDate ?? undefined) === b.movedDate && (a?.movedStart ?? undefined) === b.movedStart && (a?.movedEnd ?? undefined) === b.movedEnd && (a?.movedTimeRangeId ?? undefined) === b.movedTimeRangeId;
  if (same(before, after)) return undefined;
  return { id, before, after, ruleTime };
}
