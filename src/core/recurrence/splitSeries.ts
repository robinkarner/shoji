// „Ab hier“, Pausieren and Fortsetzen (W1 requirement 3 e; W-E6, W-E8, WDH-08; r13-u5w1): a series is split into sections with
// the same `seriesId`, so streak and history go on across the split. A pause ends the running section the day before with
// `pause` – the gap until the next section is the pause, nothing is stored per day. A `count` goes on with the rest. A section
// counts its pattern from its start, so a follow-up with the same pattern starts at the pattern's next occurrence (the rhythm
// stays: every 3 days, on the 28th, every 2nd week); only a changed pattern starts on the day chosen. The rows returned are whole
// sections to write (changed and new) in ONE action. Pure TypeScript, deterministic.

import { daysToDate, isIsoDate } from '../domain/isoWeek';
import type { IsoDate, Millis, Recurrence, RecurrencePause } from '../domain/types';
import { sectionIdFor } from './ids';
import { dayOf, governingSpan, isLastWeekdayOfMonth, isWeekPattern, MAX_DAY, rawOccurrences, type Span, spanAt, spansOf } from './pattern';

/** The fields „Ab hier“ may change: the template and the pattern – never identity, start or end. */
export type SectionChange = Partial<Omit<Recurrence, 'id' | 'seriesId' | 'from' | 'until' | 'count' | 'pause' | 'createdAt' | 'updatedAt'>>;

export interface SplitOptions {
  now: Millis;
  /** „Ab hier“: what changes from `at` on. */
  change?: SectionChange;
  /** Pausieren from `at` (W-E8); with `resumeOn` („bis <Datum>“) the follow-up starts there (at the next occurrence from then). */
  pause?: { resumeOn?: IsoDate };
  /**
   * r13-w3: the new section starts on this day (≥ `at`, inside the governing span) whatever the pattern – its rhythm is counted
   * from there (a moved day of a monthly, yearly or every-n pattern, a later start „Ab hier“; the day of the month comes from the
   * start). The days between `at` and it are due in neither section.
   */
  startOn?: IsoDate;
}

const PATTERN_KEYS = ['unit', 'every', 'weekdays', 'timesPerWeek', 'monthBy'] as const;

/** The row without its undefined fields (a cleared field leaves no key behind) – sections, day entries, week items alike. */
export function withoutUndefined<T extends object>(o: T): T {
  const out = {} as T;
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

export function clean(s: Recurrence): Recurrence {
  return withoutUndefined(s);
}

function cleanPause(p: RecurrencePause): RecurrencePause {
  const out: RecurrencePause = {};
  if (p.restUntil !== undefined) out.restUntil = p.restUntil;
  if (p.restCount !== undefined) out.restCount = p.restCount;
  return out;
}

/** Occurrences of `s` that lie wholly before `atDay` (a week counts once it is over), at most its count. */
function usedBefore(s: Recurrence, atDay: number): number {
  const week = isWeekPattern(s);
  let used = 0;
  for (const d of rawOccurrences(s, atDay - 1)) {
    if (week && d + 6 >= atDay) break;
    used++;
    if (s.count !== undefined && used >= s.count) break;
  }
  return used;
}

/**
 * r13-w3 (R13-W3-B4): the occurrences a series used before its counting part – every section but the last, and the last one too
 * when it is paused (its rest waits in the pause, W-E8) – each counted as „Ab hier“ counts them (usedBefore: a week counts once it
 * is over), so `countedBefore + the last count` is the series' „nach n Mal“ across every split.
 */
export function countedBefore(sections: readonly Recurrence[]): number {
  const spans = spansOf(sections);
  const last = spans.at(-1);
  let n = 0;
  for (const sp of spans) {
    if (sp === last && sp.section.pause === undefined) break;
    if (sp.end >= sp.start) n += usedBefore(sp.section, sp.end + 1);
  }
  return n;
}

/**
 * First day ≥ `atDay` and ≤ `bound` on which the pattern of `s` (counted from its start) is due: a date, or for week patterns `atDay`
 * itself inside a due week, else the Monday of the next due week. Undefined when there is none.
 */
function nextInPhase(s: Recurrence, atDay: number, bound: number): number | undefined {
  const week = isWeekPattern(s);
  for (const d of rawOccurrences(s, bound)) {
    if (week ? d + 6 >= atDay : d >= atDay) return Math.max(d, atDay);
  }
  return undefined;
}

function changesPattern(s: Recurrence, change: SectionChange): boolean {
  return PATTERN_KEYS.some((k) => k in change && JSON.stringify(change[k]) !== JSON.stringify(s[k]));
}

/**
 * The section with `change` from `from` on: a change that names the unit brings the whole pattern (G2 no. 2 – the pattern is one
 * value: weekly after monthly keeps no `monthBy`); „am letzten …“ only where `from` is the last such weekday of its month,
 * else „am n. …“ (the rule of validateRecurrence).
 */
export function withChange(s: Recurrence, change: SectionChange, from: IsoDate): Recurrence {
  const out = { ...s, ...change } as Recurrence;
  // unit and every stay when the change leaves them out (they are required); the optional parts of the old pattern go
  if ('unit' in change) for (const k of ['weekdays', 'timesPerWeek', 'monthBy'] as const) if (!(k in change)) delete out[k];
  if (out.unit === 'month' && out.monthBy === 'lastWeekday' && !isLastWeekdayOfMonth(from)) out.monthBy = 'weekday';
  return out;
}

/**
 * Split the series at `at` (W1 requirement 3 e): the section governing `at` ends the day before and a new one with the same
 * `seriesId` begins with `change` („Ab hier“) – at `at` when the pattern changes, else at its next occurrence – or, with `pause`,
 * the pause begins at `at`. `at` on the first day of a section changes that section in place. Undefined when nothing governs `at`
 * (before the start, in a gap, after the end), nothing is due from `at` on, or a pause has no day to end and no resume day.
 */
export function splitSeries(sections: readonly Recurrence[], at: IsoDate, opts: SplitOptions): Recurrence[] | undefined {
  if (!isIsoDate(at)) return undefined;
  const spans = spansOf(sections);
  const atDay = dayOf(at);
  const sp = spanAt(spans, atDay);
  if (!sp) return undefined;
  const s = sp.section;
  const taken = (id: string) => sections.some((x) => x.id === id);
  const remaining = s.count === undefined ? undefined : s.count - usedBefore(s, atDay);
  if (opts.pause) return pauseAt(spans, sp, atDay, remaining, opts.pause.resumeOn, opts.now, taken);
  const change = opts.change ?? {};
  const startOn = opts.startOn !== undefined && isIsoDate(opts.startOn) ? dayOf(opts.startOn) : undefined;
  if (opts.startOn !== undefined && (startOn === undefined || startOn < atDay || startOn > sp.end)) return undefined;
  if (atDay === sp.start) {
    const from = startOn !== undefined ? daysToDate(startOn) : s.from;
    return [clean({ ...withChange(s, change, from), from, updatedAt: opts.now })];
  }
  const startDay = startOn ?? (changesPattern(s, change) ? atDay : nextInPhase(s, atDay, sp.end === Infinity ? MAX_DAY : sp.end));
  if (startDay === undefined) return undefined;
  const from = daysToDate(startDay);
  const head = clean({ ...s, until: daysToDate(atDay - 1), count: undefined, pause: undefined, updatedAt: opts.now });
  // r13-g24 (G24-E1, R13-G24-B2): a new section never carries the series' note – the first section holds it, a copy would only
  // linger stale in the data, the sync, the export and the backups once the note changes
  const tail = clean({ ...withChange(s, change, from), id: sectionIdFor(s.seriesId, from, taken), from, until: s.until, count: remaining, pause: s.pause, note: undefined, createdAt: opts.now, updatedAt: opts.now });
  return [head, tail];
}

function pauseAt(spans: readonly Span[], sp: Span, atDay: number, remaining: number | undefined, resumeOn: IsoDate | undefined, now: Millis, taken: (id: string) => boolean): Recurrence[] | undefined {
  const s = sp.section;
  if (resumeOn !== undefined && (!isIsoDate(resumeOn) || dayOf(resumeOn) <= atDay)) return undefined;
  const k = spans.indexOf(sp);
  const next = spans[k + 1];
  // a follow-up that would start after the next section: the next one would run during the pause
  if (resumeOn !== undefined && next && next.start <= dayOf(resumeOn)) return undefined;
  const ownEnd = s.until !== undefined ? dayOf(s.until) : MAX_DAY;
  const resumeDay = resumeOn === undefined ? undefined : nextInPhase(s, dayOf(resumeOn), ownEnd);
  // with a resume day but nothing due after it: the series ends inside the pause
  const endsInside = resumeOn !== undefined && resumeDay === undefined;
  if (atDay === sp.start) {
    // nothing to end before the pause: the section starts later; an adjacent section before it ends with the pause
    if (resumeDay === undefined) return undefined;
    const rows: Recurrence[] = [clean({ ...s, from: daysToDate(resumeDay), updatedAt: now })];
    const prev = spans[k - 1];
    if (prev && prev.end === atDay - 1) rows.unshift(clean({ ...prev.section, until: daysToDate(atDay - 1), count: undefined, pause: {}, updatedAt: now }));
    return rows;
  }
  const until = daysToDate(atDay - 1);
  // without a resume day the end before the pause waits in it; a series whose end falls into the pause ends there
  if (resumeDay === undefined) {
    const rest = cleanPause({ restUntil: s.until, restCount: endsInside ? undefined : remaining });
    return [clean({ ...s, until, count: undefined, pause: rest, updatedAt: now })];
  }
  const from = daysToDate(resumeDay);
  const head = clean({ ...s, until, count: undefined, pause: {}, updatedAt: now });
  const tail = clean({ ...s, id: sectionIdFor(s.seriesId, from, taken), from, until: s.until, count: remaining, pause: s.pause, note: undefined, createdAt: now, updatedAt: now });
  return [head, tail];
}

/**
 * Fortsetzen on `on` (W-E8): a paused series goes on from the pattern's next occurrence on or after `on`, with the end it had
 * before the pause (restUntil, restCount); when a follow-up already waits („bis <Datum>“), it starts that early. Undefined when the
 * series is not paused on `on` or nothing would be due any more.
 */
export function resumeSeries(sections: readonly Recurrence[], on: IsoDate, now: Millis): Recurrence[] | undefined {
  if (!isIsoDate(on)) return undefined;
  const spans = spansOf(sections);
  const onDay = dayOf(on);
  if (spanAt(spans, onDay)) return undefined;
  const sp = governingSpan(spans, onDay);
  if (!sp || sp.start > onDay || sp.after !== 'pause') return undefined;
  const next = spans[spans.indexOf(sp) + 1];
  const rest = sp.section.pause ?? {};
  const bound = next ? next.start - 1 : rest.restUntil !== undefined ? dayOf(rest.restUntil) : MAX_DAY;
  // the rhythm of the paused section, counted from its start
  const startDay = nextInPhase(sp.section, onDay, bound);
  if (startDay === undefined) return undefined;
  const from = daysToDate(startDay);
  if (next) return next.start === startDay ? undefined : [clean({ ...next.section, from, updatedAt: now })];
  const taken = (id: string) => sections.some((x) => x.id === id);
  return [clean({ ...sp.section, id: sectionIdFor(sp.section.seriesId, from, taken), from, until: rest.restUntil, count: rest.restCount, pause: undefined, note: undefined, createdAt: now, updatedAt: now })];
}
