// A date as the user types it into the date picker (r13-g25, G25-E3 to G25-E5): only the whole entry counts, nothing is guessed
// (Plan §5.2). Day numbers from isoWeek.ts, never `Date`; `today` comes from the caller. parseDateInput (editor.ts) and
// weekFromInput (itemActions.ts) stay as they are for their old fields (since r13-g28 no field uses weekFromInput any more).

import { addMonthsToDate, datePreview, earliestText, latestText, type PickMode, type PickValue, weekPreview } from './datePick';
import { civilFromDays, dateToDays, daysFromCivil, daysToDate, isoWeekOf, isoWeekday, isoWeeksInYear, weekRange } from './isoWeek';
import type { IsoDate, IsoWeek } from './types';

export interface DateQueryContext {
  today: IsoDate;
  /**
   * Day mode yields `{ date }`, week mode `{ week }` (every date gives its week); r13-g30 „week or day“ a week for an entry that
   * names one („kw 46“, „46“, „nächste woche“, „in 2 wochen“) and a date for everything else.
   */
  mode: PickMode;
  /** Earliest allowed day, inclusive; in week mode a week counts when one of its days is allowed. */
  min?: IsoDate;
  /** Latest allowed day, inclusive. */
  max?: IsoDate;
  /** The field may stay without a date („ohne“, „offen“, empty). */
  allowNone?: boolean;
}

/** `{ empty }`: only blanks and no date allowed – the field shows nothing instead of an error. */
export type DateQueryResult = PickValue | { empty: true } | { error: string };

export const NO_DATE_TEXT = 'Kein Datum erkannt – z. B. 15.11., morgen, Fr oder KW 46.';
export const MONTH_MISSING_TEXT = 'Monat fehlt – z. B. 15.11.';
/** „ohne“ typed where the caller needs a date. */
export const DATE_NEEDED_TEXT = 'Hier braucht es ein Datum – z. B. 15.11., morgen, Fr oder KW 46.';

/** Lower case, umlauts as „ae/oe/ue“ (so both spellings meet), blanks collapsed. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ')
    .trim();
}

const NONE_WORDS = new Set(['ohne', 'offen', 'kein', '–', '—', '-']);

/** Word tables as maps: a plain object would also answer „constructor“ and other inherited keys. */
function mapOf(words: Record<string, number>): ReadonlyMap<string, number> {
  return new Map(Object.entries(words));
}

const MONTH_WORDS = mapOf({
  jaenner: 1,
  januar: 1,
  jaen: 1,
  jan: 1,
  februar: 2,
  feber: 2,
  feb: 2,
  maerz: 3,
  maer: 3,
  mrz: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mai: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nov: 11,
  dezember: 12,
  dez: 12,
});

const WEEKDAY_WORDS = mapOf({
  mo: 1,
  montag: 1,
  di: 2,
  dienstag: 2,
  mi: 3,
  mittwoch: 3,
  do: 4,
  donnerstag: 4,
  fr: 5,
  freitag: 5,
  sa: 6,
  samstag: 6,
  so: 7,
  sonntag: 7,
});

const DAY_WORDS = mapOf({ vorgestern: -2, gestern: -1, heute: 0, morgen: 1, uebermorgen: 2 });

/** Week mode only: „diese woche“ … as weeks from this week. */
const WEEK_WORDS = mapOf({ 'vorige woche': -1, 'diese woche': 0, 'naechste woche': 1, 'uebernaechste woche': 2 });

const COUNT_WORDS = mapOf({ ein: 1, eine: 1, einen: 1, einem: 1, einer: 1 });

const UNIT_RE = /^(tag|tage|tagen|woche|wochen|monat|monate|monaten|jahr|jahre|jahren)$/;

/** Longest month of each month number; 29.2. exists only in leap years (checked once the year is known). */
const MAX_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const ISO_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const NUMERIC_RE = /^(\d{1,2}) ?\. ?(\d{1,2})(?: ?\.(?: ?(\d{4}|\d{2}))?)?$/;
const NAMED_RE = /^(\d{1,2}) ?\.? ?([a-z]+)\.?(?: ?(\d{4}|\d{2}))?$/;
const KW_RE = /^kw\.? ?(\d{1,2})(?:(?: ?\/ ?| )(\d{4}))?$/;
const WEEK_YEAR_RE = /^(\d{1,2}) ?\/ ?(\d{4})$/;
const IN_RE = /^in (\d{1,3}|[a-z]+) ([a-z]+)$/;
const WEEKDAY_RE = /^(?:(naechst(?:e|er|en|es)) )?([a-z]+)\.?$/;

/** Allowed day numbers, both ends included; in week mode widened to whole weeks (a week counts when one of its days does). */
interface Bounds {
  lo: number;
  hi: number;
}

function mondayOfDays(days: number): number {
  return days - (isoWeekday(daysToDate(days)) - 1);
}

/** The result is a week: always in week mode, in „week or day“ for an entry that names a week (r13-g30). */
function weekResult(ctx: DateQueryContext, namesWeek = false): boolean {
  return ctx.mode === 'week' || (namesWeek && ctx.mode === 'weekOrDay');
}

function boundsOf(ctx: DateQueryContext, asWeek: boolean = weekResult(ctx)): Bounds {
  let lo = ctx.min !== undefined ? dateToDays(ctx.min) : -Infinity;
  let hi = ctx.max !== undefined ? dateToDays(ctx.max) : Infinity;
  if (asWeek) {
    if (ctx.min !== undefined) lo = mondayOfDays(lo);
    if (ctx.max !== undefined) hi = mondayOfDays(hi) + 6;
  }
  return { lo, hi };
}

/** The result for a day number: the bound it breaks, or the date (as a week: its week). */
function fromDays(days: number, ctx: DateQueryContext, b: Bounds, asWeek: boolean = weekResult(ctx)): DateQueryResult {
  if (days < b.lo) return { error: earliestText(ctx.min!, asWeek ? 'week' : 'day') };
  if (days > b.hi) return { error: latestText(ctx.max!, asWeek ? 'week' : 'day') };
  const date = daysToDate(days);
  return asWeek ? { week: isoWeekOf(date) } : { date };
}

/**
 * The year of an entry without one (G25-E3): of the years whose day lies inside the bounds, the one nearest to today, on a tie
 * the coming one. `real(year)` is the day where that year has it (29.2., KW 53), `standIn(year)` the day that stands in where it
 * does not (28.2., KW 52) – a year without the day is still chosen and then reported, never skipped to the next one that has it.
 * A year counts as inside when its real day does, or its stand-in does (so a bound the real day breaks is named, not a far year).
 * Years around today and around both bounds are enough – inside the bounds the candidates form one run of years, so the nearest
 * lies next to today or at one of its ends.
 */
function nearestYear(
  real: (year: number) => number | undefined,
  standIn: (year: number) => number,
  todayDays: number,
  ctx: DateQueryContext,
  b: Bounds,
): number | DateQueryResult {
  const anchors = [civilFromDays(todayDays).y];
  if (ctx.min !== undefined) anchors.push(Number(ctx.min.slice(0, 4)));
  if (ctx.max !== undefined) anchors.push(Number(ctx.max.slice(0, 4)));
  const years = [...new Set(anchors.flatMap((a) => [a - 2, a - 1, a, a + 1, a + 2]))].sort((x, y) => x - y);
  const at = (y: number) => real(y) ?? standIn(y);
  const isIn = (days: number | undefined) => days !== undefined && days >= b.lo && days <= b.hi;
  const nearest = (list: number[]) => {
    let best = list[0];
    for (const y of list) if (Math.abs(at(y) - todayDays) <= Math.abs(at(best) - todayDays)) best = y;
    return best;
  };
  const inside = years.filter((y) => isIn(real(y)) || isIn(standIn(y)));
  if (inside.length > 0) return nearest(inside);
  return fromDays(at(nearest(years)), ctx, b);
}

function exists(y: number, m: number, d: number): boolean {
  const back = civilFromDays(daysFromCivil(y, m, d));
  return back.m === m && back.d === d;
}

/** A day and month, with or without year. */
function resolveDay(d: number, m: number, year: number | undefined, ctx: DateQueryContext, todayDays: number): DateQueryResult {
  const b = boundsOf(ctx);
  if (m < 1 || m > 12 || d < 1 || d > MAX_DAYS[m - 1]) return { error: `Den ${d}.${m}.${year ?? ''} gibt es nicht.` };
  let y = year;
  if (y === undefined) {
    // 29.2. counts as itself in leap years and as the 28th in the others while the year is chosen (R13-G25-B1); whether the
    // chosen year has it is checked below
    const proxy = Math.min(d, m === 2 ? 28 : d);
    const chosen = nearestYear(
      (yy) => (exists(yy, m, d) ? daysFromCivil(yy, m, d) : undefined),
      (yy) => daysFromCivil(yy, m, proxy),
      todayDays,
      ctx,
      b,
    );
    if (typeof chosen !== 'number') return chosen;
    y = chosen;
  }
  if (!exists(y, m, d)) return { error: `Den ${d}.${m}.${y} gibt es nicht.` };
  return fromDays(daysFromCivil(y, m, d), ctx, b);
}

function weekId(year: number, n: number): IsoWeek {
  return `${String(year).padStart(4, '0')}-W${n < 10 ? `0${n}` : n}`;
}

function weekMondayDays(week: IsoWeek): number {
  return dateToDays(weekRange(week).monday);
}

/** A calendar week, with or without year: day mode its Monday, week mode (and „week or day“, r13-g30) the week. */
function resolveWeek(n: number, year: number | undefined, ctx: DateQueryContext, todayDays: number): DateQueryResult {
  const asWeek = weekResult(ctx, true);
  // the year is chosen and the bounds named as for the result: a week's bounds in week words
  const as: DateQueryContext = asWeek ? { ...ctx, mode: 'week' } : ctx;
  const b = boundsOf(as);
  let y = year;
  if (y === undefined) {
    // KW 53 counts as itself in years that have it and as KW 52 in the others while the year is chosen (R13-G25-B1); whether
    // the chosen year has it is checked below
    const proxy = Math.min(Math.max(n, 1), 52);
    const chosen = nearestYear(
      (yy) => (n >= 1 && n <= isoWeeksInYear(yy) ? weekMondayDays(weekId(yy, n)) : undefined),
      (yy) => weekMondayDays(weekId(yy, proxy)),
      todayDays,
      as,
      b,
    );
    if (typeof chosen !== 'number') return chosen;
    y = chosen;
  }
  const last = isoWeeksInYear(y);
  if (n < 1 || n > last) return { error: `${y} hat die Kalenderwochen 1 bis ${last}.` };
  return fromDays(weekMondayDays(weekId(y, n)), as, b);
}

function fullYear(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  return text.length === 2 ? 2000 + Number(text) : Number(text);
}

/**
 * The typed entry of a date field (G25-E4): a date („28.10.2026“, „28.10.“, „2026-10-28“, „28. Okt“), relative („morgen“,
 * „in 3 Tagen“, „in 1 Monat“), a weekday („fr“ from today on, „nächster fr“ from tomorrow on), a calendar week („kw 46“,
 * „46/2027“; day mode: its Monday), in week mode also „46“, „diese woche“, „nächste woche“; „ohne“/„offen“/„kein“/„–“ or empty
 * where `allowNone`. A missing year follows G25-E3 inside `min`/`max`. Everything else is an error with an example (G25-E5).
 * r13-g30: in „week or day“ the week entries of week mode (and „in 2 wochen“) give the week, all others their day.
 */
export function parseDateQuery(text: string, ctx: DateQueryContext): DateQueryResult {
  const s = normalize(text);
  const today = dateToDays(ctx.today);
  if (s === '') return ctx.allowNone ? { none: true } : { empty: true };
  if (NONE_WORDS.has(s)) return ctx.allowNone ? { none: true } : { error: DATE_NEEDED_TEXT };

  const dayWord = DAY_WORDS.get(s);
  if (dayWord !== undefined) return fromDays(today + dayWord, ctx, boundsOf(ctx));
  const weekWord = ctx.mode !== 'day' ? WEEK_WORDS.get(s) : undefined;
  const asWeek = weekResult(ctx, true);
  if (weekWord !== undefined) return fromDays(mondayOfDays(today) + weekWord * 7, ctx, boundsOf(ctx, asWeek), asWeek);

  const inN = IN_RE.exec(s);
  const count = inN && UNIT_RE.test(inN[2]) ? (/^\d+$/.test(inN[1]) ? Number(inN[1]) : COUNT_WORDS.get(inN[1])) : undefined;
  if (inN && count !== undefined) {
    const unit = inN[2];
    if (unit.startsWith('tag')) return fromDays(today + count, ctx, boundsOf(ctx));
    // „in 2 wochen“ names a week in „week or day“, as its quick choice does (r13-g30)
    if (unit.startsWith('woche')) return fromDays(today + count * 7, ctx, boundsOf(ctx, asWeek), asWeek);
    const months = unit.startsWith('monat') ? count : count * 12;
    return fromDays(dateToDays(addMonthsToDate(ctx.today, months)), ctx, boundsOf(ctx));
  }

  const wd = WEEKDAY_RE.exec(s);
  const weekday = wd ? WEEKDAY_WORDS.get(wd[2]) : undefined;
  if (wd && weekday !== undefined) {
    const from = today + (wd[1] !== undefined ? 1 : 0);
    return fromDays(from + ((weekday - isoWeekday(daysToDate(from)) + 7) % 7), ctx, boundsOf(ctx));
  }

  const kw = KW_RE.exec(s) ?? WEEK_YEAR_RE.exec(s);
  if (kw) return resolveWeek(Number(kw[1]), kw[2] !== undefined ? Number(kw[2]) : undefined, ctx, today);
  if (/^\d{1,2}$/.test(s) && ctx.mode !== 'day') return resolveWeek(Number(s), undefined, ctx, today);
  const bare = /^(\d{1,2})\.?$/.exec(s);
  if (bare) return { error: Number(bare[1]) >= 1 && Number(bare[1]) <= 31 ? MONTH_MISSING_TEXT : NO_DATE_TEXT };

  const iso = ISO_RE.exec(s);
  if (iso) return resolveDay(Number(iso[3]), Number(iso[2]), Number(iso[1]), ctx, today);
  const num = NUMERIC_RE.exec(s);
  if (num) return resolveDay(Number(num[1]), Number(num[2]), fullYear(num[3]), ctx, today);
  const named = NAMED_RE.exec(s);
  const month = named ? MONTH_WORDS.get(named[2]) : undefined;
  if (named && month !== undefined) return resolveDay(Number(named[1]), month, fullYear(named[3]), ctx, today);

  return { error: NO_DATE_TEXT };
}

// --- the picker's text field (r13-g27, G27-E2) ----------------------------------------------------------------------------

export interface TypedContext extends DateQueryContext {
  /** What the field showed when the window opened (the value as „9.10.2026“, or empty): unchanged, there is nothing to show. */
  initial: string;
  /** Start of a span (the end field): an end never lies before it, so it counts as the earliest day of a typed year (G25-E3). */
  rangeFrom?: IsoDate;
  /** The caller's reason a day cannot be picked (the end's „vor Beginn“). */
  disabled?: (date: IsoDate) => string | undefined;
  /** r13-g28: the caller's reason a week cannot be picked (week mode). */
  disabledWeek?: (week: IsoWeek) => string | undefined;
  /** The words of „no date“ where `allowNone` (default „Ohne Datum“). */
  noneLabel?: string;
}

/**
 * The preview line under the text field: `unchanged` (as opened – blank), `empty` (only blanks where a date is needed – blank, no
 * error), `pick` (what Enter takes, with its words: „Mittwoch, 28. Oktober 2026 · KW 44“) or `error` (the reason, nothing taken).
 */
export type TypedPreview = { kind: 'unchanged' } | { kind: 'empty' } | { kind: 'pick'; value: PickValue; text: string } | { kind: 'error'; text: string };

/** Lower-case the first letter of a reason („vor Beginn“ stays, „Schon ausgelassen.“ reads on after the dash). */
function reasonText(reason: string): string {
  const r = reason.trim().replace(/\.$/, '');
  return `Nicht wählbar – ${r.charAt(0).toLowerCase()}${r.slice(1)}.`;
}

/**
 * The typed text of the picker's field as its preview (G27-E2): parsed as a whole (parseDateQuery, nothing guessed), the span's
 * start as the earliest day, a day the caller does not allow is an error with its reason. Pure, deterministic.
 */
export function typedPreview(text: string, ctx: TypedContext): TypedPreview {
  if (text.trim() === ctx.initial.trim()) return { kind: 'unchanged' };
  const min = ctx.rangeFrom !== undefined && (ctx.min === undefined || ctx.rangeFrom > ctx.min) ? ctx.rangeFrom : ctx.min;
  const r = parseDateQuery(text, { today: ctx.today, mode: ctx.mode, min, max: ctx.max, allowNone: ctx.allowNone });
  if ('empty' in r) return { kind: 'empty' };
  if ('error' in r) return { kind: 'error', text: r.error };
  if ('none' in r) return { kind: 'pick', value: r, text: ctx.noneLabel ?? 'Ohne Datum' };
  if ('week' in r) {
    const blocked = ctx.disabledWeek?.(r.week);
    return blocked !== undefined ? { kind: 'error', text: reasonText(blocked) } : { kind: 'pick', value: r, text: weekPreview(r.week) };
  }
  const reason = ctx.disabled?.(r.date);
  if (reason !== undefined) return { kind: 'error', text: reasonText(reason) };
  return { kind: 'pick', value: r, text: datePreview(r.date) };
}
