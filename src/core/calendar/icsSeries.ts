// Recurrence series in the .ics export (r13-w6, W6 requirements 1 and 2; WDH-01 to WDH-05, WDH-08, WDH-27): every section of a
// series with dated occurrences (daily, every n days, weekdays, monthly, yearly – with points or one day a week) becomes ONE
// VEVENT with an RRULE: DTSTART = its first occurrence at the rule's time, the end by COUNT (the section's own count ends it) or
// UNTIL = the start of its last occurrence (an end date, „Ab hier“, a pause or a later section that a sync left overlapping cut
// it); skipped days and weeks are EXDATE; a day moved within its week (day entry) and a one-day week item that lies elsewhere
// now (W-E10) are a VEVENT of their own with the same UID and RECURRENCE-ID = the original start (WDH-04). UID = the section's id,
// so a section after „Ab hier“ is a series of its own (WDH-08), a pause the gap between two. The week items of these weeks are
// not written one by one. Whole-week patterns (x times a week, every week without a day) stay with their week items like any
// item without a date (W6 requirement 1). Fallback (`movedAs: 'exdate'`): a moved occurrence as EXDATE plus a single VEVENT of
// its own, for a calendar that does not take RECURRENCE-ID. R13-W6-B1: an occurrence whose week item stands in another column
// (like the app's calendar, calendarDays.ts) is written like a moved one with its own CATEGORIES; with a column filter it goes
// with its own column – an EXDATE in the master when only the series' column is exported, a single VEVENT when only its own one
// is. The title is the series' everywhere (W3 requirement 5; weekPlan gives every week item the series' title). r13-g17 (G17-E3):
// the series' note (seriesNoteOf, its first section) is the DESCRIPTION of every VEVENT of the series – the master of each
// section and every moved occurrence without a note of its own (shownNote: a week item's own note wins). Pure TypeScript,
// deterministic.

import { daysToDate, isIsoDate, isIsoWeek } from '../domain/isoWeek';
import { seriesNoteOf, shownNote } from '../domain/shortNote';
import type { Id, IsoWeek, Item, Millis, Recurrence, RecurrenceDay, TimeRange } from '../domain/types';
import { type DayTime, movedTimeOf, ruleTimeOf, sameDayTime } from '../recurrence/calendarDays';
import { indexSeries, type Resolved, resolvedIn, type SeriesIndex, weekItemOf, weekSpan } from '../recurrence/days';
import { dayOf, isWeekPattern, MAX_DAY, mondayOfDay, mondayOfWeek, ownEndDay, rawOccurrences, type Span } from '../recurrence/pattern';
import { dateValueLine, type EventTimes, placeTimes, type RRuleEnd, rruleOf } from './icsValues';

/** How a moved occurrence is written: RECURRENCE-ID (default) or the fallback EXDATE plus a single VEVENT. */
export type IcsMovedAs = 'override' | 'exdate';

/** One VEVENT of a series, without the lines every event has (ics.ts adds UID, DTSTAMP, SUMMARY …). */
export interface SeriesEvent {
  uid: Id;
  /** DTSTART and DTEND; for the master also RRULE and EXDATE, for a moved occurrence RECURRENCE-ID. */
  timeLines: string[];
  times: EventTimes;
  title: string;
  note?: string;
  columnId: Id;
  event: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

/** A section as written: its master first, then its moved occurrences in the order of their original start. */
export interface SeriesGroup {
  sortKey: string;
  /** The section's column (the column filter and CATEGORIES of the master). */
  columnId: Id;
  events: SeriesEvent[];
  moved: number;
  /** Occurrences left out by EXDATE: done ones (`includeDone: false`), one whose week item has no date, one that cannot be placed. */
  skippedDone: number;
  skippedWeekOnly: number;
  skippedInvalid: number;
}

export interface IcsSeriesResult {
  groups: SeriesGroup[];
  /** Occurrences in an exported column whose series' column is not exported (R13-W6-B1): single VEVENTs. */
  singles: (SeriesEvent & { sortKey: string })[];
  /** Week items the series stand for: not written one by one. */
  covered: Set<Id>;
  /** Sections whose time cannot be placed (a time range that is gone). */
  skippedInvalid: number;
}

export interface IcsSeriesInput {
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
  items: readonly Item[];
  ranges: ReadonlyMap<Id, TimeRange>;
}

export interface IcsSeriesOptions {
  includeDone: boolean;
  movedAs: IcsMovedAs;
  /** Only these columns (ics.ts `columnIds`); undefined = all. */
  columnIds?: ReadonlySet<Id>;
}

/** The time an item stands at (like precisionOf: a clock time before a time range). */
function itemTimeOf(item: Pick<Item, 'timeRangeId' | 'start' | 'end'>): DayTime {
  if (item.start !== undefined && item.end !== undefined) return { kind: 'time', start: item.start, end: item.end };
  if (item.timeRangeId !== undefined) return { kind: 'range', timeRangeId: item.timeRangeId };
  return { kind: 'allDay' };
}

/**
 * Day numbers [from, to] whose occurrences something stored can change: the weeks of day entries (a day moves only within its
 * week) and of week items, joined where they follow each other – one pass over the history instead of one per entry.
 */
function touchedRanges(idx: SeriesIndex): [number, number][] {
  const mondays = new Set<number>();
  for (const key of idx.entries.keys()) {
    if (isIsoDate(key)) mondays.add(mondayOfDay(dayOf(key)));
    else if (isIsoWeek(key)) mondays.add(mondayOfWeek(key));
  }
  for (const w of idx.claimants.keys()) if (isIsoWeek(w)) mondays.add(mondayOfWeek(w));
  const out: [number, number][] = [];
  for (const monday of [...mondays].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[1] + 1 === monday) last[1] = monday + 6;
    else out.push([monday, monday + 6]);
  }
  return out;
}

function groupBy<T>(list: readonly T[], keyOf: (x: T) => Id | undefined): Map<Id, T[]> {
  const out = new Map<Id, T[]>();
  for (const x of list) {
    const key = keyOf(x);
    if (key === undefined) continue;
    const bucket = out.get(key);
    if (bucket) bucket.push(x);
    else out.set(key, [x]);
  }
  return out;
}

/** What a stored change does to one occurrence of a dated section. */
type Change = { kind: 'skip' } | { kind: 'done' } | { kind: 'weekOnly' } | { kind: 'invalid' } | { kind: 'moved'; times: EventTimes; item?: Item; at: Millis; columnId: Id };

/** The week's resolved occurrences, cached per week. */
function weekResolver(idx: SeriesIndex): (week: IsoWeek) => Resolved[] {
  const cache = new Map<IsoWeek, Resolved[]>();
  return (week) => {
    let r = cache.get(week);
    if (!r) {
      const monday = mondayOfWeek(week);
      r = resolvedIn(idx, monday, monday + 6);
      cache.set(week, r);
    }
    return r;
  };
}

/** The change of a resolved occurrence of a dated section, or undefined when it stands where its rule puts it. */
function changeOf(idx: SeriesIndex, r: Resolved, inWeek: (w: IsoWeek) => Resolved[], ranges: ReadonlyMap<Id, TimeRange>, opts: IcsSeriesOptions): Change | undefined {
  if (r.skipped) return { kind: 'skip' };
  if (!opts.includeDone && r.done) return { kind: 'done' };
  const s = r.occ.section;
  const key = r.occ.date as string;
  const ruleTime = ruleTimeOf(s);
  let date = key;
  let time = ruleTime;
  let item: Item | undefined;
  let at = s.updatedAt;
  // the column as the app's calendar shows it: the week item's (calendarDays.ts), else the section's
  let look: Pick<Item, 'columnId' | 'updatedAt'> | undefined;
  if (r.points) {
    const e = idx.entries.get(key);
    if (r.day !== undefined) date = daysToDate(r.day);
    time = movedTimeOf(e) ?? ruleTime;
    if (e) at = Math.max(at, e.updatedAt);
    look = weekItemOf(idx, r.occ.week);
  } else {
    // one due day a week: the week item is the occurrence (W-E2) – of the section that leads its week (an „Ab hier“ in the middle
    // of a week leaves the other section's day where its rule puts it)
    const found = weekItemOf(idx, r.occ.week);
    if (!found || weekSpan(idx, r.occ.week, inWeek(r.occ.week))?.section !== s) return undefined;
    item = found;
    look = found;
    if (item.date === undefined) return { kind: 'weekOnly' };
    date = item.date;
    time = itemTimeOf(item);
    at = Math.max(at, item.updatedAt);
  }
  const columnId = look?.columnId ?? s.columnId;
  if (date === key && sameDayTime(time, ruleTime) && columnId === s.columnId) return undefined;
  if (look && columnId !== s.columnId) at = Math.max(at, look.updatedAt);
  const times = placeTimes(date, time, ranges);
  if (times === 'invalid') return { kind: 'invalid' };
  return { kind: 'moved', times, item, at, columnId };
}

/** First occurrence day of a span (its start is the section's start; a count of 0 is broken data). */
function firstOccurrence(span: Span): number | undefined {
  if (span.section.count !== undefined && span.section.count < 1) return undefined;
  for (const d of rawOccurrences(span.section, Math.min(span.end, MAX_DAY))) return d;
  return undefined;
}

/** Last occurrence day of a span that ends (the section's count included, like occurrencesOfSpans). */
function lastOccurrence(span: Span): number | undefined {
  const { count } = span.section;
  let last: number | undefined;
  let i = 0;
  for (const d of rawOccurrences(span.section, span.end)) {
    if (count !== undefined && i >= count) break;
    i++;
    last = d;
  }
  return last;
}

/**
 * The end of a section's rule: COUNT where its own count ends it, UNTIL = the start of the last occurrence where something else
 * does (its end date, the next section, a pause), none while it is open.
 */
function endOf(span: Span, ruleTime: DayTime, ranges: ReadonlyMap<Id, TimeRange>): RRuleEnd {
  if (span.end === Infinity) return undefined;
  const s = span.section;
  if (s.count !== undefined && s.until === undefined && span.end === ownEndDay(s)) return { count: s.count };
  const last = lastOccurrence(span);
  const times = last === undefined ? 'invalid' : placeTimes(daysToDate(last), ruleTime, ranges);
  return times === 'invalid' ? undefined : { until: times.value };
}

/** The .ics part of the recurrence series (see the head of this file). */
export function icsSeries(input: IcsSeriesInput, opts: IcsSeriesOptions): IcsSeriesResult {
  const { ranges } = input;
  const result: IcsSeriesResult = { groups: [], singles: [], covered: new Set(), skippedInvalid: 0 };
  const allowed = opts.columnIds;
  const sectionsOf = groupBy(input.sections, (s) => (typeof s.seriesId === 'string' ? s.seriesId : undefined));
  const daysOf = groupBy(input.days, (d) => (sectionsOf.has(d.seriesId) ? d.seriesId : undefined));
  const itemsOf = groupBy(input.items, (it) => (it.recurrenceId !== undefined && sectionsOf.has(it.recurrenceId) ? it.recurrenceId : undefined));

  for (const seriesId of [...sectionsOf.keys()].sort()) {
    const idx = indexSeries(seriesId, sectionsOf.get(seriesId) ?? [], daysOf.get(seriesId) ?? [], itemsOf.get(seriesId) ?? []);
    if (idx.spans.length === 0) continue; // no valid section: its items stay ordinary items
    const inWeek = weekResolver(idx);
    const seriesNote = seriesNoteOf(sectionsOf.get(seriesId) ?? [], seriesId);

    // the week items the series stands for: every one of a week led by a dated section, and every second claimant of a week
    for (const [week, list] of idx.claimants) {
      const span = isIsoWeek(week) ? weekSpan(idx, week, inWeek(week)) : undefined;
      const dated = span !== undefined && !isWeekPattern(span.section);
      list.forEach((it, k) => {
        if (k > 0 || dated) result.covered.add(it.id);
      });
    }

    // what stored changes do to the occurrences of dated sections, by section id and original start
    const changes = new Map<Id, Map<string, { r: Resolved; change: Change }>>();
    for (const [from, to] of touchedRanges(idx)) {
      for (const r of resolvedIn(idx, from, to)) {
        const s = r.occ.section;
        if (r.occ.date === undefined || isWeekPattern(s)) continue;
        const bucket = changes.get(s.id) ?? new Map<string, { r: Resolved; change: Change }>();
        changes.set(s.id, bucket);
        if (bucket.has(r.occ.key)) continue;
        const change = changeOf(idx, r, inWeek, ranges, opts);
        if (change) bucket.set(r.occ.key, { r, change });
      }
    }

    for (const span of idx.spans) {
      const s = span.section;
      if (span.end < span.start || isWeekPattern(s)) continue;
      const first = firstOccurrence(span);
      if (first === undefined) continue;
      const ruleTime = ruleTimeOf(s);
      const times = placeTimes(daysToDate(first), ruleTime, ranges);
      if (times === 'invalid') {
        result.skippedInvalid++;
        continue;
      }
      const event = s.kind === 'event';
      const masterIn = !allowed || allowed.has(s.columnId);
      const group: SeriesGroup = { sortKey: times.sortKey, columnId: s.columnId, events: [], moved: 0, skippedDone: 0, skippedWeekOnly: 0, skippedInvalid: 0 };
      const exdates = new Set<string>();
      const moved: SeriesEvent[] = [];
      const bucket = [...(changes.get(s.id)?.values() ?? [])].sort((a, b) => a.r.occ.first - b.r.occ.first);
      for (const { r, change } of bucket) {
        const orig = placeTimes(r.occ.date as string, ruleTime, ranges);
        if (orig === 'invalid') continue;
        if (change.kind !== 'moved') {
          exdates.add(orig.value);
          if (change.kind === 'done') group.skippedDone++;
          else if (change.kind === 'weekOnly') group.skippedWeekOnly++;
          else if (change.kind === 'invalid') group.skippedInvalid++;
          continue;
        }
        const ownIn = !allowed || allowed.has(change.columnId);
        // another column than the series' and only one of them exported (R13-W6-B1): the occurrence goes with its own column
        if (!ownIn) {
          exdates.add(orig.value);
          continue;
        }
        const override = masterIn && opts.movedAs === 'override';
        if (!override) exdates.add(orig.value);
        const own: SeriesEvent = {
          uid: override ? s.id : `${s.id}~${r.occ.key}`,
          timeLines: [...(override ? [dateValueLine('RECURRENCE-ID', orig, [orig.value])] : []), ...change.times.start],
          times: change.times,
          title: s.title,
          note: shownNote(change.item ?? {}, seriesNote) || undefined,
          columnId: change.columnId,
          event: change.item ? change.item.kind === 'event' : event,
          createdAt: s.createdAt,
          updatedAt: change.at,
        };
        if (!masterIn) {
          result.singles.push({ ...own, sortKey: change.times.sortKey });
          continue;
        }
        group.moved++;
        moved.push(own);
      }
      if (!masterIn) continue;
      const ex = [...exdates].sort();
      group.events.push({
        uid: s.id,
        timeLines: [...times.start, rruleOf(s, endOf(span, ruleTime, ranges)), ...(ex.length > 0 ? [dateValueLine('EXDATE', times, ex)] : [])],
        times,
        title: s.title,
        note: seriesNote,
        columnId: s.columnId,
        event,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      });
      group.events.push(...moved);
      result.groups.push(group);
    }
  }
  return result;
}
