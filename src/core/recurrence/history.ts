// The history of a series in the details (W4 requirements 1 and 2; W-E4, W-E5, W-E14; r13-w4): the grid of the last 12 weeks
// (rows = weeks, newest first; columns Monday to Sunday, a week without a day one cell) with what a tap and a long press do there,
// and the numbers in words – streak with its unit, record, rate, goal. Computed from rules, day entries and week items only (G2
// no. 3), on data and day changes, never per frame. Pure TypeScript, deterministic.

import { addWeeks, daysToDate, isoWeekOf, weekParts } from '../domain/isoWeek';
import type { Id, IsoDate, IsoWeek, Recurrence } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, weekItemOf } from './days';
import { type SeriesItem } from './ids';
import { dayOf, governingSpan, inGaps, isWeekPattern, mondayOfWeek, spanAt, type StreakUnit } from './pattern';
import type { GoalState, SeriesStats } from './seriesStats';
import type { Series } from './weekPlan';
import { type DotState, weekViewOf } from './weekView';
import { shortDate } from './editor';

/** Weeks the grid shows (W4 requirement 2). */
export const GRID_WEEKS = 12;

/**
 * State of a cell: like a point (W2) – `free` is a day of an x-times week that may take a check but is not one of its own; `none`
 * a day that is not due (before the start, after the end, not named by the pattern).
 */
export type GridState = 'done' | 'missed' | 'open' | 'upcoming' | 'skipped' | 'paused' | 'free' | 'none';

export interface GridCell {
  /** The day; a whole-week cell: the week's Monday. */
  date: IsoDate;
  state: GridState;
  /**
   * A tap switches done ↔ open (Nachtragen, W4 requirement 2): `day` – a day of a routine with points (toggleRecurringDay);
   * `item` – the week item of a pattern with one day or none (its `doneAt`). undefined: future, not due, skipped or paused.
   */
  toggle?: { kind: 'day' } | { kind: 'item'; itemId: Id };
  /** A long press or right click offers „auslassen“ / „Zurücknehmen“ (a due, skipped or free day). */
  menu: boolean;
}

export interface GridRow {
  week: IsoWeek;
  /** „KW 41“ */
  label: string;
  cells: GridCell[];
}

export interface RoutineGrid {
  /** 7 (Monday to Sunday) or 1 (a week without a day). */
  columns: 7 | 1;
  rows: GridRow[];
  /** Equal keys = the same look. */
  key: string;
}

const STATE_CODE: Record<GridState, string> = { done: 'd', missed: 'm', open: 'o', upcoming: 'u', skipped: 's', paused: 'p', free: 'f', none: 'n' };

function dotCell(state: DotState): GridState {
  switch (state) {
    case 'done':
    case 'missed':
    case 'open':
    case 'upcoming':
    case 'skipped':
    case 'paused':
      return state;
    default:
      return 'none';
  }
}

function singleState(r: Resolved, today: number): GridState {
  if (r.done) return 'done';
  if (r.skipped) return 'skipped';
  if (r.deadline < today) return 'missed';
  return r.day === today || (r.occ.date === undefined && r.occ.first <= today) ? 'open' : 'upcoming';
}

/**
 * The grid of the last `weeks` weeks up to the current one (W4 requirement 2) for patterns by days and weeks; undefined for monthly
 * and yearly ones (only the numbers, requirement 1) and for an appointment series (W-E12: no checks). `items` = the items (the
 * series' week items carry the check of a pattern with one day or none).
 */
export function routineGrid(series: Series, items: readonly SeriesItem[], today: IsoDate, weeks = GRID_WEEKS): RoutineGrid | undefined {
  const own = items.filter((i) => i.recurrenceId === series.seriesId);
  const idx = indexSeries(series.seriesId, series.sections, series.days, own);
  if (idx.spans.length === 0) return undefined;
  const t = dayOf(today);
  const current = spanAt(idx.spans, t)?.section ?? governingSpan(idx.spans, t)?.section;
  if (!current || current.kind === 'event' || current.unit === 'month' || current.unit === 'year') return undefined;
  const columns: 7 | 1 = isWeekPattern(current) && current.timesPerWeek === undefined ? 1 : 7;
  const thisWeek = isoWeekOf(today);
  const start = idx.spans[0].start;
  const rows: GridRow[] = [];
  for (let k = 0; k < weeks; k++) {
    const week = addWeeks(thisWeek, -k);
    const monday = mondayOfWeek(week);
    if (monday + 6 < start) break;
    const inWeek = resolvedIn(idx, monday, monday + 6);
    const label = `KW ${weekParts(week).week}`;
    if (columns === 1) {
      const r = inWeek.find((x) => x.occ.date === undefined);
      const date = daysToDate(monday);
      if (!r) {
        rows.push({ week, label, cells: [{ date, state: inGaps(idx.gaps, monday) || inGaps(idx.gaps, monday + 6) ? 'paused' : 'none', menu: false }] });
        continue;
      }
      const state = singleState(r, t);
      const itemId = weekItemOf(idx, r.occ.week)?.id;
      const cell: GridCell = { date, state, menu: state !== 'none' };
      if (itemId && state !== 'skipped' && r.occ.first <= t) cell.toggle = { kind: 'item', itemId };
      rows.push({ week, label, cells: [cell] });
      continue;
    }
    const view = weekViewOf(idx, week, t, inWeek);
    const cells: GridCell[] = [];
    const perWeek = inWeek.find((x) => x.target !== undefined);
    for (let d = monday; d <= monday + 6; d++) {
      const date = daysToDate(d);
      if (d < start) {
        cells.push({ date, state: 'none', menu: false });
        continue;
      }
      if (view.hasPoints) {
        const dot = view.dots[d - monday];
        let state = dotCell(dot.state);
        // x times a week: every day of its week may take a check (W-E14)
        if (perWeek && state === 'none' && d >= perWeek.occ.first && d <= perWeek.occ.last && !perWeek.skipped) state = 'free';
        const cell: GridCell = { date, state, menu: state !== 'none' && state !== 'paused' };
        if (d <= t && (state === 'done' || state === 'missed' || state === 'open' || state === 'free')) cell.toggle = { kind: 'day' };
        cells.push(cell);
        continue;
      }
      const r = inWeek.find((x) => x.occ.date !== undefined && x.day === d);
      if (!r) {
        cells.push({ date, state: inGaps(idx.gaps, d) ? 'paused' : 'none', menu: false });
        continue;
      }
      const state = singleState(r, t);
      const cell: GridCell = { date, state, menu: true };
      const itemId = weekItemOf(idx, r.occ.week)?.id;
      if (itemId && d <= t && state !== 'skipped') cell.toggle = { kind: 'item', itemId };
      cells.push(cell);
    }
    rows.push({ week, label, cells });
  }
  const key = `${columns}|${rows.map((r) => r.cells.map((c) => `${STATE_CODE[c.state]}${c.toggle ? (c.toggle.kind === 'item' ? 'i' : 't') : ''}${c.menu ? '' : '-'}`).join('')).join('/')}`;
  return { columns, rows, key };
}

// --- the numbers in words (W4 requirement 1) --------------------------------------------------------------------------------

function unitWord(n: number, unit: StreakUnit, dative = false): string {
  if (unit === 'day') return n === 1 ? 'Tag' : dative ? 'Tagen' : 'Tage';
  if (unit === 'week') return n === 1 ? 'Woche' : 'Wochen';
  return 'Mal';
}

/** „16 Tage in Folge“, „1 Woche in Folge“, „3 Mal in Folge“. */
export function streakText(n: number, unit: StreakUnit): string {
  return `${n} ${unitWord(n, unit)} in Folge`;
}

/** „26 von 30 Tagen“, „9 von 12 Wochen“, „10 von 12 Mal“ (done of due, W-E4). */
export function rateText(rate: { done: number; due: number }, unit: StreakUnit): string {
  return `${rate.done} von ${rate.due} ${unitWord(rate.due, unit, true)}`;
}

/** „12/30 bis 31.12.“, „12/30“, „30/30 · erreicht“, „18/30 · vorbei“ (W-E5). */
export function goalText(goal: GoalState, by: IsoDate | undefined, today: IsoDate): string {
  const count = `${Math.min(goal.done, goal.target)}/${goal.target}`;
  if (goal.reached) return `${count} · erreicht`;
  if (goal.expired) return `${count} · vorbei`;
  return by !== undefined ? `${count} bis ${shortDate(by, today)}` : count;
}

export interface StatsRow {
  /** „Serie“, „Rekord“, „Quote“, „Ziel“. */
  label: string;
  value: string;
}

/** The rows of the numbers (W4 requirement 1): streak, record, rate and – with a goal – the goal. */
export function statsRows(stats: SeriesStats, section: Pick<Recurrence, 'goal'> | undefined, today: IsoDate): StatsRow[] {
  const rows: StatsRow[] = [
    { label: 'Serie', value: streakText(stats.streak, stats.unit) },
    { label: 'Rekord', value: streakText(stats.best, stats.unit) },
    { label: 'Quote', value: stats.rate.due > 0 ? rateText(stats.rate, stats.unit) : 'noch nichts fällig' },
  ];
  if (stats.goal) rows.push({ label: 'Ziel', value: goalText(stats.goal, section?.goal?.by, today) });
  return rows;
}
