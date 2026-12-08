// What is up now in the day plan (r14-tp1, Paket TP1 requirement 1, TP-E7; Robin N177 „auf den aktuellen Tag, auf die Routinen,
// Tagesroutinen“): on today exactly one element is highlighted, with at most three actions. Order: a running open task or routine
// day (the one begun last); else a running appointment (no „Erledigt“: prototype bug 3); else the first open item without a clock
// time in the current range, in the shown order – a task or a routine day, no appointment („jetzt dran“); else the next open task
// or routine day with a clock time („als Nächstes · in 25 min“). Taken from the prototype's spotOf (Zweig varianten/tagesplan,
// 5399ce25, DayPlanA2.tsx) and corrected: the running one is the last begun (not the first row), appointments get no check, routine
// days count as „jetzt dran“. Pure TypeScript, deterministic.

import { durationAmount, estimateShown } from '../domain/duration';
import type { Id, TimeRange } from '../domain/types';
import { beginPlan, pausePlan } from './dayActions';
import type { DayClock, DayEntry } from './dayEntry';
import type { DayParts } from './dayParts';
import { type DayRow, type ItemRow, rangeAt } from './timeline';

/** run = a task or routine day runs; event = an appointment runs; now = „jetzt dran“; next = „als Nächstes“. */
export type SpotKind = 'run' | 'event' | 'now' | 'next';

/** What the highlighted element offers (TP-E8): at most three, in this order. */
export type DayAction = 'begin' | 'pause' | 'done';

export interface Spot {
  id: Id;
  entry: DayEntry;
  kind: SpotKind;
  /** The line under it: „läuft · noch 25 min“, „jetzt dran · Vormittag · ~30 min“, „als Nächstes · in 25 min“. */
  text: string;
  /** While it runs: minutes left and the part done (0–1). */
  run?: { left: number; share: number };
  actions: DayAction[];
}

/** The highlighted element of the day, or undefined (not today, nothing open). */
export function spotOf(rows: readonly DayRow[], parts: Pick<DayParts, 'ranged'>, ranges: readonly TimeRange[], clock: DayClock): Spot | undefined {
  const now = clock.now;
  if (now === undefined) return undefined;
  const items = rows.filter((r): r is ItemRow => r.kind === 'item');
  let running: ItemRow | undefined;
  let appointment: ItemRow | undefined;
  for (const r of items) {
    if (!r.run || r.entry.done) continue;
    if (r.entry.event) appointment ??= r;
    else if (!running || (r.start ?? 0) >= (running.start ?? 0)) running = r;
  }
  const hit = running ?? appointment;
  if (hit?.run) return spot(hit.entry, hit.entry.event ? 'event' : 'run', runText(hit.run.left), clock, hit.run);
  const range = rangeAt(ranges, now);
  const first = range ? parts.ranged.find((e) => e.timeRangeId === range.id && !e.done && !e.event) : undefined;
  if (first && range) return spot(first, 'now', nowText(range.name, estimateShown(first)), clock);
  let next: ItemRow | undefined;
  for (const r of items) {
    if (r.start === undefined || r.start <= now || r.entry.done || r.entry.event) continue;
    if (!next || r.start < (next.start ?? 0)) next = r;
  }
  if (next?.start !== undefined) return spot(next.entry, 'next', nextText(next.start - now), clock);
  return undefined;
}

function spot(entry: DayEntry, kind: SpotKind, text: string, clock: DayClock, run?: { left: number; share: number }): Spot {
  const s: Spot = { id: entry.id, entry, kind, text, actions: actionsOf(entry, kind, clock) };
  if (run) s.run = run;
  return s;
}

/**
 * The actions of a highlighted element (TP-E8): an appointment none (prototype bug 3: a running one got „Erledigt“); a running task
 * „Erledigt“ and „Pause“; a task that waits „Beginnen“ (not from 23:40) and „Erledigt“; a routine day only „Erledigt“ (it keeps
 * the time of its rule).
 */
export function actionsOf(entry: DayEntry, kind: SpotKind, clock: DayClock): DayAction[] {
  if (entry.event || entry.done) return [];
  if (!entry.item) return ['done'];
  if (kind === 'run') return pausePlan(entry.item, clock, []) ? ['done', 'pause'] : ['done'];
  return beginPlan(entry.item, clock) ? ['begin', 'done'] : ['done'];
}

/** „läuft · noch 25 min“. */
export function runText(left: number): string {
  return `läuft · noch ${durationAmount(left)}`;
}

/** „jetzt dran · Vormittag · ~30 min“ (the estimate only where there is one). */
export function nowText(rangeName: string, estimate: number | undefined): string {
  return `jetzt dran · ${rangeName}${estimate !== undefined ? ` · ~${durationAmount(estimate)}` : ''}`;
}

/** „als Nächstes · in 25 min“. */
export function nextText(minutes: number): string {
  return `als Nächstes · in ${durationAmount(minutes)}`;
}
