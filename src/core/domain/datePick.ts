// The date picker's core (r13-g25, G25-E1): months, the month grid, the state of a cell, keyboard movement, quick choices and
// all labels. Pure calendar arithmetic on day numbers from isoWeek.ts – never `Date` (Plan §5.3); `today` comes from the caller.

import { shownDone } from './doneFilter';
import {
  civilFromDays,
  dateRangeLabel,
  dateToDays,
  daysFromCivil,
  daysToDate,
  isoWeekOf,
  isoWeekday,
  MONTHS_LONG,
  NBSP,
  weekParts,
  weekRange,
  WEEKDAYS_LONG,
  WEEKDAYS_SHORT,
} from './isoWeek';
import type { Id, IsoDate, IsoWeek, Item } from './types';

/** A calendar month as a string: „2026-10“ (Regel 5: times are strings). */
export type IsoMonth = string;

/** What a picker hands back: a day, a week (week mode) or explicitly no date (where the caller allows it). */
export type PickValue = { date: IsoDate } | { week: IsoWeek } | { none: true };

/**
 * Day mode picks a date, week mode an ISO week (Paket G28); r13-g30 (G30-E1) „week or day“ either – the week cell its week, a day
 * its date (the details' week).
 */
export type PickMode = 'day' | 'week' | 'weekOrDay';

const MONTH_RE = /^(\d{4})-(\d{2})$/;

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

function monthParts(month: IsoMonth): { y: number; m: number } {
  const hit = MONTH_RE.exec(month);
  if (!hit) throw new Error(`Ungültiger Monat: ${month}`);
  return { y: Number(hit[1]), m: Number(hit[2]) };
}

function monthId(y: number, m: number): IsoMonth {
  return `${String(y).padStart(4, '0')}-${pad2(m)}`;
}

/** Monday of the ISO week a day number lies in. */
function mondayOfDays(days: number): number {
  return days - (isoWeekday(daysToDate(days)) - 1);
}

function weekMondayDays(week: IsoWeek): number {
  return dateToDays(weekRange(week).monday);
}

// --- months ---------------------------------------------------------------------------------------------------------------

/** The month a day lies in: „2026-10-28“ → „2026-10“. */
export function monthOf(date: IsoDate): IsoMonth {
  const { y, m } = civilFromDays(dateToDays(date));
  return monthId(y, m);
}

/** `n` months on (negative: back): „2026-12“ + 1 → „2027-01“. */
export function addMonths(month: IsoMonth, n: number): IsoMonth {
  const { y, m } = monthParts(month);
  const index = y * 12 + (m - 1) + n;
  return monthId(Math.floor(index / 12), (((index % 12) + 12) % 12) + 1);
}

/** Days of a month, 28 to 31. */
export function daysInMonth(month: IsoMonth): number {
  const { y, m } = monthParts(month);
  const next = monthParts(addMonths(month, 1));
  return daysFromCivil(next.y, next.m, 1) - daysFromCivil(y, m, 1);
}

/** The same day of the month `n` months on, cut at the month's end: 31.1. + 1 → 28.2. (29.2. in a leap year). */
export function addMonthsToDate(date: IsoDate, n: number): IsoDate {
  const { y, m, d } = civilFromDays(dateToDays(date));
  const target = addMonths(monthId(y, m), n);
  const { y: ty, m: tm } = monthParts(target);
  return daysToDate(daysFromCivil(ty, tm, Math.min(d, daysInMonth(target))));
}

/** First and last day of a month. */
export function monthRange(month: IsoMonth): { first: IsoDate; last: IsoDate } {
  const { y, m } = monthParts(month);
  const first = daysFromCivil(y, m, 1);
  return { first: daysToDate(first), last: daysToDate(first + daysInMonth(month) - 1) };
}

// --- the month grid (G25-E2) ----------------------------------------------------------------------------------------------

/** One row of the month grid: the ISO week and its seven days, Monday to Sunday. */
export interface MonthGridRow {
  week: IsoWeek;
  days: IsoDate[];
}

/** Rows of every month grid: always six, so the grid keeps its height while paging (G25-E2). */
export const MONTH_GRID_ROWS = 6;

/**
 * The month as six ISO weeks: the first row starts on the Monday of the week the 1st lies in, days of the neighbouring months
 * belong to it (`dayState(…).inMonth` tells them apart).
 */
export function monthGrid(month: IsoMonth): MonthGridRow[] {
  const { y, m } = monthParts(month);
  const start = mondayOfDays(daysFromCivil(y, m, 1));
  const rows: MonthGridRow[] = [];
  for (let r = 0; r < MONTH_GRID_ROWS; r++) {
    const days: IsoDate[] = [];
    for (let i = 0; i < 7; i++) days.push(daysToDate(start + r * 7 + i));
    rows.push({ week: isoWeekOf(days[0]), days });
  }
  return rows;
}

// --- labels (G25-E7) ------------------------------------------------------------------------------------------------------

/** The trigger: „Mi, 28.10.2026“ – always with the year, series reach far. */
export function dateButtonLabel(date: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return `${WEEKDAYS_SHORT[isoWeekday(date) - 1]}, ${d}.${m}.${y}`;
}

/** The picker's text field (r13-g27, G27-E2): „9.10.2026“ – the trigger's day without the weekday, so both read alike. */
export function dateFieldText(date: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return `${d}.${m}.${y}`;
}

/** The spoken name of a cell or trigger: „Mittwoch, 28. Oktober 2026, KW 44“. */
export function dateA11yLabel(date: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return `${WEEKDAYS_LONG[isoWeekday(date) - 1]}, ${d}. ${MONTHS_LONG[m - 1]} ${y}, KW ${weekParts(isoWeekOf(date)).week}`;
}

/** The month head: „Oktober 2026“. */
export function monthTitle(month: IsoMonth): string {
  const { y, m } = monthParts(month);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** The preview of a day: „Mittwoch, 28. Oktober 2026 · KW 44“. */
export function datePreview(date: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return `${WEEKDAYS_LONG[isoWeekday(date) - 1]}, ${d}. ${MONTHS_LONG[m - 1]} ${y} · KW ${weekParts(isoWeekOf(date)).week}`;
}

/**
 * The preview of a week: „KW 46 · 9.–15. Nov 2026“, across the new year „KW 53 · 28. Dez 2026 – 3. Jän 2027“ – the first stage of
 * the range (weekRangeForms, r14-gf15: NBSP inside each date, so a wrapping line never parts „15.“ from „Nov“ or „Nov“ from its
 * year), with the year added where the week stays inside one.
 */
export function weekPreview(week: IsoWeek): string {
  const { monday, sunday } = weekRange(week);
  const range = dateRangeLabel(week);
  const sameYear = monday.slice(0, 4) === sunday.slice(0, 4);
  return `KW ${weekParts(week).week} · ${sameYear ? `${range}${NBSP}${Number(sunday.slice(0, 4))}` : range}`;
}

/** „Frühestens Mo, 2.11.2026.“ – in week mode „Frühestens KW 45 · 2.–8. Nov 2026.“ (G25-E5). */
export function earliestText(min: IsoDate, mode: PickMode = 'day'): string {
  return `Frühestens ${mode === 'week' ? weekPreview(isoWeekOf(min)) : dateButtonLabel(min)}.`;
}

/** „Spätestens Do, 31.12.2026.“ – in week mode with the week of `max`. */
export function latestText(max: IsoDate, mode: PickMode = 'day'): string {
  return `Spätestens ${mode === 'week' ? weekPreview(isoWeekOf(max)) : dateButtonLabel(max)}.`;
}

// --- the state of a cell --------------------------------------------------------------------------------------------------

export interface DayStateContext {
  today: IsoDate;
  /** The month the grid shows. */
  month: IsoMonth;
  value?: IsoDate;
  min?: IsoDate;
  max?: IsoDate;
  /** Start of a span (the end field marks Beginn … Ende). */
  rangeFrom?: IsoDate;
  /** The caller's own reason a day cannot be picked (e.g. „Schon ausgelassen.“), undefined = pickable. */
  disabled?: (date: IsoDate) => string | undefined;
}

export interface DayState {
  /** The day belongs to the shown month (else a neighbour's day in the first or last row). */
  inMonth: boolean;
  today: boolean;
  past: boolean;
  selected: boolean;
  /** Inside `rangeFrom` … `value`, both ends included. */
  inRange: boolean;
  /** Set when the day cannot be picked: outside `min`/`max` or the caller's reason. */
  disabledReason?: string;
}

/** Why a day cannot be picked: outside `min`/`max` (that text first) or the caller's reason; undefined = pickable. */
export function dayDisabledReason(date: IsoDate, ctx: Pick<DayStateContext, 'min' | 'max' | 'disabled'>): string | undefined {
  if (ctx.min !== undefined && date < ctx.min) return earliestText(ctx.min);
  if (ctx.max !== undefined && date > ctx.max) return latestText(ctx.max);
  return ctx.disabled?.(date);
}

// --- the week mode (r13-g28, G28-E1) --------------------------------------------------------------------------------------

/** The month a week belongs to: its Thursday's (ISO 8601 counts a week to the year of its Thursday, the picker to its month). */
export function weekMonth(week: IsoWeek): IsoMonth {
  return monthOf(daysToDate(weekMondayDays(week) + 3));
}

/** The week mode's text field: „KW 46 2026“ – typed back (parseDateQuery) it names the same week. */
export function weekFieldText(week: IsoWeek): string {
  const { year, week: n } = weekParts(week);
  return `KW ${n} ${year}`;
}

export interface WeekStateContext {
  today: IsoDate;
  /** The picked week. */
  value?: IsoWeek;
  /** A week counts as inside `min`/`max` when one of its days does (as parseDateQuery and moveWeekFocus). */
  min?: IsoDate;
  max?: IsoDate;
  /** The caller's reason a week cannot be picked, undefined = pickable. */
  disabled?: (week: IsoWeek) => string | undefined;
}

export interface WeekState {
  selected: boolean;
  /** The week holds today. */
  current: boolean;
  /** Its Sunday lies before today. */
  past: boolean;
  disabledReason?: string;
}

/** Why a week cannot be picked: wholly outside `min`/`max` (that text, in week words) or the caller's reason. */
export function weekDisabledReason(week: IsoWeek, ctx: Pick<WeekStateContext, 'min' | 'max' | 'disabled'>): string | undefined {
  const { monday, sunday } = weekRange(week);
  if (ctx.min !== undefined && sunday < ctx.min) return earliestText(ctx.min, 'week');
  if (ctx.max !== undefined && monday > ctx.max) return latestText(ctx.max, 'week');
  return ctx.disabled?.(week);
}

/** The state of one row in week mode (the row is the target: KW cell and its seven days). */
export function weekState(week: IsoWeek, ctx: WeekStateContext): WeekState {
  const { monday, sunday } = weekRange(week);
  const state: WeekState = { selected: week === ctx.value, current: ctx.today >= monday && ctx.today <= sunday, past: sunday < ctx.today };
  const reason = weekDisabledReason(week, ctx);
  if (reason !== undefined) state.disabledReason = reason;
  return state;
}

// --- „week or day“ (r13-g30, G30-E1) --------------------------------------------------------------------------------------

/** The text field of „week or day“: the day as „9.10.2026“ when there is one, else the week as „KW 41 2026“, else empty. */
export function weekOrDayFieldText(date: IsoDate | undefined, week: IsoWeek | undefined): string {
  if (date !== undefined) return dateFieldText(date);
  return week !== undefined ? weekFieldText(week) : '';
}

/** What the busy marks need of an item (`kind`: an appointment is never done, R13-G30-B2). */
export type MarkedItem = Pick<Item, 'id' | 'date' | 'doneAt' | 'kind'>;

/**
 * The days from `from` to `to` (both included) that carry at least one open item other than `exceptId` (G30-E1: a dot under the
 * number shows the busy days, so the free ones stand out). Open = not shown as done (shownDone, R13-G30-B2: an appointment with an
 * old done mark stays open, as everywhere else); only items with a day count (a week alone marks no day). Pure: the caller reads
 * the items once, not per frame.
 */
export function datesWithItems(items: Iterable<MarkedItem>, from: IsoDate, to: IsoDate, exceptId?: Id): Set<IsoDate> {
  const out = new Set<IsoDate>();
  for (const it of items) {
    if (it.id === exceptId || shownDone(it) || typeof it.date !== 'string') continue;
    if (it.date >= from && it.date <= to) out.add(it.date);
  }
  return out;
}

/** The state of one grid cell (ISO date strings compare in calendar order). */
export function dayState(date: IsoDate, ctx: DayStateContext): DayState {
  const state: DayState = {
    inMonth: monthOf(date) === ctx.month,
    today: date === ctx.today,
    past: date < ctx.today,
    selected: date === ctx.value,
    inRange: ctx.rangeFrom !== undefined && ctx.value !== undefined && date >= ctx.rangeFrom && date <= ctx.value,
  };
  const reason = dayDisabledReason(date, ctx);
  if (reason !== undefined) state.disabledReason = reason;
  return state;
}

// --- keyboard movement (G27-E1) -------------------------------------------------------------------------------------------

/** The grid's keys: arrows, Pos1/Ende, Bild auf/ab, Umschalt+Bild, T for today. */
export type FocusKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown'
  | 'Shift+PageUp'
  | 'Shift+PageDown'
  | 'Today';

const PLAIN_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

/** A keyboard event's `key` (with Umschalt) as a grid key; undefined = not a grid key (the event goes on). */
export function focusKeyOf(key: string, shift: boolean): FocusKey | undefined {
  if (key === 't' || key === 'T') return 'Today';
  if (!PLAIN_KEYS.includes(key)) return undefined;
  if (shift && (key === 'PageUp' || key === 'PageDown')) return `Shift+${key}`;
  return key as FocusKey;
}

/**
 * The direction in which a blocked target is skipped: on with the key, Pos1 and Ende towards the focused day (they stay in the
 * week as long as the focused day itself can be picked; with the whole week blocked they go on past it), today forwards.
 */
const SKIP_DIRECTION: Record<FocusKey, 1 | -1> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  PageUp: -1,
  'Shift+PageUp': -1,
  End: -1,
  ArrowRight: 1,
  ArrowDown: 1,
  PageDown: 1,
  'Shift+PageDown': 1,
  Home: 1,
  Today: 1,
};

/** Days searched for a pickable cell before the focus stays where it is (ten years, against an endless loop). */
const SKIP_LIMIT_DAYS = 3660;

export interface FocusContext {
  today: IsoDate;
  min?: IsoDate;
  max?: IsoDate;
  disabled?: (date: IsoDate) => string | undefined;
}

function dayTarget(date: IsoDate, key: FocusKey, today: IsoDate): IsoDate {
  const days = dateToDays(date);
  const weekday = isoWeekday(date);
  switch (key) {
    case 'ArrowLeft':
      return daysToDate(days - 1);
    case 'ArrowRight':
      return daysToDate(days + 1);
    case 'ArrowUp':
      return daysToDate(days - 7);
    case 'ArrowDown':
      return daysToDate(days + 7);
    case 'Home':
      return daysToDate(days - (weekday - 1));
    case 'End':
      return daysToDate(days + (7 - weekday));
    case 'PageUp':
      return addMonthsToDate(date, -1);
    case 'PageDown':
      return addMonthsToDate(date, 1);
    case 'Shift+PageUp':
      return addMonthsToDate(date, -12);
    case 'Shift+PageDown':
      return addMonthsToDate(date, 12);
    case 'Today':
      return today;
  }
}

/**
 * The focused day after a key (G25 requirement 4): ←/→ a day, ↑/↓ a week, Pos1/Ende Monday/Sunday, Bild a month (day cut at the
 * month's end), Umschalt+Bild a year, T today. Beyond `min`/`max` the focus stops at the bound; a blocked day is skipped to the
 * next pickable one in the key's direction; is there none, the focus stays.
 */
export function moveFocus(date: IsoDate, key: FocusKey, ctx: FocusContext): IsoDate {
  const lo = ctx.min !== undefined ? dateToDays(ctx.min) : -Infinity;
  const hi = ctx.max !== undefined ? dateToDays(ctx.max) : Infinity;
  const start = Math.min(Math.max(dateToDays(dayTarget(date, key, ctx.today)), lo), hi);
  const step = SKIP_DIRECTION[key];
  for (let t = start; t >= lo && t <= hi && Math.abs(t - start) <= SKIP_LIMIT_DAYS; t += step) {
    const candidate = daysToDate(t);
    if (ctx.disabled?.(candidate) === undefined) return candidate;
  }
  return date;
}

export interface WeekFocusContext {
  today: IsoDate;
  /** The month the grid shows (Pos1/Ende); default the month of the week's Thursday. */
  month?: IsoMonth;
  min?: IsoDate;
  max?: IsoDate;
  disabled?: (week: IsoWeek) => string | undefined;
}

/** Weeks searched for a pickable row (ten years). */
const SKIP_LIMIT_WEEKS = 522;

function weekTarget(week: IsoWeek, key: FocusKey, ctx: WeekFocusContext): number {
  const monday = weekMondayDays(week);
  const thursday = daysToDate(monday + 3);
  const month = ctx.month ?? monthOf(thursday);
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return monday - 7;
    case 'ArrowRight':
    case 'ArrowDown':
      return monday + 7;
    case 'Home':
      return mondayOfDays(dateToDays(monthRange(month).first));
    case 'End':
      return mondayOfDays(dateToDays(monthRange(month).last));
    case 'PageUp':
      return mondayOfDays(dateToDays(addMonthsToDate(thursday, -1)));
    case 'PageDown':
      return mondayOfDays(dateToDays(addMonthsToDate(thursday, 1)));
    case 'Shift+PageUp':
      return mondayOfDays(dateToDays(addMonthsToDate(thursday, -12)));
    case 'Shift+PageDown':
      return mondayOfDays(dateToDays(addMonthsToDate(thursday, 12)));
    case 'Today':
      return mondayOfDays(dateToDays(ctx.today));
  }
}

/**
 * The focused week in week mode: ↑/↓ (and ←/→) a week, Bild a month (the week of the Thursday a month on), Umschalt+Bild a year,
 * Pos1/Ende the first/last row holding a day of the shown month, T this week. A week counts as inside `min`/`max` when one of its
 * days does; blocked weeks are skipped like days in `moveFocus`.
 */
export function moveWeekFocus(week: IsoWeek, key: FocusKey, ctx: WeekFocusContext): IsoWeek {
  const lo = ctx.min !== undefined ? mondayOfDays(dateToDays(ctx.min)) : -Infinity;
  const hi = ctx.max !== undefined ? mondayOfDays(dateToDays(ctx.max)) : Infinity;
  const start = Math.min(Math.max(weekTarget(week, key, ctx), lo), hi);
  const step = SKIP_DIRECTION[key] * 7;
  for (let t = start; t >= lo && t <= hi && Math.abs(t - start) <= SKIP_LIMIT_WEEKS * 7; t += step) {
    const candidate = isoWeekOf(daysToDate(t));
    if (ctx.disabled?.(candidate) === undefined) return candidate;
  }
  return week;
}

// --- quick choices (G25-E6) -----------------------------------------------------------------------------------------------

/** Which field the quick choices are for. */
export type QuickArt = 'start' | 'end' | 'deadline' | 'pause' | 'week' | 'weekOrDay' | 'jumpWeek';

export interface QuickContext {
  today: IsoDate;
  /** Beginn of the series: „Ende“ counts from it (default today). */
  from?: IsoDate;
  min?: IsoDate;
  max?: IsoDate;
  /** The caller's reason a day cannot be picked (r13-g27: such a day is left out like one outside `min`/`max`). */
  disabled?: (date: IsoDate) => string | undefined;
  /** r13-g28: the caller's reason a week cannot be picked (week mode) – such a week is left out too. */
  disabledWeek?: (week: IsoWeek) => string | undefined;
}

export interface QuickChoice {
  /** Stable name of the choice (data attribute, test). */
  key: string;
  label: string;
  value: PickValue;
}

/**
 * The last day of a span of `n` months from `from`: the day before the same day of the month (15.1. + 3 → 14.4.); where that
 * day does not exist the span runs to the month's end (31.1. + 3 → 30.4.).
 */
export function monthsLongEnd(from: IsoDate, n: number): IsoDate {
  const { d } = civilFromDays(dateToDays(from));
  const target = addMonthsToDate(from, n);
  return d > civilFromDays(dateToDays(target)).d ? target : daysToDate(dateToDays(target) - 1);
}

function yearEnd(date: IsoDate): IsoDate {
  return `${date.slice(0, 4)}-12-31`;
}

function day(key: string, label: string, date: IsoDate): QuickChoice {
  return { key, label, value: { date } };
}

function week(key: string, label: string, today: IsoDate, n: number): QuickChoice {
  return { key, label, value: { week: isoWeekOf(daysToDate(weekMondayDays(isoWeekOf(today)) + n * 7)) } };
}

function insideBounds(value: PickValue, ctx: QuickContext): boolean {
  if ('none' in value) return true;
  if ('date' in value && ctx.disabled?.(value.date) !== undefined) return false;
  if ('week' in value && ctx.disabledWeek?.(value.week) !== undefined) return false;
  const { first, last } = 'date' in value ? { first: value.date, last: value.date } : spanOfWeek(value.week);
  return (ctx.min === undefined || last >= ctx.min) && (ctx.max === undefined || first <= ctx.max);
}

function spanOfWeek(w: IsoWeek): { first: IsoDate; last: IsoDate } {
  const { monday, sunday } = weekRange(w);
  return { first: monday, last: sunday };
}

/**
 * The quick choices of a field (G25-E6), relative to today, „Ende“ relative to Beginn. What would lie outside `min`/`max` – or on a
 * day the caller does not allow (r13-g27) – is left out (a week counts when one of its days is allowed); further spans are typed
 * („in 3 wochen“).
 */
export function quickChoices(art: QuickArt, ctx: QuickContext): QuickChoice[] {
  const t = ctx.today;
  const at = (n: number) => daysToDate(dateToDays(t) + n);
  let all: QuickChoice[];
  switch (art) {
    case 'start':
      all = [
        day('today', 'Heute', t),
        day('tomorrow', 'Morgen', at(1)),
        day('nextMonday', 'Nächster Montag', daysToDate(weekMondayDays(isoWeekOf(t)) + 7)),
        day('in1Week', 'In 1 Woche', at(7)),
        day('in2Weeks', 'In 2 Wochen', at(14)),
      ];
      break;
    case 'end': {
      const from = ctx.from ?? t;
      all = [
        day('long4Weeks', '4 Wochen lang', daysToDate(dateToDays(from) + 27)),
        day('long3Months', '3 Monate lang', monthsLongEnd(from, 3)),
        day('long6Months', '6 Monate lang', monthsLongEnd(from, 6)),
        day('yearEnd', 'Bis Jahresende', yearEnd(from)),
      ];
      break;
    }
    case 'deadline':
      all = [
        { key: 'none', label: 'Ohne Datum', value: { none: true } },
        day('in30Days', 'In 30 Tagen', at(30)),
        day('in3Months', 'In 3 Monaten', addMonthsToDate(t, 3)),
        day('yearEnd', 'Bis Jahresende', yearEnd(t)),
      ];
      break;
    case 'pause':
      all = [
        { key: 'none', label: 'Offen', value: { none: true } },
        day('pause1Week', '1 Woche', at(6)),
        day('pause2Weeks', '2 Wochen', at(13)),
        day('pause1Month', '1 Monat', monthsLongEnd(t, 1)),
      ];
      break;
    case 'week':
      all = [
        week('thisWeek', 'Diese Woche', t, 0),
        week('nextWeek', 'Nächste Woche', t, 1),
        week('in2Weeks', 'In 2 Wochen', t, 2),
        week('in4Weeks', 'In 4 Wochen', t, 4),
      ];
      break;
    case 'weekOrDay':
      all = [
        day('today', 'Heute', t),
        day('tomorrow', 'Morgen', at(1)),
        week('lastWeek', 'Vorige Woche', t, -1),
        week('thisWeek', 'Diese Woche', t, 0),
        week('nextWeek', 'Nächste Woche', t, 1),
        week('in2Weeks', 'In 2 Wochen', t, 2),
        week('in4Weeks', 'In 4 Wochen', t, 4),
      ];
      break;
    // r14-kw (KE6): the jump to a week offers weeks only (calendarJump jumpQuick)
    case 'jumpWeek':
      return quickChoices('weekOrDay', ctx).filter((c) => 'week' in c.value);
  }
  return all.filter((c) => insideBounds(c.value, ctx));
}

/** The quick choices of a field: those of its kind (quickChoices), or the caller's own (r13-g29: „Nächstes Mal“), outside the bounds left out. */
export type QuickSource = QuickArt | readonly QuickChoice[];

export function quickChoicesOf(quick: QuickSource, ctx: QuickContext): QuickChoice[] {
  return typeof quick === 'string' ? quickChoices(quick, ctx) : quick.filter((c) => insideBounds(c.value, ctx));
}
