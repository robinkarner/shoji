// Streak, record, rate and goal of a series (W1 requirement 3 c; W-E4 „bricht, aber nachsichtig“, Robin N071 question 9; W-E5,
// Robin N070 question 7; r13-u5w1). Computed from sections, day entries and week items, never stored (G2 no. 3): a check added
// later (Nachtragen) counts like one on time. Only a missed due occurrence breaks the streak; today and the running week while
// open, skipped days, pauses, days not due and a wholly skipped or paused week never do; a partly skipped or paused week counts
// when the rest is done and otherwise does not break. Pure TypeScript, deterministic.

import { daysToDate } from '../domain/isoWeek';
import type { IsoDate, Recurrence, RecurrenceDay } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, type SeriesIndex } from './days';
import type { SeriesItem } from './ids';
import { dayOf, governingSpan, mondayOfDay, spanAt, type StreakUnit, streakUnitOf } from './pattern';

/** Days of the rate for day patterns, weeks for week patterns, occurrences for monthly and yearly (W-E4). */
export const RATE_DAYS = 30;
export const RATE_WEEKS = 12;
export const RATE_OCCURRENCES = 12;

export interface GoalState {
  done: number;
  target: number;
  reached: boolean;
  /** Day of the occurrence that reached the target (`atGoal: 'end'` ends the series there, W4). */
  reachedOn?: IsoDate;
  /** The date passed without reaching it („18/30 · vorbei“). */
  expired: boolean;
}

export interface SeriesStats {
  /** Unit of the section running today (W-E4). */
  unit: StreakUnit;
  streak: number;
  /** Longest streak ever. */
  best: number;
  /** Done of due occurrences in the window, without skipped and paused ones and without today while open. */
  rate: { done: number; due: number };
  /** Only with „Als Routine zählen“ and a goal (W-E5). */
  goal?: GoalState;
}

/** Status of one counting unit: done, missed (breaks), neutral (never breaks, never counts), pending (today or later). */
export type UnitStatus = 'done' | 'missed' | 'neutral' | 'pending';

export interface StreakUnitState {
  /** Day number that orders the units: the original date, a week's Sunday. */
  pos: number;
  kind: StreakUnit;
  status: UnitStatus;
}

function singleStatus(r: Resolved, today: number): UnitStatus {
  if (r.done) return 'done';
  if (r.skipped) return 'neutral';
  return r.deadline >= today ? 'pending' : 'missed';
}

function weekStatus(list: readonly Resolved[], idx: SeriesIndex, sunday: number, today: number): UnitStatus {
  const open = list.filter((r) => !r.skipped);
  if (open.length === 0) return 'neutral';
  if (open.every((r) => r.done)) return 'done';
  if (sunday >= today || open.some((r) => !r.done && r.deadline >= today)) return 'pending';
  const monday = sunday - 6;
  const paused = idx.gaps.some((g) => g.from <= sunday && g.to >= monday);
  const shortWeek = list.some((r) => r.target !== undefined && r.occ.last - r.occ.first < 6);
  return list.some((r) => r.skipped) || paused || shortWeek ? 'neutral' : 'missed';
}

/** The counting units of a series up to today (a week unit up to the running week), in order. */
export function streakUnits(idx: SeriesIndex, today: number): StreakUnitState[] {
  if (idx.spans.length === 0) return [];
  const sunday = mondayOfDay(today) + 6;
  const all = resolvedIn(idx, idx.spans[0].start, sunday).filter((r) => !r.event);
  const units: StreakUnitState[] = [];
  const weeks = new Map<string, Resolved[]>();
  for (const r of all) {
    const kind = streakUnitOf(r.occ.section);
    if (kind === 'week') {
      const list = weeks.get(r.occ.week);
      if (list) list.push(r);
      else weeks.set(r.occ.week, [r]);
      continue;
    }
    if (r.occ.first > today) continue;
    units.push({ pos: r.occ.first, kind, status: singleStatus(r, today) });
  }
  for (const list of weeks.values()) {
    const weekSunday = mondayOfDay(list[0].occ.last) + 6;
    units.push({ pos: weekSunday, kind: 'week', status: weekStatus(list, idx, weekSunday, today) });
  }
  return units.sort((a, b) => a.pos - b.pos);
}

/** The streak and the record of a list of units. */
export function streakOf(units: readonly StreakUnitState[]): { streak: number; best: number } {
  let streak = 0;
  for (let k = units.length - 1; k >= 0; k--) {
    const s = units[k].status;
    if (s === 'missed') break;
    if (s === 'done') streak++;
  }
  let best = 0;
  let run = 0;
  for (const u of units) {
    if (u.status === 'missed') run = 0;
    else if (u.status === 'done') best = Math.max(best, ++run);
  }
  return { streak, best };
}

function rateOf(units: readonly StreakUnitState[], unit: StreakUnit, today: number): { done: number; due: number } {
  const decided = units.filter((u) => u.status === 'done' || u.status === 'missed');
  let picked: StreakUnitState[];
  if (unit === 'day') picked = decided.filter((u) => u.pos > today - RATE_DAYS && u.pos <= today);
  else if (unit === 'week') {
    const sunday = mondayOfDay(today) + 6;
    picked = decided.filter((u) => u.pos > sunday - 7 * RATE_WEEKS && u.pos <= sunday);
  } else picked = decided.slice(-RATE_OCCURRENCES);
  const done = picked.filter((u) => u.status === 'done').length;
  return { done, due: picked.length };
}

function goalOf(idx: SeriesIndex, section: Recurrence, today: number): GoalState | undefined {
  const goal = section.goal;
  if (!section.counts || !goal || section.kind === 'event') return undefined;
  const since = dayOf(goal.since);
  const by = goal.by !== undefined ? dayOf(goal.by) : Infinity;
  const sunday = mondayOfDay(today) + 6;
  const hits: number[] = [];
  for (const r of resolvedIn(idx, since, Math.max(sunday, by === Infinity ? sunday : by))) {
    if (r.event) continue;
    if (r.checks) {
      for (const c of r.checks) if (c >= since && c <= by) hits.push(c);
      continue;
    }
    if (!r.done) continue;
    const at = r.occ.date !== undefined ? r.occ.first : r.occ.last;
    if (at >= since && at <= by) hits.push(at);
  }
  hits.sort((a, b) => a - b);
  const reached = hits.length >= goal.target;
  const state: GoalState = { done: hits.length, target: goal.target, reached, expired: !reached && by < today };
  if (reached) state.reachedOn = daysToDate(hits[goal.target - 1]);
  return state;
}

/** Streak, record, rate and goal of a series (W1 requirement 3 c). */
export function seriesStats(sections: readonly Recurrence[], days: readonly RecurrenceDay[], items: readonly SeriesItem[], today: IsoDate): SeriesStats {
  const seriesId = sections[0]?.seriesId ?? '';
  const idx = indexSeries(seriesId, sections, days, items);
  const t = dayOf(today);
  const current = spanAt(idx.spans, t) ?? governingSpan(idx.spans, t);
  const unit = current ? streakUnitOf(current.section) : 'day';
  const units = streakUnits(idx, t);
  const stats: SeriesStats = { unit, ...streakOf(units), rate: rateOf(units, unit, t) };
  const goal = current ? goalOf(idx, current.section, t) : undefined;
  if (goal) stats.goal = goal;
  return stats;
}
