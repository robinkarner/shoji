// Checking one day of a routine with points (W2 requirement 1, toggleRecurringDay; W-E2 mirror, W-E3, W-E14; r13-w2): „Haken
// heute“ in the today row and „Nachtragen“ on a past point. One day entry (`<seriesId>~<original date>`, created or its `doneAt`
// set or cleared – taking back clears the field and keeps the entry, G2 no. 2) and, in the same action, the mirror `doneAt` of the
// week item when „Woche erledigt“ changes. The caller writes both as ONE undo entry (G2 no. 4). Future days and appointment
// series never take a check; a day that is not due takes none either. Pure TypeScript, deterministic.

import { isIsoDate } from '../domain/isoWeek';
import type { Id, IsoDate, Millis, RecurrenceDay, SectionEdit } from '../domain/types';
import { indexSeries, resolvedIn, weekSpan } from './days';
import { dayEntryId, type SeriesItem } from './ids';
import { dayOf, hasPoints, mondayOfDay, weekOfDay } from './pattern';
import type { Series, SeriesPatch } from './weekPlan';
import { occurrenceOn, weekViewOf } from './weekView';

export interface DayToggle {
  seriesId: Id;
  /** The day that was switched (where its point stands). */
  date: IsoDate;
  /** The occurrence's key (its original date; x times a week: the day itself). */
  key: IsoDate;
  /** Checked after the toggle. */
  done: boolean;
  entry: SectionEdit<RecurrenceDay> & { after: RecurrenceDay };
  /** The week item's mirror (W-E2), when „Woche erledigt“ changes and the week item exists. */
  mirror?: SeriesPatch;
}

/** The entry without `doneAt` (taking a check back keeps the entry, G2 no. 2). */
function withoutDone(e: RecurrenceDay): RecurrenceDay {
  const { doneAt: _doneAt, ...rest } = e;
  return rest;
}

/**
 * Toggle the check of `date` (≤ today) in `series` – the occurrence whose point stands on that day (a day moved within its week
 * is checked where it lies now). `items` = the items (the series' week item for the mirror). undefined = nothing to switch: a
 * future day, a day that is not due, a week without points, an appointment series. r13-w5: `pick` (the occurrence's original
 * date) picks the occurrence among several on that day (the calendar's routine day).
 */
export function toggleDay(series: Series, items: readonly SeriesItem[], date: IsoDate, today: IsoDate, now: Millis, pick?: IsoDate): DayToggle | undefined {
  if (!isIsoDate(date) || !isIsoDate(today) || date > today) return undefined;
  const { seriesId } = series;
  const own = items.filter((i) => i.recurrenceId === seriesId);
  const idx = indexSeries(seriesId, series.sections, series.days, own);
  const d = dayOf(date);
  const monday = mondayOfDay(d);
  const week = weekOfDay(d);
  const inWeek = resolvedIn(idx, monday, monday + 6);
  const section = weekSpan(idx, week, inWeek)?.section;
  if (!section || section.kind === 'event' || !hasPoints(section)) return undefined;
  let key: IsoDate;
  const perWeek = inWeek.find((r) => r.target !== undefined);
  if (perWeek) {
    if (perWeek.event || d < perWeek.occ.first || d > perWeek.occ.last) return undefined;
    key = date;
  } else {
    // r13-w5: the calendar names the occurrence by its key – two days moved onto one day stay apart; without one the day's own
    // occurrence goes first, else one moved onto it (R13-W5-B3: the same one the today row shows, `occurrenceOn`)
    const hit = occurrenceOn(inWeek, d, pick);
    if (!hit || hit.occ.date === undefined) return undefined;
    key = hit.occ.date;
  }
  const id = dayEntryId(seriesId, key);
  const before = series.days.find((e) => e.id === id) ?? null;
  const wasDone = before?.doneAt !== undefined;
  const after: RecurrenceDay = wasDone ? { ...withoutDone(before as RecurrenceDay), updatedAt: now } : { ...(before ?? { id, seriesId, key }), doneAt: now, updatedAt: now };
  const out: DayToggle = { seriesId, date, key, done: !wasDone, entry: { id, before, after } };
  // the mirror (W-E2): the week as it is after the toggle
  const days = [...series.days.filter((e) => e.id !== id), after];
  const next = indexSeries(seriesId, series.sections, days, own);
  const view = weekViewOf(next, week, dayOf(today));
  const item = next.claimants.get(week)?.[0];
  if (item) {
    const want = view.weekDone ? (view.mirrorAt ?? now) : undefined;
    if (item.doneAt !== want) out.mirror = { itemId: item.id, before: { doneAt: item.doneAt, updatedAt: item.updatedAt }, after: { doneAt: want, updatedAt: now } };
  }
  return out;
}
