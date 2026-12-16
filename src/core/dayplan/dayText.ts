// The words of the day plan (r14-tp1, Paket TP1 requirement 1, TP-E6, TP-E5): a free span, a range's load, progress, day close.
// Amounts are written as everywhere in the app (durationAmount: „45 min“, „2 h“, „1 h 15“); the day's title is dayLongLabel
// („Mittwoch, 9. Dezember“) and the short weekday weekdayLabel – the prototype's own lists (spanText, a second month list with
// „Januar“, weekdayShort) are gone. Pure TypeScript, deterministic.

import { durationAmount } from '../domain/duration';
import type { IsoDate } from '../domain/types';
import { loadSentence, type RangeLoad } from '../layout/rangeLoad';
import { MIN_GAP_MIN } from './dayEntry';
import type { DayProgress } from './dayParts';
import type { GapRow } from './timeline';

/** The number of the day in its month (the week strip). */
export function dayNumber(date: IsoDate): number {
  return Number(date.slice(8, 10));
}

/**
 * The text of a free span (TP-E6): „frei · 2 h“; with estimates „frei · 2 h, dazu ~2 h für Aufgaben ohne Uhrzeit“; less than
 * 15 minutes left beside them „für Aufgaben ohne Uhrzeit · ~2 h“; a span before now (or of a past day) has none.
 */
export function gapText(gap: Pick<GapRow, 'past' | 'taken' | 'free'>): string {
  if (gap.past) return '';
  if (gap.taken === 0) return `frei · ${durationAmount(gap.free)}`;
  if (gap.free < MIN_GAP_MIN) return `für Aufgaben ohne Uhrzeit · ~${durationAmount(gap.taken)}`;
  return `frei · ${durationAmount(gap.free)}, dazu ~${durationAmount(gap.taken)} für Aufgaben ohne Uhrzeit`;
}

/**
 * The text of a range (TP-E6, the calendar's numbers): too full „zu viel: 5 h in 4 h“, else the calendar's sentence „2 h 30 von
 * 4 h geplant“ (`spoken`: with the count without a duration); nothing planned = '' (as the calendar shows nothing then, loadShown).
 */
export function rangeText(load: RangeLoad, spoken = false): string {
  if (load.plannedMin <= 0) return '';
  if (load.overMin > 0) {
    const base = `zu viel: ${durationAmount(load.plannedMin)} in ${durationAmount(load.capacityMin)}`;
    return spoken && load.withoutDuration > 0 ? `${base}, ${load.withoutDuration} ohne Dauer` : base;
  }
  return loadSentence(load, spoken);
}

/** „3 von 7 geschafft“ (the day close's head, TP-E5). */
export function progressCount(p: Pick<DayProgress, 'done' | 'total'>): string {
  return `${p.done} von ${p.total} geschafft`;
}

/** „1 h 30 von 4 h geschafft“, before anything is done „4 h geplant“; nothing planned ''. */
export function progressTime(p: Pick<DayProgress, 'doneMin' | 'plannedMin'>): string {
  if (p.plannedMin <= 0) return '';
  return p.doneMin > 0 ? `${durationAmount(p.doneMin)} von ${durationAmount(p.plannedMin)} geschafft` : `${durationAmount(p.plannedMin)} geplant`;
}

/** The day close's button: „Rest auf morgen (3)“. */
export function restLabel(count: number): string {
  return `Rest auf morgen (${count})`;
}
