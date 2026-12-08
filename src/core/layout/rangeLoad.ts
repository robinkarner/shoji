// How full a time range is on a day (r13-kd7, Auftrag runde13-los-m Paket KD7 requirement 6; KV-09, KD-E8 A; Robin N112 „Ja,
// wahlweise, mit Füllstand (Empfehlung)“): the planned minutes of a section – a clock time counts the part of it that lies in
// the range (an appointment 11:00–13:00 gives the morning 8–12 one hour), an item of the range without a clock time its estimate
// (duration.ts) – and how many of its items have no duration (items without an estimate, routine days: they carry none). One
// source for the section's line and text (DayColumn SectionLoad), the detail card's „Wann“ („Nachmittag · 2 h 30 von 4 h geplant“)
// and the section's assistive label. Nothing planned = nothing shown (a calendar without durations stays as it was).
// Pure TypeScript, deterministic; per section and data state, never per frame.

import { durationAmount, durationOf } from '../domain/duration';
import { minutesOf } from '../domain/isoWeek';
import type { Item } from '../domain/types';
import type { SectionItem } from './rangeSections';
import type { SectionLayout } from './timeRangeLayout';

/** What the load needs of an item (a routine day has no `durationMin`: without a clock time it counts as „ohne Dauer“). */
export type LoadItem = Pick<SectionItem, 'start' | 'end' | 'timeRangeId'> & Pick<Item, 'durationMin'>;

/** A section's load on one day. */
export interface RangeLoad {
  /** Planned minutes in the range. */
  plannedMin: number;
  /** The range's length in minutes. */
  capacityMin: number;
  /** Items of the range without a duration. */
  withoutDuration: number;
  /** The line's fill, 0 to 1 (full above 100 %). */
  fill: number;
  /** Minutes planned beyond the range's length, 0 when it fits. */
  overMin: number;
}

type Range = Pick<SectionLayout, 'id' | 'fromMin' | 'toMin'>;

/** The load of every section (in the order of `sections`) from a day's items. */
export function rangeLoads(items: readonly LoadItem[], sections: readonly Range[]): RangeLoad[] {
  const planned = sections.map(() => 0);
  const without = sections.map(() => 0);
  for (const it of items) {
    if (it.start && it.end) {
      // a clock time counts where it lies, in every range it touches
      const a = minutesOf(it.start);
      const b = minutesOf(it.end);
      sections.forEach((s, i) => {
        planned[i] += Math.max(0, Math.min(b, s.toMin) - Math.max(a, s.fromMin));
      });
      continue;
    }
    const index = it.timeRangeId ? sections.findIndex((s) => s.id === it.timeRangeId) : -1;
    if (index < 0) continue;
    const d = durationOf(it);
    if (d === undefined) without[index] += 1;
    else planned[index] += d;
  }
  return sections.map((s, i) => loadOf(planned[i], s.toMin - s.fromMin, without[i]));
}

/** One load from its numbers. */
export function loadOf(plannedMin: number, capacityMin: number, withoutDuration = 0): RangeLoad {
  const cap = Math.max(0, capacityMin);
  const fill = cap > 0 ? Math.min(1, Math.max(0, plannedMin / cap)) : plannedMin > 0 ? 1 : 0;
  return { plannedMin, capacityMin: cap, withoutDuration, fill, overMin: Math.max(0, plannedMin - cap) };
}

/** Whether the section shows its load (line and text): only where something is planned. */
export function loadShown(load: RangeLoad | undefined): load is RangeLoad {
  return !!load && load.plannedMin > 0;
}

/** The parts of the section's text, most important first where room is short: the amount, the excess and the count without one. */
export interface LoadParts {
  /** „2 h 30 / 4 h“. */
  amount: string;
  /** „+30 min“ above 100 % (in a strong neutral tone, never the accent), else ''. */
  over: string;
  /** „· 2 ohne Dauer“, else ''. */
  without: string;
}

export function loadParts(load: RangeLoad): LoadParts {
  return {
    amount: `${durationAmount(load.plannedMin)} / ${durationAmount(load.capacityMin)}`,
    over: load.overMin > 0 ? `+${durationAmount(load.overMin)}` : '',
    without: load.withoutDuration > 0 ? `· ${load.withoutDuration} ohne Dauer` : '',
  };
}

/** The parts as one text: „2 h 30 / 4 h“, „4 h 30 / 4 h +30 min“, „2 h / 4 h · 2 ohne Dauer“. */
export function partsText(q: LoadParts): string {
  return [q.amount, q.over, q.without].filter((t) => t).join(' ');
}

/**
 * The parts that fit into `room` px (`width` measures a text), the most important first: all; without the count; the excess alone
 * (above 100 %) – else none (the line still shows). KD7-E1: the text never asks for room it does not find.
 */
export function fittingParts(p: LoadParts, room: number, width: (text: string) => number): LoadParts | null {
  const tries: LoadParts[] = [p, { ...p, without: '' }, ...(p.over ? [{ amount: '', over: p.over, without: '' }] : [])];
  for (const q of tries) if (width(partsText(q)) <= room) return q;
  return null;
}

/** The card's and the assistive words: „2 h 30 von 4 h geplant“ (with the count without a duration where `spoken`). */
export function loadSentence(load: RangeLoad, spoken = false): string {
  const base = `${durationAmount(load.plannedMin)} von ${durationAmount(load.capacityMin)} geplant`;
  const over = spoken && load.overMin > 0 ? `, ${durationAmount(load.overMin)} zu viel` : '';
  const without = spoken && load.withoutDuration > 0 ? `, ${load.withoutDuration} ohne Dauer` : '';
  return `${base}${over}${without}`;
}
