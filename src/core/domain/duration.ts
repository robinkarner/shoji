// The duration of an item (r13-kd7, Auftrag runde13-los-m Paket KD7 requirements 1, 2 and 4; KV-09, KV-10 rows 3 to 5; Robin
// N098 „und auch mit zeitbreichen dauer besser integrieren auch visuell“, N112 „Ja, wahlweise, mit Füllstand (Empfehlung)“):
// - durationOf: a clock time says its duration (end − start); without one the estimate `Item.durationMin` (r13-g17) – an estimate
//   next to a clock time is passed over (it may stay stored there, types.ts).
// - keptDuration: what a move that leaves the clock time writes – the duration the clock time had, so it survives every change of
//   stage (Ablage, Ganztägig, Bereich, Uhrzeit; KV-10 rows 3 to 5); dragDuration: how long a block is that lands in the hour grid.
// - the words: „~45 min“, „~1 h“, „~1 h 30“ at the item (the tilde tells the estimate from a fixed time „09:00–10:00“), the
//   choices of the chip „Dauer“ (KD7-E2) and what a typed duration means („90“, „1:30“, „1 h 30“, „1,5 h“).
// Not placement.ts durationMin, which reads only a clock time. Pure TypeScript, deterministic.

import { hhmmOf, minutesOf } from './isoWeek';
import { ITEM_DURATION } from './limits';
import type { Item } from './types';
import { MIN_DURATION_MIN } from './validate';

/** The last minute of a day: a clock time ends at 23:59 at the latest (Plan §5.2). */
const DAY_LAST_MIN = 23 * 60 + 59;

/** The chip „Dauer“ offers these (KD7-E2), with „ohne“ in front and „eigene“ after them. */
export const DURATION_CHOICES: readonly number[] = [15, 30, 45, 60, 90, 120];

type Timed = Pick<Item, 'start' | 'end' | 'durationMin'>;

/** Whether the item has a clock time (Stufe 3). */
function clockSpan(item: Pick<Item, 'start' | 'end'>): number | undefined {
  if (!item.start || !item.end) return undefined;
  const span = minutesOf(item.end) - minutesOf(item.start);
  return span > 0 ? span : undefined;
}

/** A stored estimate that the item may carry (a whole number of minutes in ITEM_DURATION), else undefined. */
function estimateOf(item: Pick<Item, 'durationMin'>): number | undefined {
  const d = item.durationMin;
  return typeof d === 'number' && Number.isInteger(d) && d >= ITEM_DURATION.min && d <= ITEM_DURATION.max ? d : undefined;
}

/** The item's duration in minutes: with a clock time end − start, else its estimate; undefined = none. */
export function durationOf(item: Timed): number | undefined {
  if (item.start && item.end) return clockSpan(item);
  return estimateOf(item);
}

/** The estimate the item shows („~1 h“): only without a clock time (a clock time shows itself). */
export function estimateShown(item: Timed): number | undefined {
  return item.start && item.end ? undefined : estimateOf(item);
}

/** How long the item stands in the hour grid when it lands there: its duration, else `defaultMin` – at least 15 min. */
export function dragDuration(item: Timed, defaultMin: number): number {
  return Math.max(MIN_DURATION_MIN, Math.round(durationOf(item) ?? defaultMin));
}

/**
 * The fields a move that leaves the clock time adds (placeAllDay, placeInTimeRange, unplace, a drop below a column's compartments):
 * the clock time's duration as the estimate – it never gets lost on a change of stage (KV-10 rows 3 to 5). Nothing without a clock
 * time (its estimate stays as it is).
 */
export function keptDuration(item: Pick<Item, 'start' | 'end'>): Pick<Item, 'durationMin'> | Record<string, never> {
  const span = clockSpan(item);
  if (span === undefined) return {};
  return { durationMin: Math.max(ITEM_DURATION.min, Math.min(ITEM_DURATION.max, span)) };
}

/** „2 h 30“, „4 h“, „45 min“, „1 h 05“ – an amount of minutes (the time ranges' axis says it so, timeRangeLayout durationText). */
export function durationAmount(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} h` : `${h} h ${String(rest).padStart(2, '0')}`;
}

/**
 * An amount of minutes in words for assistive technology (r14-dz, Paket DZ requirement 3 „Dauer, 45 Minuten“): „45 Minuten“,
 * „1 Stunde“, „2 Stunden“, „1 Stunde 30 Minuten“, „1 Minute“.
 */
export function durationSpoken(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const mins = `${rest} ${rest === 1 ? 'Minute' : 'Minuten'}`;
  if (h === 0) return mins;
  const hours = `${h} ${h === 1 ? 'Stunde' : 'Stunden'}`;
  return rest === 0 ? hours : `${hours} ${mins}`;
}

/** The estimate at the item: „~45 min“, „~1 h“, „~1 h 30“ (the tilde: an estimate, never a fixed time). */
export function estimateLabel(minutes: number): string {
  return `~${durationAmount(minutes)}`;
}

/**
 * The estimate for assistive technology, as a part of a label: „, Dauer etwa 1 h 30“ (a screen reader would read the tilde as a
 * word); '' without one.
 */
export function estimateSpoken(item: Timed): string {
  const d = estimateShown(item);
  return d === undefined ? '' : `, Dauer etwa ${durationAmount(d)}`;
}

/** The estimate shown at the item, or '' (no estimate, or a clock time). */
export function estimateText(item: Timed): string {
  const d = estimateShown(item);
  return d === undefined ? '' : estimateLabel(d);
}

/** A typed duration: minutes, „empty“ (no duration), or the message to show (KD7-E2; Plan §5.2: nothing is bent silently). */
export type DurationInput = { minutes: number } | { empty: true } | { error: string };

const DURATION_HINT = 'Dauer wie 90, 1:30, 1 h 30 oder 1,5 h eingeben.';

/**
 * What a typed duration means (KD7-E2): „90“ and „90 min“ are minutes, „1:30“ hours and minutes, „1 h 30“, „1h30“ and „2 h“ hours
 * (and minutes), „1,5 h“ and „1.5 Std“ hours with a fraction. Empty = no duration. A value outside 5 min to 23 h 59 is named, not
 * cut.
 */
export function parseDuration(text: string): DurationInput {
  const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (t === '') return { empty: true };
  let minutes: number | undefined;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d{1,4})\s?(?:m|min|minuten)?$/))) minutes = Number(m[1]);
  else if ((m = t.match(/^(\d{1,2}):([0-5]\d)$/))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = t.match(/^(\d{1,2})\s?(?:h|std|stunden?)\s?(?:([0-5]?\d)\s?(?:m|min|minuten)?)?$/))) minutes = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  else if ((m = t.match(/^(\d{1,2})[,.](\d{1,2})\s?(?:h|std|stunden?)$/))) minutes = Math.round(Number(`${m[1]}.${m[2]}`) * 60);
  if (minutes === undefined) return { error: DURATION_HINT };
  if (minutes < ITEM_DURATION.min || minutes > ITEM_DURATION.max) return { error: `Eine Dauer liegt zwischen ${ITEM_DURATION.min} min und 23 h 59.` };
  return { minutes };
}

/** A change of the duration and the label of its undo entry. */
export interface DurationPlan {
  label: string;
  patch: Partial<Item>;
}

/**
 * Setting the duration (the chip „Dauer“ of the card and the details' „Zeit“, KD-E8 A): an item with a clock time changes its end
 * (the start stays; not past 23:59 – then nothing, Plan §5.2), one without sets or clears its estimate. `minutes` undefined = no
 * duration (only an estimate can go). undefined = nothing changes, or not possible.
 */
export function durationPlan(item: Pick<Item, 'start' | 'end' | 'durationMin'>, minutes: number | undefined): DurationPlan | undefined {
  if (item.start && item.end) {
    if (minutes === undefined) return undefined;
    const start = minutesOf(item.start);
    // Keine stille Kappung (Plan §5.2, R13-KD7-B2): below the shortest appointment nothing changes (durationProblem names why)
    const d = Math.round(minutes);
    if (d < MIN_DURATION_MIN) return undefined;
    const end = start + d;
    if (end > DAY_LAST_MIN || hhmmOf(end) === item.end) return undefined;
    return { label: 'Dauer geändert', patch: { end: hhmmOf(end) } };
  }
  if (minutes === undefined) return item.durationMin === undefined ? undefined : { label: 'Dauer entfernt', patch: { durationMin: undefined } };
  const d = Math.round(minutes);
  if (d < ITEM_DURATION.min || d > ITEM_DURATION.max || d === item.durationMin) return undefined;
  return { label: 'Dauer gesetzt', patch: { durationMin: d } };
}

/**
 * Whether a duration of `minutes` fits after the item's start (an item with a clock time: at least MIN_DURATION_MIN, the end
 * stays ≤ 23:59).
 */
export function durationFits(item: Pick<Item, 'start' | 'end'>, minutes: number): boolean {
  return durationProblem(item, minutes) === undefined;
}

/**
 * Why a duration of `minutes` cannot be set (the words under the field „eigene“), undefined when it can – never bent to fit
 * (Plan §5.2, R13-KD7-B2: an appointment of 10 min stays a message, it is not lifted to 15).
 */
export function durationProblem(item: Pick<Item, 'start' | 'end'>, minutes: number): string | undefined {
  if (!item.start || !item.end) return minutes >= ITEM_DURATION.min && minutes <= ITEM_DURATION.max ? undefined : `Eine Dauer liegt zwischen ${ITEM_DURATION.min} min und 23 h 59.`;
  if (minutes < MIN_DURATION_MIN) return `Ein Termin dauert mindestens ${MIN_DURATION_MIN} Minuten.`;
  return minutesOf(item.start) + minutes <= DAY_LAST_MIN ? undefined : 'Ein Termin endet spätestens um 23:59.';
}
