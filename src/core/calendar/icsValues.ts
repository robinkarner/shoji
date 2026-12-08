// Values of the .ics export (r13-w6): the start and end lines of a place in the calendar and the RRULE of a recurrence section.
// One source for single items (ics.ts) and series (icsSeries.ts). Dates and times stay local without a zone („floating“,
// WDH-27): DATE for a whole day, a local DATE-TIME otherwise; an UNTIL takes the same form as the DTSTART of its event
// (RFC 5545 §3.3.10, WDH-01). Pure TypeScript, deterministic.

import { addDays, civilFromDays, isHHMM, isIsoDate, minutesOf } from '../domain/isoWeek';
import type { HHMM, Id, IsoDate, Recurrence, TimeRange } from '../domain/types';
import type { DayTime } from '../recurrence/calendarDays';
import { dayOf, weekdayOfDay } from '../recurrence/pattern';

/** 2026-10-09 → 20261009 */
export function icsDate(date: IsoDate): string {
  return date.replace(/-/g, '');
}

/** Local time without a zone: 2026-10-09 + 14:30 → 20261009T143000 */
export function icsLocalDateTime(date: IsoDate, hhmm: HHMM): string {
  return `${icsDate(date)}T${hhmm.replace(':', '')}00`;
}

/** Where an event stands, as property lines and the value of its start (for RECURRENCE-ID, EXDATE and UNTIL). */
export interface EventTimes {
  /** DTSTART and DTEND lines. */
  start: string[];
  /** The start's value: DATE (`allDay`) or local DATE-TIME. */
  value: string;
  allDay: boolean;
  sortKey: string;
  rangeLabel?: string;
  /** A day or a time range is a frame, not busy time (a task's; an appointment is always busy, ics.ts). */
  transparent: boolean;
}

/** The lines of a place: a whole day, a time range or a clock time on `date`; 'invalid' when the data cannot say it. */
export function placeTimes(date: IsoDate, time: DayTime, ranges: ReadonlyMap<Id, TimeRange>): EventTimes | 'invalid' {
  if (typeof date !== 'string' || !isIsoDate(date)) return 'invalid';
  if (time.kind === 'time') {
    const { start, end } = time;
    if (!isHHMM(start) || !isHHMM(end) || minutesOf(end) <= minutesOf(start)) return 'invalid';
    const value = icsLocalDateTime(date, start);
    return { start: [`DTSTART:${value}`, `DTEND:${icsLocalDateTime(date, end)}`], value, allDay: false, sortKey: `${date} ${start}`, transparent: false };
  }
  if (time.kind === 'range') {
    const range = ranges.get(time.timeRangeId);
    if (!range || !isHHMM(range.from) || !isHHMM(range.to) || minutesOf(range.to) <= minutesOf(range.from)) return 'invalid';
    const value = icsLocalDateTime(date, range.from);
    return {
      start: [`DTSTART:${value}`, `DTEND:${icsLocalDateTime(date, range.to)}`],
      value,
      allDay: false,
      sortKey: `${date} ${range.from}`,
      rangeLabel: `Zeitbereich: ${range.name} (${range.from}–${range.to})`,
      transparent: true,
    };
  }
  const value = icsDate(date);
  // a whole day sorts before the timed events of that day
  return { start: [`DTSTART;VALUE=DATE:${value}`, `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`], value, allDay: true, sortKey: `${date} `, transparent: true };
}

/** A property with date values in the form of the event's start: `RECURRENCE-ID;VALUE=DATE:20261028`, `EXDATE:20261028T180000,…`. */
export function dateValueLine(name: string, times: Pick<EventTimes, 'allDay'>, values: readonly string[]): string {
  return `${name}${times.allDay ? ';VALUE=DATE' : ''}:${values.join(',')}`;
}

const FREQ: Record<Recurrence['unit'], string> = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' };
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

/** The end of a rule: after n occurrences, or the start value of the last one (same form as DTSTART), or none (open). */
export type RRuleEnd = { count: number } | { until: string } | undefined;

/**
 * The RRULE of a section with dated occurrences (WDH-01, WDH-02; G1 without the whole-week patterns): FREQ, INTERVAL above 1,
 * BYDAY for weekly (WKST=MO with an interval: the app's weeks begin on Monday), BYMONTHDAY or BYDAY with its position (`4WE`,
 * `-1WE`) for monthly – both from the start like the core (pattern.ts) –, nothing more for yearly (day and month come from
 * DTSTART; a day a year lacks is left out as in RFC 5545). The DTSTART must be the section's first occurrence.
 */
export function rruleOf(s: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'monthBy' | 'from'>, end: RRuleEnd): string {
  const every = Math.floor(s.every);
  const parts = [`FREQ=${FREQ[s.unit]}`];
  if (every > 1) parts.push(`INTERVAL=${every}`);
  if (s.unit === 'week') {
    if (every > 1) parts.push('WKST=MO');
    const days = [...new Set(s.weekdays ?? [])].sort((a, b) => a - b);
    parts.push(`BYDAY=${days.map((d) => BYDAY[d - 1]).join(',')}`);
  } else if (s.unit === 'month') {
    const from = dayOf(s.from);
    const day = civilFromDays(from).d;
    const wd = BYDAY[weekdayOfDay(from) - 1];
    if (s.monthBy === 'weekday') parts.push(`BYDAY=${Math.ceil(day / 7)}${wd}`);
    else if (s.monthBy === 'lastWeekday') parts.push(`BYDAY=-1${wd}`);
    else parts.push(`BYMONTHDAY=${day}`);
  }
  if (end && 'count' in end) parts.push(`COUNT=${end.count}`);
  else if (end) parts.push(`UNTIL=${end.until}`);
  return `RRULE:${parts.join(';')}`;
}
