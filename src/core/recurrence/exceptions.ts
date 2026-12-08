// Exceptions, pausing, deleting and the goal of a series (W4 requirements 3 to 6; W-E5 to W-E9, V346 „datum x in der zukunft
// ausgenommen“; r13-w4). Everything here plans rows; the store writes them as ONE undo entry each (G2 no. 4) and runs weekPlan on
// the result in the same entry (W-E9: a week without a due day loses its untouched week item, a touched one stays).
// - „Diesen Tag auslassen“ sets `skipped` on the occurrence's day entry (its original date, RECURRENCE-ID), „Diese Woche
//   auslassen“ (x times a week, without a day) on the week's entry; „Zurücknehmen“ clears the field and keeps the entry (G2 no. 2),
//   so nothing comes back after a sync. A done occurrence is history: it is never skipped.
// - „Nur <Tag> / Nur diese Woche“ of a deletion skips the week as a whole (the week's entry) – every open due day of it, whatever
//   day the rule names later – and removes its week item; weekPlan creates none for a week skipped as a whole. Checks stay.
// - „Ab hier beenden“ ends the series the day before (sections from then on go), „Ganze Routine“ removes rule, day entries and
//   week items.
// - Pausieren and Fortsetzen through splitSeries and resumeSeries (W-E8): a gap between two sections, nothing stored per day.
// Pure TypeScript, deterministic.

import { addDays, daysToDate, isIsoDate, isIsoWeek, isoWeekOf, weekLabel } from '../domain/isoWeek';
import type { Id, IsoDate, IsoWeek, Millis, Recurrence, RecurrenceDay, SectionEdit } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, type SeriesIndex, weekSpan } from './days';
import { dayEntryId, originWeekOf, type SeriesItem } from './ids';
import { dayOf, hasPoints, isWeekPattern, mondayOfWeek, sortSections, type Span, spanAt, spansOf } from './pattern';
import type { GoalState } from './seriesStats';
import { clean, resumeSeries, splitSeries, withoutUndefined } from './splitSeries';
import type { Series } from './weekPlan';

/** What „auslassen“ means at one place: the entry it writes, and whether the occurrence is skipped or done now. */
export interface SkipTarget {
  seriesId: Id;
  /** Key of the day entry a skip writes: the occurrence's original date, or the week (x times a week, without a day). */
  key: IsoDate | IsoWeek;
  /** „Diesen Tag auslassen“ or „Diese Woche auslassen“ (W-E14). */
  scope: 'day' | 'week';
  /** The entry that skips it now – its own, or the week's (a week skipped as a whole); undefined = not skipped. */
  skippedBy?: IsoDate | IsoWeek;
  /** Done (a check, or the week item's `doneAt`): history, never skipped. */
  done: boolean;
  /** The week the occurrence belongs to (its original week). */
  week: IsoWeek;
  /** Where it lies now (scope 'day'). */
  date?: IsoDate;
}

function ownItems(series: Series, items: readonly SeriesItem[]): SeriesItem[] {
  return items.filter((i) => i.recurrenceId === series.seriesId);
}

function indexOf(series: Series, items: readonly SeriesItem[]): SeriesIndex {
  return indexSeries(series.seriesId, series.sections, series.days, ownItems(series, items));
}

function weekResolved(idx: SeriesIndex, week: IsoWeek): Resolved[] {
  const monday = mondayOfWeek(week);
  return resolvedIn(idx, monday, monday + 6);
}

/** Is the week's occurrence a whole week (x times a week, a week without a day)? */
function wholeWeek(idx: SeriesIndex, week: IsoWeek, inWeek: readonly Resolved[]): boolean {
  const s = weekSpan(idx, week, inWeek)?.section;
  return !!s && isWeekPattern(s);
}

function targetOf(idx: SeriesIndex, week: IsoWeek, r: Resolved): SkipTarget {
  const key = r.occ.date ?? week;
  // skipped by its own entry, else by the week's (a week skipped as a whole)
  const skippedBy = !r.skipped ? undefined : idx.entries.get(key)?.skipped === true ? key : week;
  if (r.occ.date === undefined) return { seriesId: idx.seriesId, key: week, scope: 'week', skippedBy, done: r.done, week };
  // a date occurrence always lies on a day (resolve)
  return { seriesId: idx.seriesId, key: r.occ.date, scope: 'day', skippedBy, done: r.done, week, date: daysToDate(r.day as number) };
}

/**
 * „Diesen Tag auslassen“ at `date` (a point, a cell of the grid, „+ Datum“): the occurrence whose day is `date` – for x times a week
 * and a week without a day the week of `date`. undefined: nothing is due there (a day the pattern does not name, a pause, before
 * the start, after the end).
 */
export function skipTargetAt(series: Series, items: readonly SeriesItem[], date: IsoDate, pick?: IsoDate): SkipTarget | undefined {
  if (!isIsoDate(date)) return undefined;
  const idx = indexOf(series, items);
  return targetAtIdx(idx, date, (w) => weekResolved(idx, w), pick);
}

/** skipTargetAt on an index built once; `inWeekOf` resolves a week (a caller over many days caches it, r13-g29). */
function targetAtIdx(idx: SeriesIndex, date: IsoDate, inWeekOf: (week: IsoWeek) => Resolved[], pick?: IsoDate): SkipTarget | undefined {
  const week = isoWeekOf(date);
  const inWeek = inWeekOf(week);
  const d = dayOf(date);
  if (wholeWeek(idx, week, inWeek)) {
    const r = inWeek.find((x) => x.occ.date === undefined && d >= x.occ.first && d <= x.occ.last);
    return r ? targetOf(idx, week, r) : undefined;
  }
  // r13-w5: `pick` (an occurrence's original date) names one of several lying on the day; else the day's own goes first
  const lying = inWeek.filter((x) => x.occ.date !== undefined && x.day === d && (pick === undefined || x.occ.date === pick));
  const r = lying.find((x) => x.occ.date === date) ?? lying[0];
  return r ? targetOf(idx, r.occ.week, r) : undefined;
}

/**
 * „Diesen Tag auslassen“ in the item's menu (W4 requirement 3): its occurrence – the week's for x times a week and without a day;
 * for points today, where today is due in the item's week (like the circle outside the today row, W-E11); else the first open one
 * of its original week. undefined: nothing to skip there.
 */
export function skipTargetOfItem(series: Series, items: readonly SeriesItem[], item: Pick<SeriesItem, 'id' | 'week'>, today: IsoDate): SkipTarget | undefined {
  const idx = indexOf(series, items);
  const week = originWeekOf(item, series.seriesId, idx.start);
  const inWeek = weekResolved(idx, week);
  const section = weekSpan(idx, week, inWeek)?.section;
  if (!section) return undefined;
  if (isWeekPattern(section)) {
    const r = inWeek.find((x) => x.occ.date === undefined);
    return r ? targetOf(idx, week, r) : undefined;
  }
  if (hasPoints(section) && section.kind !== 'event') {
    if (week !== isoWeekOf(today)) return undefined;
    const r = inWeek.find((x) => x.occ.date !== undefined && x.day === dayOf(today));
    return r ? targetOf(idx, week, r) : undefined;
  }
  // one due day a week at most: its occurrence
  const r = inWeek.find((x) => x.occ.date !== undefined);
  return r ? targetOf(idx, week, r) : undefined;
}

/** A day entry edit with its row after the change. */
export type DayEdit = SectionEdit<RecurrenceDay> & { after: RecurrenceDay };

/**
 * The day entry `key` with `skipped` set or cleared (G2 no. 2: clearing keeps the entry). undefined: it is like that already.
 */
export function skipEntry(series: Pick<Series, 'seriesId' | 'days'>, key: IsoDate | IsoWeek, skipped: boolean, now: Millis): DayEdit | undefined {
  const id = dayEntryId(series.seriesId, key);
  const before = series.days.find((e) => e.id === id) ?? null;
  if ((before?.skipped === true) === skipped) return undefined;
  const base: RecurrenceDay = before ?? { id, seriesId: series.seriesId, key, updatedAt: now };
  return { id, before, after: withoutUndefined<RecurrenceDay>({ ...base, skipped: skipped ? true : undefined, updatedAt: now }) };
}

/** A future exception of the section („Ausnahmen: 24.12. ×“): the entry to clear and the day to show. */
export interface ExceptionRow {
  /** Key of the entry that skips it (× clears it). */
  key: IsoDate | IsoWeek;
  /** The day shown: the occurrence's day, a week's Monday. */
  date: IsoDate;
  scope: 'day' | 'week';
}

/**
 * The skipped occurrences from today on (W4 requirement 3: „künftige ausgelassene Tage mit ×“), ascending: a day entry by its
 * date, a week entry by the open due days of its week (one row per entry for a whole-week pattern). Skips of days that are no
 * longer due (the rule changed) are left out.
 */
export function futureExceptions(series: Series, items: readonly SeriesItem[], today: IsoDate): ExceptionRow[] {
  if (!isIsoDate(today)) return [];
  const idx = indexOf(series, items);
  const t = dayOf(today);
  const rows: ExceptionRow[] = [];
  for (const e of idx.entries.values()) {
    if (e.skipped !== true) continue;
    if (isIsoDate(e.key)) {
      const d = dayOf(e.key);
      if (d < t) continue;
      const r = resolvedIn(idx, d, d).find((x) => x.occ.date === e.key);
      if (r && !r.done) rows.push({ key: e.key, date: r.day !== undefined ? daysToDate(r.day) : e.key, scope: 'day' });
      continue;
    }
    if (!isIsoWeek(e.key)) continue;
    const inWeek = weekResolved(idx, e.key);
    const monday = mondayOfWeek(e.key);
    if (monday + 6 < t) continue;
    if (wholeWeek(idx, e.key, inWeek)) {
      if (inWeek.some((x) => x.occ.date === undefined && !x.done)) rows.push({ key: e.key, date: daysToDate(monday), scope: 'week' });
      continue;
    }
    // a week skipped as a whole („Nur diese Woche“): its one open day by its date, several as the week („KW 44“)
    const open = inWeek.filter((r) => r.occ.date !== undefined && !r.done && r.day !== undefined && r.day >= t && idx.entries.get(r.occ.date as string)?.skipped !== true);
    if (open.length === 1) rows.push({ key: e.key, date: daysToDate(open[0].day as number), scope: 'day' });
    else if (open.length > 1) rows.push({ key: e.key, date: daysToDate(monday), scope: 'week' });
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** „+ Datum“ (W4 requirement 3): the occurrence on `date` to skip, or why not. */
export function exceptionAt(series: Series, items: readonly SeriesItem[], date: IsoDate, today: IsoDate): { target: SkipTarget } | { error: string } {
  if (!isIsoDate(date)) return { error: 'Datum als TT.MM.JJJJ eingeben, z. B. 24.12.2026.' };
  if (date < today) return { error: 'Vergangene Tage lässt du im Raster aus.' };
  return checkedTarget(skipTargetAt(series, items, date), date);
}

/** Why the target found at `date` cannot be skipped (nothing due, done, skipped already), else the target. */
function checkedTarget(target: SkipTarget | undefined, date: IsoDate): { target: SkipTarget } | { error: string } {
  if (!target) return { error: `Am ${dayText(date)} ist nichts fällig.` };
  if (target.done) return { error: `${dayText(date)} ist schon geschafft.` };
  if (target.skippedBy !== undefined) return { error: `${dayText(date)} ist schon ausgelassen.` };
  return { target };
}

/** A week resolver that resolves each week once (a span of many days, r13-g29). */
function weekCache(idx: SeriesIndex): (week: IsoWeek) => Resolved[] {
  const cache = new Map<IsoWeek, Resolved[]>();
  return (week) => {
    let r = cache.get(week);
    if (!r) {
      r = weekResolved(idx, week);
      cache.set(week, r);
    }
    return r;
  };
}

/**
 * „+ Datum“ in the date picker (r13-g29, G29-E2): exceptionAt's reason for every day from `first` to `last` (inclusive),
 * undefined = the day can be skipped. One index and each week resolved once for the whole span – the picker asks once per month
 * it shows, not once per cell and render.
 */
export function exceptionReasons(series: Series, items: readonly SeriesItem[], first: IsoDate, last: IsoDate, today: IsoDate): Map<IsoDate, string | undefined> {
  const out = new Map<IsoDate, string | undefined>();
  if (!isIsoDate(first) || !isIsoDate(last) || !isIsoDate(today)) return out;
  const idx = indexOf(series, items);
  const inWeekOf = weekCache(idx);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (d < today) out.set(d, 'Vergangene Tage lässt du im Raster aus.');
    else {
      const r = checkedTarget(targetAtIdx(idx, d, inWeekOf), d);
      out.set(d, 'error' in r ? r.error : undefined);
    }
  }
  return out;
}

/**
 * Whether „+ Datum“ picks days or weeks (r13-g29, G29-E2): weeks for x times a week and a week without a day – the pattern of the
 * section running today, else of the next one to come, else of the last one.
 */
export function exceptionMode(series: Series, today: IsoDate): 'day' | 'week' {
  if (!isIsoDate(today)) return 'day';
  const spans = spansOf(series.sections.filter((s) => s.seriesId === series.seriesId));
  const t = dayOf(today);
  const section = (spanAt(spans, t) ?? spans.find((sp) => sp.start > t) ?? spans[spans.length - 1])?.section;
  return section && isWeekPattern(section) ? 'week' : 'day';
}

/** weekExceptionAt on an index built once. */
function weekCheckIdx(idx: SeriesIndex, week: IsoWeek, t: number, inWeek: readonly Resolved[]): { target: SkipTarget; at: IsoDate } | { error: string } {
  const monday = mondayOfWeek(week);
  if (monday + 6 < t) return { error: 'Vergangene Wochen lässt du im Raster aus.' };
  if (!wholeWeek(idx, week, inWeek)) {
    return inWeek.some((x) => x.occ.date !== undefined) ? { error: `In ${weekLabel(week)} lässt du einzelne Tage aus.` } : { error: `In ${weekLabel(week)} ist nichts fällig.` };
  }
  // the week's occurrence on a day from today on (a week begun before the series, or ended in it, is due on part of its days)
  const r = inWeek.find((x) => x.occ.date === undefined && x.occ.last >= t);
  if (!r) return { error: `In ${weekLabel(week)} ist nichts fällig.` };
  const target = targetOf(idx, week, r);
  if (target.done) return { error: `${weekLabel(week)} ist schon geschafft.` };
  if (target.skippedBy !== undefined) return { error: `${weekLabel(week)} ist schon ausgelassen.` };
  // the day skipRecurringDay takes for it: its first due day from today on (skipTargetAt finds the week there)
  return { target, at: daysToDate(Math.max(r.occ.first, t)) };
}

/**
 * „+ Datum“ of x times a week and a week without a day, in the picker's week mode (r13-g29, G29-E2): the week's occurrence to skip
 * and the day to hand to skipRecurringDay for it, or why not (past, nothing due, days of their own, done, skipped already).
 */
export function weekExceptionAt(series: Series, items: readonly SeriesItem[], week: IsoWeek, today: IsoDate): { target: SkipTarget; at: IsoDate } | { error: string } {
  if (!isIsoWeek(week) || !isIsoDate(today)) return { error: 'Woche als KW eingeben, z. B. 52.' };
  const idx = indexOf(series, items);
  return weekCheckIdx(idx, week, dayOf(today), weekResolved(idx, week));
}

/** weekExceptionAt's reason for each of `weeks` (undefined = it can be skipped): one index for all – the picker asks once per month. */
export function weekExceptionReasons(series: Series, items: readonly SeriesItem[], weeks: readonly IsoWeek[], today: IsoDate): Map<IsoWeek, string | undefined> {
  const out = new Map<IsoWeek, string | undefined>();
  if (!isIsoDate(today)) return out;
  const idx = indexOf(series, items);
  const t = dayOf(today);
  for (const week of weeks) {
    if (!isIsoWeek(week)) continue;
    const r = weekCheckIdx(idx, week, t, weekResolved(idx, week));
    out.set(week, 'error' in r ? r.error : undefined);
  }
  return out;
}

/** How far „Nächstes Mal“ looks ahead (G29 requirement 1): beyond it the quick choice is left out. */
export const NEXT_SKIP_DAYS = 400;

/**
 * „Nächstes Mal“ of „+ Datum“ (r13-g29, G29-E2): the next day from today on that can be skipped – for x times a week and a week
 * without a day (exceptionMode) the next week from this one on – at most NEXT_SKIP_DAYS ahead; undefined = none (the quick choice
 * is left out). The same reasons as the picker's cells (exceptionReasons, weekExceptionAt).
 */
export function nextSkippableDay(series: Series, items: readonly SeriesItem[], today: IsoDate): { date: IsoDate } | { week: IsoWeek } | undefined {
  if (!isIsoDate(today)) return undefined;
  const idx = indexOf(series, items);
  const inWeekOf = weekCache(idx);
  const t = dayOf(today);
  const lastDay = t + NEXT_SKIP_DAYS;
  if (exceptionMode(series, today) === 'week') {
    for (let monday = mondayOfWeek(isoWeekOf(today)); monday <= lastDay; monday += 7) {
      const week = isoWeekOf(daysToDate(monday));
      if ('target' in weekCheckIdx(idx, week, t, inWeekOf(week))) return { week };
    }
    return undefined;
  }
  for (let d = t; d <= lastDay; d++) {
    const date = daysToDate(d);
    if ('target' in checkedTarget(targetAtIdx(idx, date, inWeekOf), date)) return { date };
  }
  return undefined;
}

/** „24.12.2026“ in a message. */
function dayText(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d}.${m}.${y}`;
}

// --- Pausieren and Fortsetzen (W-E8) --------------------------------------------------------------------------------------------

export interface PauseState {
  /** Today lies in a pause (nothing is due). */
  paused: boolean;
  /** The last day of the pause when a follow-up waits („bis <Datum>“); undefined = until „Fortsetzen“. */
  until?: IsoDate;
  /** A section runs today („Pausieren“ is possible). */
  running: boolean;
}

/** Is the series paused today (today in a gap of a pause, W-E8), or running? */
export function pauseStateOf(sections: readonly Recurrence[], today: IsoDate): PauseState {
  if (!isIsoDate(today)) return { paused: false, running: false };
  const idx = indexSeries(sections[0]?.seriesId ?? '', sections, [], []);
  const t = dayOf(today);
  const gap = idx.gaps.find((g) => g.from <= t && g.to >= t);
  if (!gap) return { paused: false, running: !!spanAt(idx.spans, t) };
  return gap.to === Infinity ? { paused: true, running: false } : { paused: true, until: daysToDate(gap.to), running: false };
}

/**
 * „Pausieren“ from today (W-E8, W4 requirement 4), optionally „bis“ a day (the last day of the pause, inclusive; the series goes on
 * the day after, at its next occurrence): the sections to write, or why not.
 */
export function pauseRows(sections: readonly Recurrence[], today: IsoDate, until: IsoDate | undefined, now: Millis): { put: Recurrence[] } | { error: string } {
  if (until !== undefined && (!isIsoDate(until) || until < today)) return { error: '„bis“ muss heute oder später sein.' };
  if (pauseStateOf(sections, today).paused) return { error: 'Die Routine ist schon pausiert.' };
  const rows = splitSeries(sections, today, { now, pause: { resumeOn: until !== undefined ? addDays(until, 1) : undefined } });
  if (rows) return { put: rows };
  const sp = spanAt(spansOf(sections), dayOf(today));
  if (!sp) return { error: 'Heute ist nichts zu pausieren.' };
  if (until === undefined) return { error: 'Die Routine beginnt heute – pausiere sie mit „bis“.' };
  return { error: '„bis“ reicht über eine spätere Änderung der Regel – ein früheres Datum wählen.' };
}

/** „Fortsetzen“ today (W-E8): the sections to write; undefined = not paused today or nothing due any more. */
export function resumeRows(sections: readonly Recurrence[], today: IsoDate, now: Millis): Recurrence[] | undefined {
  return resumeSeries(sections, today, now);
}

// --- Löschen (W-E6, W-E7) ----------------------------------------------------------------------------------------------------

/** The original week of a week item (its identity, W-E10). */
export function itemWeekOf(series: Series, item: Pick<SeriesItem, 'id' | 'week'>): IsoWeek {
  const sorted = sortSections(series.sections);
  const start = series.sections.find((s) => s.id === series.seriesId)?.from ?? sorted[0]?.from;
  return originWeekOf(item, series.seriesId, start);
}

/**
 * „Nur <Tag> · Nur diese Woche“ (W-E6, W-E7; W4 requirement 5): the week as a whole skipped – its open due days, also any a later
 * rule change would name (weekPlan creates nothing for it) – the checks stay. undefined: the week is skipped as a whole already.
 */
export function deleteOnlyEntry(series: Series, item: Pick<SeriesItem, 'id' | 'week'>, now: Millis): DayEdit | undefined {
  return skipEntry(series, itemWeekOf(series, item), true, now);
}

/**
 * „Ab hier beenden“ from `at` (W-E6: the end on the day before, the history stays): the section running the day before ends then
 * (no count, no pause any more), sections from `at` on go. undefined: nothing would change – `at` on or before the start (nothing
 * stays, that is „Ganze Routine“), or the series ends before `at` already.
 */
export function endFromRows(sections: readonly Recurrence[], at: IsoDate, now: Millis): { put: Recurrence[]; remove: Id[] } | undefined {
  if (!isIsoDate(at)) return undefined;
  const spans = spansOf(sections);
  const atDay = dayOf(at);
  if (spans.length === 0 || atDay <= spans[0].start) return undefined;
  const remove = spans.filter((sp) => sp.start >= atDay).map((sp) => sp.section.id);
  // the first span starts before `at`: one at least stays
  const last = spans.filter((sp) => sp.start < atDay).at(-1) as Span;
  const s = last.section;
  const put: Recurrence[] = [];
  if (last.end >= atDay - 1 || (last.after !== 'end' && last.after !== 'next')) {
    // it runs past the day before (or is open, or paused with an end waiting): it ends that day
    const until = last.end < atDay - 1 ? daysToDate(last.end) : daysToDate(atDay - 1);
    const next = clean({ ...s, until, count: undefined, pause: undefined, updatedAt: now });
    if (JSON.stringify(next) !== JSON.stringify({ ...s, updatedAt: now })) put.push(next);
  }
  if (put.length === 0 && remove.length === 0) return undefined;
  return { put, remove };
}

/** May „Ab hier beenden“ be offered from `at` (something would change, something stays)? */
export function canEndFrom(sections: readonly Recurrence[], at: IsoDate): boolean {
  return endFromRows(sections, at, 0) !== undefined;
}

/** What „Ganze Routine“ removes (W-E6: „nennt vorher deren Zahl“): the week items and the checks. */
export function wholeDeleteCounts(series: Series, items: readonly SeriesItem[]): { weeks: number; checks: number } {
  const own = ownItems(series, items);
  const idx = indexOf(series, items);
  let checks = series.days.filter((d) => d.doneAt !== undefined).length;
  for (const it of own) {
    if (it.doneAt === undefined) continue;
    // the mirror of a week with points is no check of its own
    const week = originWeekOf(it, series.seriesId, idx.start);
    const s = weekSpan(idx, week, weekResolved(idx, week))?.section;
    if (!s || !hasPoints(s)) checks++;
  }
  return { weeks: own.length, checks };
}

// --- Ziel erreicht (W-E5, W4 requirement 6) ------------------------------------------------------------------------------------

/** Did the action reach the goal (it was not reached before, it is now)? Only then the toast „Ziel erreicht“ comes – once. */
export function goalReachedBy(before: GoalState | undefined, after: GoalState | undefined): boolean {
  return !!after?.reached && !before?.reached;
}

/** The section running `today` – its goal says what happens once it is reached (`atGoal`). */
export function goalSectionOf(sections: readonly Recurrence[], today: IsoDate): Recurrence | undefined {
  const spans = spansOf(sections);
  return spanAt(spans, dayOf(today))?.section;
}

/** „danach beenden“ (W-E5): the series ends today, in the same action that reached the goal. undefined: it ends by today already. */
export function endAtGoalRows(sections: readonly Recurrence[], today: IsoDate, now: Millis): { put: Recurrence[]; remove: Id[] } | undefined {
  return endFromRows(sections, addDays(today, 1), now);
}

/**
 * Does the item's original week still hold an occurrence that is due or done (its history)? „Ab hier beenden“ keeps the item asked
 * about only then; otherwise it goes with the deletion (W-E9 keeps the other touched ones).
 */
export function weekStillDue(series: Series, items: readonly SeriesItem[], item: Pick<SeriesItem, 'id' | 'week'>): boolean {
  const idx = indexOf(series, items);
  const week = itemWeekOf(series, item);
  return weekResolved(idx, week).some((r) => r.done || !r.skipped);
}
