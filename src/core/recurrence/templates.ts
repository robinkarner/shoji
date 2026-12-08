// The templates of the section „Wiederholen“ (W3 requirement 1; WDH-09, Google Kalender „Wiederholen“): Täglich · Jeden Werktag ·
// Wöchentlich am <Tag> · Alle 2 Wochen am <Tag> · Monatlich am <n.> · Jährlich am <Tag. Monat> · Jede Woche (ohne festen Tag) ·
// Diese Woche täglich. Day, day of the month and start come from the item's date; without one from today when it lies in the
// current week, else from the Monday of its week – and „Jede Woche (ohne festen Tag)“ leads the list then. Days a month or year
// does not have are left out by the pattern itself (RFC 5545, WDH-01: „am 31.“ skips April, „am 29. Februar“ waits for a leap
// year). newSeriesPlan turns a pattern into the first section of a series made from the item (W1: the item keeps its id, which is
// the series id) and the fields the item takes as the week item of its week. Pure TypeScript, deterministic.

import { civilFromDays, dateToDays, daysToDate, isIsoDate, isoWeekday, isoWeekOf, MONTHS_LONG, weekRange, WEEKDAYS_LONG } from '../domain/isoWeek';
import type { IsoDate, Item, Millis, Recurrence, RecurrenceGoal, Weekday } from '../domain/types';
import { hasPoints, isWeekPattern, MAX_DAY, rawOccurrences } from './pattern';
import { withoutUndefined } from './splitSeries';

/** What a template or the custom editor decides: the pattern with its start and end (G1). */
export type RecurrencePattern = Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek' | 'monthBy' | 'from' | 'until' | 'count'>;

/** The templates of the list (WDH-09); „Benutzerdefiniert …“ is the editor, not a template. */
export const TEMPLATE_KEYS = ['daily', 'workdays', 'weekly', 'biweekly', 'monthly', 'yearly', 'weekNoDay', 'thisWeekDaily'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export interface RepeatTemplate {
  key: TemplateKey;
  label: string;
  pattern: RecurrencePattern;
}

/** Day the templates start on: the item's date; without one today in the current week, else the Monday of its week. */
export function repeatAnchor(item: Pick<Item, 'date' | 'week'>, today: IsoDate): IsoDate {
  if (item.date !== undefined && isIsoDate(item.date)) return item.date;
  if (isoWeekOf(today) === item.week) return today;
  return weekRange(item.week).monday;
}

/** „9. Oktober“ – day and month of a date. */
function dayMonthLabel(date: IsoDate): string {
  const { m, d } = civilFromDays(dateToDays(date));
  return `${d}. ${MONTHS_LONG[m - 1]}`;
}

/** The pattern of one template from `anchor`. */
export function templatePattern(key: TemplateKey, anchor: IsoDate): RecurrencePattern {
  const wd = isoWeekday(anchor) as Weekday;
  switch (key) {
    case 'daily':
      return { unit: 'day', every: 1, from: anchor };
    case 'workdays':
      return { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5], from: anchor };
    case 'weekly':
      return { unit: 'week', every: 1, weekdays: [wd], from: anchor };
    case 'biweekly':
      return { unit: 'week', every: 2, weekdays: [wd], from: anchor };
    case 'monthly':
      return { unit: 'month', every: 1, monthBy: 'day', from: anchor };
    case 'yearly':
      return { unit: 'year', every: 1, from: anchor };
    case 'weekNoDay':
      return { unit: 'week', every: 1, from: anchor };
    case 'thisWeekDaily':
      // N061 „für die ganze woche“: daily up to the Sunday of the anchor's week
      return { unit: 'day', every: 1, from: anchor, until: weekRange(isoWeekOf(anchor)).sunday };
  }
}

/** The label of one template (W3 requirement 1). */
export function templateLabel(key: TemplateKey, anchor: IsoDate): string {
  const day = WEEKDAYS_LONG[isoWeekday(anchor) - 1];
  switch (key) {
    case 'daily':
      return 'Täglich';
    case 'workdays':
      return 'Jeden Werktag (Mo–Fr)';
    case 'weekly':
      return `Wöchentlich am ${day}`;
    case 'biweekly':
      return `Alle 2 Wochen am ${day}`;
    case 'monthly':
      return `Monatlich am ${civilFromDays(dateToDays(anchor)).d}.`;
    case 'yearly':
      return `Jährlich am ${dayMonthLabel(anchor)}`;
    case 'weekNoDay':
      return 'Jede Woche (ohne festen Tag)';
    case 'thisWeekDaily':
      return 'Diese Woche täglich';
  }
}

/** The list in its order: an item without a date gets „Jede Woche (ohne festen Tag)“ first (W3 requirement 1). */
export function repeatTemplates(item: Pick<Item, 'date' | 'week'>, today: IsoDate): RepeatTemplate[] {
  const anchor = repeatAnchor(item, today);
  const dated = item.date !== undefined && isIsoDate(item.date);
  const keys: TemplateKey[] = dated ? [...TEMPLATE_KEYS] : ['weekNoDay', ...TEMPLATE_KEYS.filter((k) => k !== 'weekNoDay')];
  return keys.map((key) => ({ key, label: templateLabel(key, anchor), pattern: templatePattern(key, anchor) }));
}

/** Does the pattern give each occurrence a date (one due day a week or fewer) – not points, not a whole week? */
export function patternHasDate(p: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek'>): boolean {
  return !hasPoints(p) && !isWeekPattern(p);
}

/** May the pattern carry a time (validateRecurrence: patterns with a date or points)? */
export function patternTakesTime(p: Pick<Recurrence, 'unit' | 'weekdays' | 'timesPerWeek'>): boolean {
  return !isWeekPattern(p) || p.timesPerWeek !== undefined;
}

export interface NewSeriesOptions {
  now: Millis;
  /** „Als Routine zählen“ (only for tasks, W-E5/W-E12). */
  counts?: boolean;
  goal?: RecurrenceGoal;
}

/** The first section of a series made from `item`, and the fields the item takes as the week item of its week. */
export interface NewSeries {
  section: Recurrence;
  /** The item's changed fields (recurrenceId, and date and time as the pattern gives them in its week). */
  itemAfter: Partial<Item>;
}

/**
 * A series from an item (W3 requirement 1; W1: the item keeps its id – the series id – and is the week item of its week): the
 * template of its week items is the item (title, column, its own compartment, kind, label), its time goes with a pattern that
 * may carry one (a date or points) – only from an item with a date. A pattern with points or a whole week gives the item no date
 * (its days are the points); a pattern with one due day keeps the day the pattern gives it in its week (`from` is that day).
 */
export function newSeriesPlan(item: Item, chosen: RecurrencePattern, opts: NewSeriesOptions): NewSeries {
  // the start is the first due day on or after the chosen one (a custom pattern need not be due on it: weekly on Mo and Mi from a
  // Friday begins next Monday) – the item is that occurrence; a whole-week pattern is due in the start's own week
  const first = isWeekPattern(chosen) ? undefined : rawOccurrences(chosen, MAX_DAY).next();
  const pattern: RecurrencePattern = first && !first.done ? { ...chosen, from: daysToDate(first.value) } : chosen;
  const takesTime = patternTakesTime(pattern) && item.date !== undefined;
  const event = item.kind === 'event';
  const section: Recurrence = withoutUndefined({
    id: item.id,
    seriesId: item.id,
    title: item.title,
    columnId: item.columnId,
    slotId: item.slotId,
    kind: item.kind,
    labelId: item.labelId,
    counts: !event && opts.counts ? true : undefined,
    goal: !event && opts.counts ? opts.goal : undefined,
    unit: pattern.unit,
    every: pattern.every,
    weekdays: pattern.weekdays,
    timesPerWeek: pattern.timesPerWeek,
    monthBy: pattern.monthBy,
    from: pattern.from,
    until: pattern.until,
    count: pattern.count,
    timeRangeId: takesTime ? item.timeRangeId : undefined,
    start: takesTime && item.timeRangeId === undefined ? item.start : undefined,
    end: takesTime && item.timeRangeId === undefined ? item.end : undefined,
    createdAt: opts.now,
    updatedAt: opts.now,
  });
  const itemAfter: Partial<Item> = { recurrenceId: item.id };
  // the item stands for the week of the start (its id is the series id, originWeekOf): a start in another week takes it there
  const startWeek = isoWeekOf(pattern.from);
  if (startWeek !== item.week) itemAfter.week = startWeek;
  if (patternHasDate(pattern)) {
    // the start is the pattern's first occurrence
    if (pattern.from !== item.date) {
      itemAfter.date = pattern.from;
      if (item.date === undefined) Object.assign(itemAfter, { timeRangeId: undefined, start: undefined, end: undefined });
    }
  } else if (item.date !== undefined || item.start !== undefined || item.timeRangeId !== undefined) {
    // points or a whole week: the days are the pattern's, the time the rule's
    Object.assign(itemAfter, { date: undefined, timeRangeId: undefined, start: undefined, end: undefined });
  }
  return { section, itemAfter };
}
