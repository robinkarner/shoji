// Patterns and sections of a recurrence series (W1 G1, W-E1, W-E8; r13-u5w1): which days are due, as day numbers like
// isoWeek.ts (WDH-27: local dates without a zone, no Date). A series is a list of sections; sorted by start, each section
// governs from its start until its own end or the start of the next one („the later start wins“), so sections that a sync left
// overlapping still give one answer on every device. A gap after a section with `pause` is a pause; nothing is due in a gap.
// Pure TypeScript, deterministic.

import { civilFromDays, daysFromCivil, daysToDate, isIsoDate, isoWeekOf } from '../domain/isoWeek';
import type { IsoDate, IsoWeek, Recurrence } from '../domain/types';

/** The fields of a section that say which days are due. */
export type PatternFields = Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek' | 'monthBy' | 'from'>;

/** ISO weekday (1 = Monday) of a day number; 1970-01-01 (day 0) was a Thursday. */
export function weekdayOfDay(day: number): number {
  return ((((day + 3) % 7) + 7) % 7) + 1;
}

/** Monday of the ISO week of a day number. */
export function mondayOfDay(day: number): number {
  return day - (weekdayOfDay(day) - 1);
}

/** Day number of an ISO date (callers check the form first). */
export function dayOf(date: IsoDate): number {
  const { y, m, d } = { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) };
  return daysFromCivil(y, m, d);
}

/** ISO week of a day number. */
export function weekOfDay(day: number): IsoWeek {
  return isoWeekOf(daysToDate(day));
}

/** Monday of an ISO week as a day number. */
export function mondayOfWeek(week: IsoWeek): number {
  const year = Number(week.slice(0, 4));
  const w = Number(week.slice(6, 8));
  const jan4 = daysFromCivil(year, 1, 4);
  return mondayOfDay(jan4) + (w - 1) * 7;
}

function daysInMonth(y: number, m: number): number {
  const next = m === 12 ? daysFromCivil(y + 1, 1, 1) : daysFromCivil(y, m + 1, 1);
  return next - daysFromCivil(y, m, 1);
}

/** Month `k` months after (y, m). */
function monthAfter(y: number, m: number, k: number): { y: number; m: number } {
  const t = m - 1 + k;
  return { y: y + Math.floor(t / 12), m: (((t % 12) + 12) % 12) + 1 };
}

/** Day number of the n-th weekday `wd` of a month, or undefined when the month has no n-th. */
function nthWeekdayOfMonth(y: number, m: number, wd: number, n: number): number | undefined {
  const first = daysFromCivil(y, m, 1);
  const day = first + ((wd - weekdayOfDay(first) + 7) % 7) + 7 * (n - 1);
  return day < first + daysInMonth(y, m) ? day : undefined;
}

/** Day number of the last weekday `wd` of a month. */
function lastWeekdayOfMonth(y: number, m: number, wd: number): number {
  const last = daysFromCivil(y, m, 1) + daysInMonth(y, m) - 1;
  return last - ((weekdayOfDay(last) - wd + 7) % 7);
}

/** Is `date` the last weekday of its kind in its month („am letzten Mittwoch“ possible)? */
export function isLastWeekdayOfMonth(date: IsoDate): boolean {
  const day = dayOf(date);
  const { y, m } = civilFromDays(day);
  return lastWeekdayOfMonth(y, m, weekdayOfDay(day)) === day;
}

/** Occurrences are whole weeks: „jede Woche“ without a fixed day (N027) and x times a week (N071). */
export function isWeekPattern(p: Pick<Recurrence, 'unit' | 'weekdays' | 'timesPerWeek'>): boolean {
  return p.unit === 'week' && (p.timesPerWeek !== undefined || !p.weekdays || p.weekdays.length === 0);
}

/**
 * Points (W-E2): several possible days a week – daily and every 2 to 6 days, several weekdays, x times a week. Every other
 * pattern has at most one due day a week (or none) and is an ordinary item with the usual check.
 */
export function hasPoints(p: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek'>): boolean {
  if (p.unit === 'day') return p.every <= 6;
  if (p.unit === 'week') return p.timesPerWeek !== undefined || (p.weekdays?.length ?? 0) >= 2;
  return false;
}

/** Unit of the streak (W-E4): due days in a row, weeks in a row, or occurrences in a row (monthly, yearly). */
export type StreakUnit = 'day' | 'week' | 'occurrence';

export function streakUnitOf(p: Pick<Recurrence, 'unit'>): StreakUnit {
  return p.unit === 'day' ? 'day' : p.unit === 'week' ? 'week' : 'occurrence';
}

/**
 * The pattern's occurrences from `from` on, ascending, while they are ≤ `toDay`, without end, count or other sections: day numbers
 * for date patterns, the Monday of each due week for week patterns. Days a month or year does not have are left out (RFC 5545:
 * the 31st in April, 29 February).
 */
export function* rawOccurrences(p: PatternFields, toDay: number): Generator<number> {
  const fromDay = dayOf(p.from);
  // broken data (an import, a sync) yields nothing instead of looping
  if (!Number.isFinite(fromDay) || typeof p.every !== 'number' || !Number.isFinite(p.every) || p.every < 1) return;
  const every = Math.floor(p.every);
  if (p.unit === 'day') {
    for (let d = fromDay; d <= toDay; d += every) yield d;
    return;
  }
  if (p.unit === 'week') {
    const step = 7 * (p.timesPerWeek !== undefined ? 1 : every);
    const days = isWeekPattern(p) ? undefined : [...new Set(p.weekdays)].sort((a, b) => a - b);
    for (let monday = mondayOfDay(fromDay); monday <= toDay; monday += step) {
      if (!days) {
        yield monday;
        continue;
      }
      for (const wd of days) {
        const d = monday + wd - 1;
        if (d < fromDay) continue;
        if (d > toDay) return;
        yield d;
      }
    }
    return;
  }
  if (p.unit !== 'month' && p.unit !== 'year') return;
  const start = civilFromDays(fromDay);
  const wd = weekdayOfDay(fromDay);
  const nth = Math.ceil(start.d / 7);
  const months = p.unit === 'month' ? every : 12 * every;
  for (let k = 0; ; k++) {
    const { y, m } = monthAfter(start.y, start.m, k * months);
    if (daysFromCivil(y, m, 1) > toDay) return;
    let day: number | undefined;
    if (p.unit === 'year' || p.monthBy === 'day' || p.monthBy === undefined) day = start.d <= daysInMonth(y, m) ? daysFromCivil(y, m, start.d) : undefined;
    else if (p.monthBy === 'weekday') day = nthWeekdayOfMonth(y, m, wd, nth);
    else day = lastWeekdayOfMonth(y, m, wd);
    if (day === undefined || day < fromDay) continue;
    if (day > toDay) return;
    yield day;
  }
}

/** Last day an ISO date can name (9999-12-31): the bound of a search without an end. */
export const MAX_DAY = daysFromCivil(9999, 12, 31);

/** A section's own last day by its `until` or `count`, without the other sections (Infinity = open). */
export function ownEndDay(s: Recurrence): number {
  const untilDay = s.until !== undefined && isIsoDate(s.until) ? dayOf(s.until) : Infinity;
  return Math.min(untilDay, countEndOf(s, Math.min(untilDay, MAX_DAY)));
}

/** Last day (inclusive) of the `count`-th raw occurrence when it ends ≤ `bound`, else Infinity. */
function countEndOf(s: Recurrence, bound: number): number {
  if (s.count === undefined) return Infinity;
  const week = isWeekPattern(s);
  let i = 0;
  for (const d of rawOccurrences(s, bound)) {
    i++;
    if (i >= s.count) {
      const end = week ? d + 6 : d;
      return end <= bound ? end : Infinity;
    }
  }
  return Infinity;
}

/** What follows a section's span: the next section right away, a pause, the end of the series, nothing (open). */
export type SpanAfter = 'next' | 'pause' | 'end' | 'open';

/** The days a section governs: [start, end] (end Infinity = open; end < start = empty). */
export interface Span {
  section: Recurrence;
  start: number;
  end: number;
  after: SpanAfter;
}

/** Sections in governing order: by start, then id (equal starts: the larger id governs). */
export function sortSections<T extends Pick<Recurrence, 'from' | 'id'>>(sections: readonly T[]): T[] {
  return [...sections].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The spans of a series' sections (sections with an invalid start take no part). */
export function spansOf(sections: readonly Recurrence[]): Span[] {
  const sorted = sortSections(sections.filter((s) => typeof s.from === 'string' && isIsoDate(s.from)));
  const spans: Span[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const s = sorted[k];
    const start = dayOf(s.from);
    const nextStart = k + 1 < sorted.length ? dayOf(sorted[k + 1].from) : Infinity;
    const untilDay = s.until !== undefined && isIsoDate(s.until) ? dayOf(s.until) : Infinity;
    const bound = Math.min(nextStart - 1, untilDay);
    const end = Math.min(bound, countEndOf(s, bound));
    let after: SpanAfter;
    if (end === Infinity) after = 'open';
    else if (end === nextStart - 1) after = 'next';
    else if (end === untilDay && s.pause !== undefined) after = 'pause';
    else after = 'end';
    spans.push({ section: s, start, end, after });
  }
  return spans;
}

/** A gap of a pause: [from, to] (to Infinity = until „Fortsetzen“). */
export interface Gap {
  from: number;
  to: number;
}

/** Last day of a pause without a follow-up: the end the series had before it (restUntil), else open. */
function pauseRestEnd(s: Recurrence): number {
  const rest = s.pause?.restUntil;
  return rest !== undefined && isIsoDate(rest) ? dayOf(rest) : Infinity;
}

/** The pause gaps of a series (W-E8). */
export function pauseGaps(spans: readonly Span[]): Gap[] {
  const gaps: Gap[] = [];
  spans.forEach((sp, k) => {
    if (sp.after !== 'pause') return;
    let to = pauseRestEnd(sp.section);
    for (let j = k + 1; j < spans.length; j++) {
      if (spans[j].start > sp.end) {
        to = spans[j].start - 1;
        break;
      }
    }
    if (to >= sp.end + 1) gaps.push({ from: sp.end + 1, to });
  });
  return gaps;
}

export function inGaps(gaps: readonly Gap[], day: number): boolean {
  return gaps.some((g) => day >= g.from && day <= g.to);
}

/** The span that governs `day` (a gap or before the start: undefined). */
export function spanAt(spans: readonly Span[], day: number): Span | undefined {
  for (let k = spans.length - 1; k >= 0; k--) {
    const sp = spans[k];
    if (sp.start <= day) return day <= sp.end ? sp : undefined;
  }
  return undefined;
}

/** The section whose template a week takes when nothing in it says otherwise: the last one started by its Sunday, else the first. */
export function governingSpan(spans: readonly Span[], lastDay: number): Span | undefined {
  for (let k = spans.length - 1; k >= 0; k--) if (spans[k].start <= lastDay) return spans[k];
  return spans[0];
}

/**
 * One due occurrence of a series. `key` is its identity: the original date, or for week patterns the week (RECURRENCE-ID,
 * WDH-04). `first`/`last`: day numbers – a date's day, or the days of the week inside the governing span.
 */
export interface Occurrence {
  key: IsoDate | IsoWeek;
  week: IsoWeek;
  date?: IsoDate;
  section: Recurrence;
  first: number;
  last: number;
}

/** Occurrences of the spans whose days touch [fromDay, toDay], ascending (a week sorts by its last day, after the dates of that day). */
export function occurrencesOfSpans(spans: readonly Span[], fromDay: number, toDay: number): Occurrence[] {
  const dates: Occurrence[] = [];
  const weeks = new Map<IsoWeek, Occurrence>();
  for (const sp of spans) {
    if (sp.end < sp.start || sp.start > toDay || sp.end < fromDay) continue;
    const s = sp.section;
    const week = isWeekPattern(s);
    const limit = Math.min(sp.end, toDay);
    let i = 0;
    for (const d of rawOccurrences(s, limit)) {
      if (s.count !== undefined && i >= s.count) break;
      i++;
      if (!week) {
        if (d < fromDay) continue;
        const date = daysToDate(d);
        dates.push({ key: date, week: weekOfDay(d), date, section: s, first: d, last: d });
        continue;
      }
      const first = Math.max(d, sp.start);
      const last = Math.min(d + 6, sp.end);
      if (last < fromDay) continue;
      const key = weekOfDay(d);
      const prior = weeks.get(key);
      // a week two week-pattern sections share is one occurrence: the later section's, over the days of both
      weeks.set(key, { key, week: key, section: s, first: prior ? Math.min(prior.first, first) : first, last: prior ? Math.max(prior.last, last) : last });
    }
  }
  const all = [...dates, ...weeks.values()];
  const pos = (o: Occurrence) => (o.date !== undefined ? o.first : o.last + 0.5);
  return all.sort((a, b) => pos(a) - pos(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * Due occurrences of a series (its sections) whose days touch [from, to] (W1 requirement 3 a): dates, and weeks for patterns
 * without a day and x times a week; ends by `until` and `count`; nothing in a gap.
 */
export function occurrences(sections: readonly Recurrence[], from: IsoDate, to: IsoDate): Occurrence[] {
  return occurrencesOfSpans(spansOf(sections), dayOf(from), dayOf(to));
}

/**
 * Last day of the series (its last span ends without a follow-up; a pause whose end before it has passed, restUntil), or
 * undefined while it is open or paused.
 */
export function seriesEndDay(spans: readonly Span[]): number | undefined {
  const last = spans[spans.length - 1];
  if (!last) return undefined;
  if (last.after === 'end') return last.end;
  if (last.after === 'pause') {
    const rest = pauseRestEnd(last.section);
    return rest === Infinity ? undefined : Math.max(last.end, rest);
  }
  return undefined;
}
