// What happened to the occurrences of a series (W-E2, W-E3, W-E10; r13-u5w1): one index over its sections, day entries and week
// items, and the state of each occurrence from it. Where „done“ lives: in a day entry for routines with points, in the week item's
// `doneAt` for all others (W-E2). A day entry with both a check and „skipped“ (two devices at once) counts as done – a check is
// never lost. Pure TypeScript, deterministic.

import { daysToDate, isIsoDate, isIsoWeek } from '../domain/isoWeek';
import type { Id, IsoWeek, Recurrence, RecurrenceDay } from '../domain/types';
import { claimRank, dayEntryId, originWeekOf, type SeriesItem } from './ids';
import { dayOf, type Gap, governingSpan, hasPoints, mondayOfWeek, type Occurrence, occurrencesOfSpans, pauseGaps, type Span, spansOf } from './pattern';

/** A series as the core reads it: its sections, its day entries and its week items. */
export interface SeriesIndex {
  seriesId: Id;
  spans: Span[];
  gaps: Gap[];
  /** Start of the series: the first section's (id = series id), else the earliest. */
  start?: string;
  /** Day entries by key (date or week). */
  entries: Map<string, RecurrenceDay>;
  /** Week items by their original week, the one that counts first (claimRank). */
  claimants: Map<IsoWeek, SeriesItem[]>;
}

/** Index of one series (`sections` of other series, foreign entries and items are left out). */
export function indexSeries(seriesId: Id, sections: readonly Recurrence[], days: readonly RecurrenceDay[], items: readonly SeriesItem[]): SeriesIndex {
  const own = sections.filter((s) => s.seriesId === seriesId);
  const spans = spansOf(own);
  const first = own.find((s) => s.id === seriesId) ?? spans[0]?.section;
  const start = first?.from;
  const entries = new Map<string, RecurrenceDay>();
  const rightId = (e: RecurrenceDay) => (e.id === dayEntryId(seriesId, e.key) ? 1 : 0);
  for (const e of days) {
    if (e.seriesId !== seriesId || typeof e.key !== 'string') continue;
    const prior = entries.get(e.key);
    // two entries for one key (broken data): the one with the right id, else the larger id – the same on every device
    if (!prior || rightId(e) > rightId(prior) || (rightId(e) === rightId(prior) && e.id > prior.id)) entries.set(e.key, e);
  }
  const claimants = new Map<IsoWeek, SeriesItem[]>();
  for (const it of items) {
    if (it.recurrenceId !== seriesId) continue;
    const week = originWeekOf(it, seriesId, start);
    const list = claimants.get(week);
    if (list) list.push(it);
    else claimants.set(week, [it]);
  }
  for (const list of claimants.values()) list.sort((a, b) => claimRank(a, seriesId) - claimRank(b, seriesId) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { seriesId, spans, gaps: pauseGaps(spans), start, entries, claimants };
}

/** The week item that stands for `week` (the first claimant). */
export function weekItemOf(idx: SeriesIndex, week: IsoWeek): SeriesItem | undefined {
  return idx.claimants.get(week)?.[0];
}

/** State of one occurrence. */
export interface Resolved {
  occ: Occurrence;
  /** The section has points: its days are checked in day entries. */
  points: boolean;
  /** An appointment series (W-E12): never done, never missed. */
  event: boolean;
  done: boolean;
  skipped: boolean;
  /** Day number the occurrence lies on now (moved within its week, or its item moved); week occurrences: undefined. */
  day?: number;
  /** Original day when it was moved away from it. */
  movedFrom?: number;
  /** Last day on which it is still on time (a later one is missed). */
  deadline: number;
  /** x times a week: the checked days; the target. */
  checks?: number[];
  target?: number;
  /** Time of what made it done or skipped (mirror of a week, deterministic from the data). */
  stamp?: number;
}

function validMoved(e: RecurrenceDay | undefined): number | undefined {
  return e?.movedDate !== undefined && isIsoDate(e.movedDate) ? dayOf(e.movedDate) : undefined;
}

/** State of `occ` from the index (W-E2, W-E10, W-E14). */
export function resolve(idx: SeriesIndex, occ: Occurrence): Resolved {
  const s = occ.section;
  const event = s.kind === 'event';
  const weekEntry = idx.entries.get(occ.week);
  const weekSkipped = weekEntry?.skipped === true;
  const sunday = mondayOfWeek(occ.week) + 6;
  const points = hasPoints(s);
  if (occ.date === undefined) {
    if (s.timesPerWeek !== undefined) {
      const monday = mondayOfWeek(occ.week);
      const checks: number[] = [];
      let stamp: number | undefined;
      for (let d = monday; d <= sunday; d++) {
        const e = idx.entries.get(daysToDate(d));
        if (e?.doneAt === undefined || event) continue;
        checks.push(d);
        stamp = stamp === undefined ? e.doneAt : Math.max(stamp, e.doneAt);
      }
      const done = checks.length >= s.timesPerWeek;
      const skipped = !done && weekSkipped;
      return { occ, points, event, done, skipped, deadline: occ.last, checks, target: s.timesPerWeek, stamp: done ? stamp : skipped ? weekEntry?.updatedAt : undefined };
    }
    const item = weekItemOf(idx, occ.week);
    const done = !event && item?.doneAt !== undefined;
    const skipped = !done && weekSkipped;
    const deadline = item && isIsoWeek(item.week) ? mondayOfWeek(item.week) + 6 : sunday;
    return { occ, points, event, done, skipped, deadline, stamp: done ? item?.doneAt : skipped ? weekEntry?.updatedAt : undefined };
  }
  const date = occ.first;
  const entry = idx.entries.get(occ.date);
  if (points) {
    const done = !event && entry?.doneAt !== undefined;
    const skipped = !done && (entry?.skipped === true || weekSkipped);
    const moved = validMoved(entry);
    const day = moved ?? date;
    const stamp = done ? entry?.doneAt : skipped ? (entry?.skipped ? entry.updatedAt : weekEntry?.updatedAt) : undefined;
    return { occ, points, event, done, skipped, day, movedFrom: moved !== undefined && moved !== date ? date : undefined, deadline: day, stamp };
  }
  // at most one due day a week: the week item is the occurrence (W-E2); it may lie elsewhere now (W-E10)
  const item = weekItemOf(idx, occ.week);
  const done = !event && item?.doneAt !== undefined;
  const skipped = !done && (entry?.skipped === true || weekSkipped);
  let day = date;
  let deadline = date;
  if (item) {
    if (item.date !== undefined && isIsoDate(item.date)) day = deadline = dayOf(item.date);
    else if (isIsoWeek(item.week)) deadline = mondayOfWeek(item.week) + 6;
  }
  const stamp = done ? item?.doneAt : skipped ? (entry?.skipped ? entry.updatedAt : weekEntry?.updatedAt) : undefined;
  return { occ, points, event, done, skipped, day, movedFrom: day !== date ? date : undefined, deadline, stamp };
}

/** Resolved occurrences of a series whose days touch [fromDay, toDay]. */
export function resolvedIn(idx: SeriesIndex, fromDay: number, toDay: number): Resolved[] {
  return occurrencesOfSpans(idx.spans, fromDay, toDay).map((o) => resolve(idx, o));
}

/**
 * The span whose template a week follows: the one of its last occurrence (after „Ab hier“ in a week the new section leads it),
 * else the last one started by its Sunday.
 */
export function weekSpan(idx: SeriesIndex, week: IsoWeek, inWeek: readonly Resolved[]): Span | undefined {
  const lastOcc = inWeek[inWeek.length - 1]?.occ;
  if (lastOcc) return idx.spans.find((sp) => sp.section === lastOcc.section);
  return governingSpan(idx.spans, mondayOfWeek(week) + 6);
}
