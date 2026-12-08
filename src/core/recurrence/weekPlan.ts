// Which week items a series needs (W1 requirement 3 d; W-E2 mirror, W-E9 creating; r13-u5w1; r13-w4: none for a week skipped as a
// whole): the rows to create, remove,
// unlink and mirror, in the shape of applyChangeSet (`items`, `deleteItemIds`, `itemPatches`). Idempotent: run again on its own
// result it returns nothing; two devices that run it meet the same ids (`<seriesId>~<IsoWeek>`, G2 no. 1). Never an undo entry
// (like a sync), never during a drag (the slice decides when). Pure TypeScript, deterministic.

import { addWeeks, compareWeeks, daysToDate, isoWeekOf } from '../domain/isoWeek';
import { canonicalSlotId, effectiveSlotId, type SlotSource } from '../domain/slots';
import { isStageSource } from '../domain/stages';
import { appendKey, cellItems, keyAbove } from '../domain/sortKeys';
import type { Id, IsoDate, IsoWeek, Millis, Recurrence, RecurrenceDay } from '../domain/types';
import { indexSeries, type Resolved, resolvedIn, type SeriesIndex, weekSpan } from './days';
import { claimRank, originWeekOf, type SeriesItem, weekItemId } from './ids';
import { dayOf, governingSpan, hasPoints, isWeekPattern, mondayOfWeek, rawOccurrences, spansOf } from './pattern';
import { withoutUndefined } from './splitSeries';
import { weekViewOf } from './weekView';

/** W-E9: week items from the week of the start, at most this many weeks before the current one, up to this many after it. */
export const PLAN_WEEKS_BEFORE = 12;
export const PLAN_WEEKS_AFTER = 8;

/** A series as weekPlan takes it. */
export interface Series {
  seriesId: Id;
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
}

export interface WeekPlanOptions {
  /** Time stamp of new items and changed fields. */
  now: Millis;
  /** The column now – its compartments and their kind (canonical `slotId` of a new item, compartment of „own move“). */
  slotsOf?: (columnId: Id) => SlotSource;
  /** Has the item a document or a pinboard card (then it is touched, W-E9)? */
  isLinked?: (itemId: Id) => boolean;
  /**
   * Does a week item lead its cell (one of a series with points in its week, R13-W2-B7)? Default: leadTest of the series weekPlan
   * knows (planAll: its whole list; weekPlan alone: its own series) – the caller gives the others.
   */
  leads?: (item: SeriesItem) => boolean;
}

/**
 * Which week items lead their cell (R13-W2-B7, V345): those of a series whose section that week has points and is no
 * appointment – the same rule newItem places a new one by. Items of other series and ordinary items do not.
 */
export function leadTest(seriesList: readonly Pick<Series, 'seriesId' | 'sections'>[]): (item: SeriesItem) => boolean {
  const sectionsOf = new Map(seriesList.map((s) => [s.seriesId, s.sections] as const));
  const spansCache = new Map<Id, ReturnType<typeof spansOf>>();
  return (item) => {
    const seriesId = item.recurrenceId;
    if (!seriesId) return false;
    let spans = spansCache.get(seriesId);
    if (!spans) {
      spans = spansOf((sectionsOf.get(seriesId) ?? []).filter((s) => s.seriesId === seriesId));
      spansCache.set(seriesId, spans);
    }
    const s = governingSpan(spans, mondayOfWeek(item.week) + 6)?.section;
    return s !== undefined && s.kind !== 'event' && hasPoints(s);
  };
}

/** A field change of a week item with the values before (like Patch, with the fields of data stage v6). */
export interface SeriesPatch {
  itemId: Id;
  before: Partial<SeriesItem>;
  after: Partial<SeriesItem>;
}

export interface WeekPlan {
  items: SeriesItem[];
  deleteItemIds: Id[];
  itemPatches: SeriesPatch[];
}

export function isEmptyPlan(plan: WeekPlan): boolean {
  return plan.items.length === 0 && plan.deleteItemIds.length === 0 && plan.itemPatches.length === 0;
}

/** What an item of `week` gets from the section (W1 requirement 3 d); `date` undefined = not known (see `known`). */
interface Template {
  section: Recurrence;
  date?: IsoDate;
  /** The date is known: points and week patterns have none; a single day: its occurrence, else the pattern's day that week. */
  known: boolean;
}

function templateFor(idx: SeriesIndex, week: IsoWeek, inWeek: readonly Resolved[]): Template | undefined {
  const span = weekSpan(idx, week, inWeek);
  if (!span) return undefined;
  const s = span.section;
  if (hasPoints(s) || isWeekPattern(s)) return { section: s, known: true };
  const own = inWeek.filter((r) => r.occ.section === s && r.occ.date !== undefined);
  const occ = (own.find((r) => !r.skipped) ?? own[0])?.occ;
  if (occ?.date !== undefined) return { section: s, date: occ.date, known: true };
  // nothing due this week any more (ended, paused, pattern changed): the day the pattern gives it, ignoring the end
  const monday = mondayOfWeek(week);
  for (const d of rawOccurrences(s, monday + 6)) if (d >= monday) return { section: s, date: daysToDate(d), known: true };
  return { section: s, known: false };
}

function timeOf(s: Recurrence, date: IsoDate | undefined): Pick<SeriesItem, 'timeRangeId' | 'start' | 'end'> {
  if (date === undefined) return {};
  if (s.timeRangeId !== undefined) return { timeRangeId: s.timeRangeId };
  if (s.start !== undefined && s.end !== undefined) return { start: s.start, end: s.end };
  return {};
}

/**
 * The `slotId` a week item of `s` gets on `date`: canonical for the column's compartments when the caller gives them. In a project
 * column none (r13-u8, U8 requirement 10 and G3 „im Projekt beginnt eine Routine jede Woche in der ersten Stufe“): the stage the
 * series was made in is no place of the next weeks.
 */
function plannedSlotId(s: Recurrence, date: IsoDate | undefined, opts: WeekPlanOptions): Id | undefined {
  if (!opts.slotsOf) return s.slotId;
  const source = opts.slotsOf(s.columnId);
  return isStageSource(source) ? undefined : canonicalSlotId(date, source, s.slotId);
}

/**
 * Is the week item touched (W-E9): a note, a document or pinboard card, a check (points: a check or move in a day entry of its
 * week; the mirror is not one), or a move of its own (another week, column, compartment, day or time than the section gives it).
 */
function touched(item: SeriesItem, week: IsoWeek, idx: SeriesIndex, inWeek: readonly Resolved[], opts: WeekPlanOptions): boolean {
  if (item.note !== undefined && item.note.trim() !== '') return true;
  if (opts.isLinked?.(item.id)) return true;
  const tpl = templateFor(idx, week, inWeek);
  const s = tpl?.section;
  if (s && hasPoints(s) && s.kind !== 'event') {
    const monday = mondayOfWeek(week);
    for (let d = monday; d <= monday + 6; d++) {
      const e = idx.entries.get(daysToDate(d));
      if (e && (e.doneAt !== undefined || e.movedDate !== undefined || e.movedStart !== undefined || e.movedTimeRangeId !== undefined)) return true;
    }
  } else if (item.doneAt !== undefined) return true;
  if (item.week !== week) return true;
  if (!tpl || !s) return false;
  if (item.columnId !== s.columnId) return true;
  const date = tpl.known ? tpl.date : item.date;
  if (tpl.known) {
    if (item.date !== date) return true;
    const time = timeOf(s, date);
    if (item.timeRangeId !== time.timeRangeId || item.start !== time.start || item.end !== time.end) return true;
  }
  if (!opts.slotsOf) return item.slotId !== s.slotId;
  const slots = opts.slotsOf(s.columnId);
  // the done mark is no move of its own (a project's last stage comes from it, r13-u8): the planned place with the item's done mark
  return effectiveSlotId(item, slots) !== effectiveSlotId({ slotId: plannedSlotId(s, date, opts), date, doneAt: item.doneAt, kind: item.kind }, slots);
}

/**
 * The sortKey of a new week item in its cell (sorted like the board). One with points leads its cell, after the week items that
 * lead it already (in the order they came): the first cards of a cell take the first sub-columns, so its points stand at the same
 * place every week and read one below the other (R13-W2-B7, V345; the user may still move it, W-E10). Week items of series
 * without points in front of it are passed over (they are appended themselves, so in another week they stand at the end); the
 * first ordinary card ends the leading block. Any other is appended (W1 requirement 3 d).
 */
function newSortKey(cell: readonly SeriesItem[], leads: boolean, isLeader: (item: SeriesItem) => boolean): string {
  if (!leads) return appendKey(cell);
  let floor: string | null = null;
  for (const it of cell) {
    if (!it.recurrenceId) break;
    if (isLeader(it)) floor = it.sortKey;
  }
  return keyAbove(cell, floor);
}

/** A new week item for `week` (W1 requirement 3 d): title, column, compartment, kind, label, date and time of the section. */
function newItem(idx: SeriesIndex, week: IsoWeek, inWeek: readonly Resolved[], all: readonly SeriesItem[], today: number, opts: WeekPlanOptions, leads: (item: SeriesItem) => boolean): SeriesItem | undefined {
  const tpl = templateFor(idx, week, inWeek);
  if (!tpl || !inWeek.some((r) => !r.skipped)) return undefined;
  const s = tpl.section;
  const date = tpl.date;
  const view = weekViewOf(idx, week, today, inWeek);
  const item: SeriesItem = {
    id: weekItemId(idx.seriesId, week),
    title: s.title,
    columnId: s.columnId,
    week,
    date,
    ...timeOf(s, date),
    slotId: plannedSlotId(s, date, opts),
    kind: s.kind,
    labelId: s.labelId,
    recurrenceId: idx.seriesId,
    doneAt: view.hasPoints && view.weekDone ? view.mirrorAt : undefined,
    sortKey: newSortKey(cellItems(all, week, s.columnId), view.hasPoints && s.kind !== 'event', leads),
    createdAt: opts.now,
    updatedAt: opts.now,
  };
  return withoutUndefined(item);
}

/**
 * The rows that bring the week items of one series in line (W-E2, W-E9). `items` = all items (the cell of a new item needs its
 * neighbours for the sortKey); the series' own are those with `recurrenceId` = its id. Without sections the items lose the
 * reference and become ordinary items; untouched future ones go.
 */
export function weekPlan(series: Series, items: readonly SeriesItem[], today: IsoDate, opts: WeekPlanOptions): WeekPlan {
  const plan: WeekPlan = { items: [], deleteItemIds: [], itemPatches: [] };
  const { seriesId } = series;
  const own = items.filter((i) => i.recurrenceId === seriesId);
  const sections = series.sections.filter((s) => s.seriesId === seriesId);
  const current = isoWeekOf(today);
  const t = dayOf(today);
  if (sections.length === 0) {
    for (const it of own) {
      const future = compareWeeks(originWeekOf(it, seriesId, undefined), current) > 0;
      const bare = (it.note === undefined || it.note.trim() === '') && !opts.isLinked?.(it.id) && it.doneAt === undefined;
      if (future && bare) plan.deleteItemIds.push(it.id);
      else plan.itemPatches.push({ itemId: it.id, before: { recurrenceId: seriesId, updatedAt: it.updatedAt }, after: { recurrenceId: undefined, updatedAt: opts.now } });
    }
    return plan;
  }
  const idx = indexSeries(seriesId, sections, series.days, own);
  const leads = opts.leads ?? leadTest([{ seriesId, sections }]);
  const weekCache = new Map<IsoWeek, Resolved[]>();
  const inWeekOf = (week: IsoWeek) => {
    let r = weekCache.get(week);
    if (!r) {
      const monday = mondayOfWeek(week);
      r = resolvedIn(idx, monday, monday + 6);
      weekCache.set(week, r);
    }
    return r;
  };
  const removed = new Set<Id>();
  // duplicates for one week (G2 no. 1): the first claimant stays; an untouched derived one goes, any other loses the reference
  for (const [week, list] of idx.claimants) {
    for (const extra of list.slice(1)) {
      if (claimRank(extra, seriesId) === 1 && !touched(extra, week, idx, inWeekOf(week), opts)) {
        plan.deleteItemIds.push(extra.id);
      } else {
        plan.itemPatches.push({ itemId: extra.id, before: { recurrenceId: seriesId, updatedAt: extra.updatedAt }, after: { recurrenceId: undefined, updatedAt: opts.now } });
      }
      removed.add(extra.id);
    }
  }
  // the window of W-E9 (no valid section start: none)
  const earliest = addWeeks(current, -PLAN_WEEKS_BEFORE);
  const last = addWeeks(current, PLAN_WEEKS_AFTER);
  const startWeek = idx.spans.length > 0 ? isoWeekOf(daysToDate(idx.spans[0].start)) : undefined;
  let week = startWeek === undefined ? undefined : compareWeeks(startWeek, earliest) > 0 ? startWeek : earliest;
  const all: SeriesItem[] = [...items];
  for (; week !== undefined && compareWeeks(week, last) <= 0; week = addWeeks(week, 1)) {
    const inWeek = inWeekOf(week);
    const due = inWeek.some((r) => !r.skipped);
    const claimant = idx.claimants.get(week)?.[0];
    if (!claimant) {
      // r13-w4 (W-E7, „Nur diese Woche“): a week skipped as a whole gets none, also where a check of it stays in the history
      if (!due || idx.entries.get(week)?.skipped === true) continue;
      const item = newItem(idx, week, inWeek, all, t, opts, leads);
      if (item) {
        plan.items.push(item);
        all.push(item);
      }
    } else if (!due && !touched(claimant, week, idx, inWeek, opts)) {
      plan.deleteItemIds.push(claimant.id);
      removed.add(claimant.id);
    }
  }
  // mirror and title of every remaining week item (W-E2; the title belongs to the series)
  for (const [w, list] of idx.claimants) {
    const item = list[0];
    if (removed.has(item.id)) continue;
    const inWeek = inWeekOf(w);
    const span = weekSpan(idx, w, inWeek);
    if (!span) continue;
    const s = span.section;
    const before: Partial<SeriesItem> = {};
    const after: Partial<SeriesItem> = {};
    if (item.title !== s.title) {
      before.title = item.title;
      after.title = s.title;
    }
    if (hasPoints(s) && s.kind !== 'event') {
      const view = weekViewOf(idx, w, t, inWeek);
      if (view.weekDone && item.doneAt === undefined) {
        before.doneAt = undefined;
        after.doneAt = view.mirrorAt ?? opts.now;
      } else if (!view.weekDone && item.doneAt !== undefined) {
        before.doneAt = item.doneAt;
        after.doneAt = undefined;
      }
    }
    if (Object.keys(after).length > 0) {
      before.updatedAt = item.updatedAt;
      after.updatedAt = opts.now;
      plan.itemPatches.push({ itemId: item.id, before, after });
    }
  }
  return plan;
}

/** weekPlan for several series in one go: each sees the items the ones before it create (sortKeys stay unique per cell). */
export function planAll(seriesList: readonly Series[], items: readonly SeriesItem[], today: IsoDate, opts: WeekPlanOptions): WeekPlan {
  const out: WeekPlan = { items: [], deleteItemIds: [], itemPatches: [] };
  let all: SeriesItem[] = [...items];
  const withLeads: WeekPlanOptions = opts.leads ? opts : { ...opts, leads: leadTest(seriesList) };
  for (const series of seriesList) {
    const plan = weekPlan(series, all, today, withLeads);
    out.items.push(...plan.items);
    out.deleteItemIds.push(...plan.deleteItemIds);
    out.itemPatches.push(...plan.itemPatches);
    if (plan.items.length > 0) all = [...all, ...plan.items];
  }
  return out;
}
