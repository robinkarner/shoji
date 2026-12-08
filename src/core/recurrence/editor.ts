// The custom editor of the section „Wiederholen“ (W3 requirements 2 and 3, G1): its draft – „Alle [n] [Tage · Wochen · Monate ·
// Jahre]“, at weeks the days Mo–So or „[x]-mal pro Woche“ or „ohne festen Tag“, at months „am 28.“ · „am 4. Mittwoch“ · „am letzten
// Mittwoch“, the start, the end „nie · am [Datum] · nach [n] Mal“, „Als Routine zählen“ and the goal – from a template or a series,
// back to a pattern with a readable reason when it is not valid (Plan §5.2: no silent repair), and what changed against the series
// (a rule edit for the question of W-E6, and the series-wide fields without one). The short line of an existing rule („Täglich ·
// seit 12.10. · ohne Ende“). Pure TypeScript, deterministic.

import { civilFromDays, dateToDays, daysFromCivil, isIsoDate, isoWeekday, MONTHS_LONG, WEEKDAYS_LONG, WEEKDAYS_SHORT } from '../domain/isoWeek';
import { RECURRENCE_COUNT_MAX, RECURRENCE_EVERY_MAX, RECURRENCE_GOAL_MAX } from '../domain/limits';
import type { IsoDate, Recurrence, RecurrenceGoal, RecurrenceGoalAt, RecurrenceMonthBy, RecurrenceUnit, Weekday } from '../domain/types';
import type { RuleEdit, SeriesEnd } from './editSeries';
import { dayOf, governingSpan, isLastWeekdayOfMonth, isWeekPattern, seriesEndDay, sortSections, spanAt, spansOf } from './pattern';
import { countedBefore } from './splitSeries';
import type { RecurrencePattern } from './templates';

/** How a weekly pattern chooses its days (G1). */
export type WeekMode = 'days' | 'times' | 'noDay';
export type EndMode = 'never' | 'until' | 'count';

/** The editor's fields (numbers as the user typed them are checked by draftPattern). */
export interface RepeatDraft {
  every: number;
  unit: RecurrenceUnit;
  weekMode: WeekMode;
  weekdays: Weekday[];
  timesPerWeek: number;
  monthBy: RecurrenceMonthBy;
  from: IsoDate;
  endMode: EndMode;
  until: IsoDate;
  count: number;
  counts: boolean;
  goalOn: boolean;
  goalTarget: number;
  goalBy?: IsoDate;
  goalAt: RecurrenceGoalAt;
}

/** The draft of a pattern (a template, or the rule shown) from its start. */
export function draftOf(p: RecurrencePattern, extra: Partial<Pick<Recurrence, 'counts' | 'goal'>> = {}): RepeatDraft {
  const wd = isoWeekday(p.from) as Weekday;
  const weekMode: WeekMode = p.unit !== 'week' ? 'days' : p.timesPerWeek !== undefined ? 'times' : isWeekPattern(p) ? 'noDay' : 'days';
  return {
    every: p.every,
    unit: p.unit,
    weekMode,
    weekdays: p.weekdays && p.weekdays.length > 0 ? [...p.weekdays] : [wd],
    timesPerWeek: p.timesPerWeek ?? 3,
    monthBy: p.monthBy ?? 'day',
    from: p.from,
    endMode: p.until !== undefined ? 'until' : p.count !== undefined ? 'count' : 'never',
    until: p.until ?? p.from,
    count: p.count ?? 10,
    counts: !!extra.counts,
    goalOn: !!extra.goal,
    goalTarget: extra.goal?.target ?? 30,
    goalBy: extra.goal?.by,
    goalAt: extra.goal?.atGoal ?? 'continue',
  };
}

/** The section that stands for the series in the editor: the one governing `here`, else the last one started by then, else the first. */
export function shownSection(sections: readonly Recurrence[], here: IsoDate): Recurrence | undefined {
  const spans = spansOf(sections);
  const day = dayOf(here);
  return (spanAt(spans, day) ?? governingSpan(spans, day))?.section ?? sortSections(sections)[0];
}

/**
 * The end of a series as the editor shows it: the last section's (a paused one: the end after the pause, W-E8). A count is the
 * whole series' „nach n Mal“ (R13-W3-B4): the occurrences of the earlier sections plus the rest the last one carries – after
 * „Ab hier“ the line still says „30 Mal“, not the 5 left (editSeries turns it back into the rest).
 */
export function seriesEndOf(sections: readonly Recurrence[]): SeriesEnd {
  const last = sortSections(sections).at(-1);
  if (!last) return {};
  const rest = last.pause !== undefined ? last.pause.restCount : last.count;
  const count = rest === undefined ? undefined : countedBefore(sections) + rest;
  return { until: last.pause !== undefined ? last.pause.restUntil : last.until, count };
}

/** The draft of an existing series (W3 requirement 3: „Ändern …“ opens the editor with its values). */
export function draftOfSeries(sections: readonly Recurrence[], here: IsoDate): RepeatDraft | undefined {
  const shown = shownSection(sections, here);
  if (!shown) return undefined;
  const start = sortSections(sections)[0].from;
  const end = seriesEndOf(sections);
  return draftOf({ unit: shown.unit, every: shown.every, weekdays: shown.weekdays, timesPerWeek: shown.timesPerWeek, monthBy: shown.monthBy, from: start, until: end.until, count: end.count }, { counts: shown.counts, goal: shown.goal });
}

/** „am 28.“, „am 4. Mittwoch“, „am letzten Mittwoch“ – the monthly choices from the start (the last only where it is the last). */
export function monthChoices(from: IsoDate): { value: RecurrenceMonthBy; label: string }[] {
  const { d } = civilFromDays(dateToDays(from));
  const day = WEEKDAYS_LONG[isoWeekday(from) - 1];
  const out: { value: RecurrenceMonthBy; label: string }[] = [
    { value: 'day', label: `am ${d}.` },
    { value: 'weekday', label: `am ${Math.ceil(d / 7)}. ${day}` },
  ];
  if (isLastWeekdayOfMonth(from)) out.push({ value: 'lastWeekday', label: `am letzten ${day}` });
  return out;
}

/** A readable reason why the draft is not a valid rule, else its pattern and the series-wide fields. */
export type DraftResult = { error: string } | { pattern: RecurrencePattern; counts: boolean; goal?: Omit<RecurrenceGoal, 'since'> };

const isInt = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;

export function draftPattern(d: RepeatDraft): DraftResult {
  const max = RECURRENCE_EVERY_MAX[d.unit];
  const times = d.unit === 'week' && d.weekMode === 'times';
  if (!times && !isInt(d.every, 1, max)) return { error: `„Alle“ muss 1–${max} sein.` };
  if (!isIsoDate(d.from)) return { error: 'Beginn als Datum eingeben, z. B. 28.10.2026.' };
  const p: RecurrencePattern = { unit: d.unit, every: times ? 1 : d.every, from: d.from };
  if (d.unit === 'week') {
    if (d.weekMode === 'days') {
      const days = [...new Set(d.weekdays)].sort((a, b) => a - b);
      if (days.length === 0) return { error: 'Mindestens einen Wochentag wählen.' };
      p.weekdays = days;
    } else if (times) {
      if (!isInt(d.timesPerWeek, 1, 7)) return { error: '„x-mal pro Woche“ muss 1–7 sein.' };
      p.timesPerWeek = d.timesPerWeek;
    }
  }
  if (d.unit === 'month') p.monthBy = d.monthBy === 'lastWeekday' && !isLastWeekdayOfMonth(d.from) ? 'weekday' : d.monthBy;
  if (d.endMode === 'until') {
    if (!isIsoDate(d.until)) return { error: 'Ende als Datum eingeben, z. B. 31.12.2026.' };
    if (d.until < d.from) return { error: 'Das Ende liegt vor dem Beginn.' };
    p.until = d.until;
  } else if (d.endMode === 'count') {
    if (!isInt(d.count, 1, RECURRENCE_COUNT_MAX)) return { error: `„nach … Mal“ muss 1–${RECURRENCE_COUNT_MAX} sein.` };
    p.count = d.count;
  }
  if (!d.counts || !d.goalOn) return { pattern: p, counts: d.counts };
  if (!isInt(d.goalTarget, 1, RECURRENCE_GOAL_MAX)) return { error: `Ziel muss 1–${RECURRENCE_GOAL_MAX} sein.` };
  if (d.goalBy !== undefined && !isIsoDate(d.goalBy)) return { error: '„bis“ als Datum eingeben, z. B. 31.12.2026.' };
  const goal: Omit<RecurrenceGoal, 'since'> = { target: d.goalTarget, atGoal: d.goalAt };
  if (d.goalBy !== undefined) goal.by = d.goalBy;
  return { pattern: p, counts: true, goal };
}

/** Same pattern fields (unit, every, days, times, monthBy)? */
function samePattern(a: RecurrencePattern, b: RecurrencePattern): boolean {
  return a.unit === b.unit && a.every === b.every && JSON.stringify(a.weekdays ?? null) === JSON.stringify(b.weekdays ?? null) && a.timesPerWeek === b.timesPerWeek && (a.unit !== 'month' || a.monthBy === b.monthBy);
}

/**
 * What „Fertig“ changes on an existing series: the rule edit that needs the question „Ab hier · Ganze Routine“ (pattern, start,
 * end – W-E6), undefined when none of them changed (then no question, Robin N071 „Nur wo nötig“).
 */
export function ruleEditOfDraft(before: RepeatDraft, after: RecurrencePattern): RuleEdit | undefined {
  const old = draftPattern(before);
  if ('error' in old) return undefined;
  const edit: RuleEdit = { change: {} };
  if (!samePattern(old.pattern, after)) {
    edit.change = { unit: after.unit, every: after.every, weekdays: after.weekdays, timesPerWeek: after.timesPerWeek, monthBy: after.monthBy };
  }
  if (after.from !== old.pattern.from) edit.start = after.from;
  if (after.until !== old.pattern.until || after.count !== old.pattern.count) edit.end = { until: after.until, count: after.count };
  return Object.keys(edit.change).length > 0 || edit.start !== undefined || edit.end !== undefined ? edit : undefined;
}

// --- dates as the user types them -------------------------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, '0');

/** „28.10.2026“ – a date in the editor's fields. */
export function dateInputOf(date: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return `${pad2(d)}.${pad2(m)}.${y}`;
}

/**
 * A typed date: „28.10.2026“, „28.10.26“, „28.10.“ (the year of `today`), „2026-10-28“. Undefined: not a date (the field says so,
 * nothing is guessed – Plan §5.2).
 */
export function parseDateInput(text: string, today: IsoDate): IsoDate | undefined {
  const t = text.trim();
  if (isIsoDate(t)) return t;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(t);
  if (!m) return undefined;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = m[3] === undefined ? Number(today.slice(0, 4)) : m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return undefined;
  const iso = `${String(y).padStart(4, '0')}-${pad2(mo)}-${pad2(d)}`;
  if (!isIsoDate(iso)) return undefined;
  // 31.04. is no date (isIsoDate checks the form; the round trip the day)
  const { y: y2, m: m2, d: d2 } = civilFromDays(daysFromCivil(y, mo, d));
  return y2 === y && m2 === mo && d2 === d ? iso : undefined;
}

// --- the short line of a rule (W3 requirement 3) ------------------------------------------------------------------------------

/** „12.10.“, in another year than `today` „12.10.2025“. */
export function shortDate(date: IsoDate, today: IsoDate): string {
  const { y, m, d } = civilFromDays(dateToDays(date));
  return date.slice(0, 4) === today.slice(0, 4) ? `${d}.${m}.` : `${d}.${m}.${y}`;
}

function weekdaysText(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return 'jeden Werktag';
  if (sorted.length === 7) return 'jeden Tag';
  if (sorted.length === 1) return `am ${WEEKDAYS_LONG[sorted[0] - 1]}`;
  return sorted.map((d) => WEEKDAYS_SHORT[d - 1]).join(', ');
}

/** The rule of a section in words: „Täglich“, „Wöchentlich am Freitag“, „Alle 2 Wochen Mo, Mi“, „3× pro Woche“, „Monatlich am 28.“. */
export function ruleLabel(s: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek' | 'monthBy' | 'from'>): string {
  const n = s.every;
  const { d, m } = civilFromDays(dateToDays(s.from));
  switch (s.unit) {
    case 'day':
      return n <= 1 ? 'Täglich' : `Alle ${n} Tage`;
    case 'week': {
      if (s.timesPerWeek !== undefined) return `${s.timesPerWeek}× pro Woche`;
      const head = n <= 1 ? 'Wöchentlich' : `Alle ${n} Wochen`;
      if (isWeekPattern(s)) return n <= 1 ? 'Jede Woche ohne festen Tag' : `${head} ohne festen Tag`;
      const days = weekdaysText(s.weekdays ?? []);
      if (n <= 1 && days === 'jeden Werktag') return 'Jeden Werktag';
      if (n <= 1 && days === 'jeden Tag') return 'Jeden Tag';
      return `${head} ${days}`;
    }
    case 'month': {
      const head = n <= 1 ? 'Monatlich' : `Alle ${n} Monate`;
      const by = monthChoices(s.from).find((c) => c.value === (s.monthBy ?? 'day'))?.label ?? `am ${d}.`;
      return `${head} ${by}`;
    }
    case 'year':
      return `${n <= 1 ? 'Jährlich' : `Alle ${n} Jahre`} am ${d}. ${MONTHS_LONG[m - 1]}`;
  }
}

/** „Täglich · seit 12.10. · ohne Ende“ – the rule in one line (the section governing `today`, else the last one started). */
export function seriesSummary(sections: readonly Recurrence[], today: IsoDate): string {
  const sorted = sortSections(sections);
  if (sorted.length === 0) return '';
  const shown = shownSection(sorted, today)!;
  const start = sorted[0].from;
  const parts = [ruleLabel(shown), start <= today ? `seit ${shortDate(start, today)}` : `ab ${shortDate(start, today)}`];
  const spans = spansOf(sorted);
  const t = dayOf(today);
  const last = spans.at(-1);
  const paused = !spanAt(spans, t) && !!last && last.after === 'pause' && last.end < t && (seriesEndDay(spans) ?? Infinity) >= t;
  const end = seriesEndOf(sorted);
  if (paused) parts.push('pausiert');
  else if (end.until !== undefined) parts.push(`bis ${shortDate(end.until, today)}`);
  else if (end.count !== undefined) parts.push(`${end.count} Mal`);
  else parts.push('ohne Ende');
  return parts.join(' · ');
}
