// One week of a series as the week item shows it (W1 requirement 3 b; W-E2, W-E3, W-E10, W-E14; r13-u5w1): seven points, „x/y“,
// whether the week is done, the next due day and whether the series has points. Rendered only on data changes and day changes
// (G2 no. 5), never per frame. Pure TypeScript, deterministic.

import { daysToDate } from '../domain/isoWeek';
import type { IsoDate, IsoWeek, Millis, Recurrence, RecurrenceDay } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, type SeriesIndex, weekSpan } from './days';
import type { SeriesItem } from './ids';
import { dayOf, hasPoints, inGaps, mondayOfWeek, seriesEndDay } from './pattern';

/** State of one point (W1 requirement 3 b). r13-w5: a moved occurrence keeps its point on its own day (no state „moved“). */
export type DotState = 'done' | 'missed' | 'open' | 'upcoming' | 'skipped' | 'notDue' | 'paused';

export interface WeekDot {
  date: IsoDate;
  state: DotState;
  /**
   * r13-w5 (W5 requirement 4): the occurrence of this day was moved within its week to `movedTo` – its point stays here with its
   * state (tooltip „verschoben auf Do“); a check of it switches the occurrence where it lies now.
   */
  movedTo?: IsoDate;
}

/**
 * What the week holds: due (at least one occurrence not skipped), skipped (all skipped), paused (nothing due, in a pause),
 * ended (after the end of the series), none (nothing due this week by the pattern, or before the start).
 */
export type WeekStatus = 'due' | 'skipped' | 'paused' | 'ended' | 'none';

export interface WeekView {
  week: IsoWeek;
  /** The week's section has points (W-E2); then `dots` has seven entries, Monday to Sunday. */
  hasPoints: boolean;
  /** An appointment series (W-E12): no points, no count, never done. */
  event: boolean;
  dots: WeekDot[];
  /** „x/y“: done and due occurrences (x times a week: checked days and the target). */
  done: number;
  due: number;
  /** W-E3: every due day done or skipped; x times a week from x checks. */
  weekDone: boolean;
  /** The first still open occurrence of this week from today on, on the day it lies now. */
  nextDue?: IsoDate;
  /** Days of the occurrences that are not skipped, where they lie now (W-E12 line „Di 18:00 · Do 18:00“, calendar). */
  dueDates: IsoDate[];
  status: WeekStatus;
  /** While `weekDone`: the `doneAt` the mirror takes (W-E2) – the latest check or skip of the week, the same on every device. */
  mirrorAt?: Millis;
}

const DOT_ORDER: readonly DotState[] = ['missed', 'open', 'upcoming', 'done', 'skipped'];

/** The state of one occurrence on `today` (its point, the today row). */
export function dotStateOf(r: Resolved, today: number): DotState {
  if (r.done) return 'done';
  if (r.skipped) return 'skipped';
  if (r.deadline < today) return 'missed';
  return r.day === today ? 'open' : 'upcoming';
}

/**
 * The occurrence with points that lies on day `d` now (R13-W5-B3): the one the today row shows and `toggleDay` switches – among
 * those not skipped the day's own first, else one moved here within its week (a skipped one only when nothing else lies there).
 * `pick` (an original date, the calendar's routine day) names one of several. x times a week has no dated occurrences: none.
 */
export function occurrenceOn(inWeek: readonly Resolved[], d: number, pick?: IsoDate): Resolved | undefined {
  const lying = inWeek.filter((r) => r.points && !r.event && r.day === d && r.occ.date !== undefined && (pick === undefined || r.occ.date === pick));
  const live = lying.filter((r) => !r.skipped);
  const pool = live.length > 0 ? live : lying;
  return pool.find((r) => r.occ.first === d) ?? pool[0];
}

/** The week of an indexed series (also used by weekPlan). `inWeek` = resolvedIn for its seven days. */
export function weekViewOf(idx: SeriesIndex, week: IsoWeek, today: number, inWeek: readonly Resolved[] = resolvedIn(idx, mondayOfWeek(week), mondayOfWeek(week) + 6)): WeekView {
  const monday = mondayOfWeek(week);
  const sunday = monday + 6;
  const gov = weekSpan(idx, week, inWeek)?.section;
  const event = gov?.kind === 'event';
  const points = gov !== undefined && !event && hasPoints(gov);
  const active = inWeek.filter((r) => !r.skipped);
  let status: WeekStatus;
  if (active.length > 0) status = 'due';
  else if (inWeek.length > 0) status = 'skipped';
  else if (idx.gaps.some((g) => g.from <= sunday && g.to >= monday)) status = 'paused';
  else {
    const end = seriesEndDay(idx.spans);
    status = end !== undefined && end < monday ? 'ended' : 'none';
  }
  const perWeek = inWeek.find((r) => r.target !== undefined);
  const done = perWeek ? (perWeek.checks?.length ?? 0) : inWeek.filter((r) => r.done).length;
  const due = perWeek ? (perWeek.target ?? 0) : active.length;
  const weekDone = !event && inWeek.length > 0 && inWeek.every((r) => r.done || r.skipped);
  let mirrorAt: number | undefined;
  if (weekDone) for (const r of inWeek) if (r.stamp !== undefined) mirrorAt = mirrorAt === undefined ? r.stamp : Math.max(mirrorAt, r.stamp);
  const dueDays = active.filter((r) => r.day !== undefined).map((r) => r.day as number);
  const dueDates = [...new Set(dueDays)].sort((a, b) => a - b).map(daysToDate);
  const next = active.filter((r) => !r.done && r.day !== undefined && (r.day as number) >= today).sort((a, b) => (a.day as number) - (b.day as number))[0];
  const dots: WeekDot[] = [];
  if (points) {
    for (let d = monday; d <= sunday; d++) {
      const date = daysToDate(d);
      if (perWeek) {
        let state: DotState;
        if (perWeek.checks?.includes(d)) state = 'done';
        else if (perWeek.skipped) state = 'skipped';
        else if (d < perWeek.occ.first || d > perWeek.occ.last) state = inGaps(idx.gaps, d) ? 'paused' : 'notDue';
        else state = d < today ? 'notDue' : d === today ? 'open' : 'upcoming';
        dots.push({ date, state });
        continue;
      }
      // r13-w5 (W5 requirement 4): the point of a day is its own occurrence – moved within the week it stays here with the state
      // it has where it lies now (the calendar shows it there); a day another occurrence moved to shows only its own
      const own = inWeek.filter((r) => r.occ.date !== undefined && r.occ.first === d);
      if (own.length > 0) {
        const states = own.map((r) => dotStateOf(r, today));
        const state = DOT_ORDER.find((s) => states.includes(s)) as DotState;
        const away = own.find((r) => r.movedFrom !== undefined && r.day !== undefined);
        dots.push(away ? { date, state, movedTo: daysToDate(away.day as number) } : { date, state });
        continue;
      }
      dots.push({ date, state: inGaps(idx.gaps, d) ? 'paused' : 'notDue' });
    }
  }
  const view: WeekView = { week, hasPoints: points, event, dots, done, due, weekDone, dueDates, status };
  if (next?.day !== undefined) view.nextDue = daysToDate(next.day);
  if (mirrorAt !== undefined) view.mirrorAt = mirrorAt;
  return view;
}

/** One week of a series (W1 requirement 3 b): its sections, day entries and items (other series are left out). */
export function weekView(sections: readonly Recurrence[], days: readonly RecurrenceDay[], items: readonly SeriesItem[], week: IsoWeek, today: IsoDate): WeekView {
  const seriesId = sections[0]?.seriesId ?? '';
  return weekViewOf(indexSeries(seriesId, sections, days, items), week, dayOf(today));
}
