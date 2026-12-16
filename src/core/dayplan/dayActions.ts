// What the day plan's actions write (r14-tp1, Paket TP1 requirement 1, TP-E8): each one is a plan of patches – a label and the
// patches with their fields before – that src/ui/dayplan/dayCommands.ts writes as ONE undo entry (applyAction). Only fields the app
// writes today change (date, week, timeRangeId, start, end, durationMin, sortKey; TP-E3), each by the rule the board, the calendar
// and the details use (moveRules, weekOrDayPlan, ensureSortKeys, listInsertKey). Taken from the prototype's planInto, startNow,
// pauseNow and nextFree and the day close's move (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx) and corrected:
// - „Beginnen“ rounds the start DOWN to 5 minutes (prototype bug 6: rounded up, it stood as „als Nächstes“ for up to 4 minutes);
//   near midnight the duration gets shorter, never the start earlier; from 23:40 there is no „Beginnen“.
// - A place in free time never lies before now on today (prototype bug 5); a block keeps its own duration (dragDuration).
// - „Auf morgen“ and „Rest auf morgen“ go on Sunday to Monday of the next week (prototype bug 4: nextDayInWeek gave up); an item of
//   a series (recurrenceId) never leaves its week – the store would refuse the whole action (movesLockedWeek) – it stays and the
//   label counts it; several items of one column keep their order with distinct keys at the end of the new cell (ensureSortKeys).
// - „Umordnen im Bereich“ (V1084): only an item without a clock time, only its sortKey, from the calendar's neighbour rule.
// - „Pause“ (V1092) is simple: the clock time goes, the range of its start comes back (else none), the rest is the estimate.
// Pure TypeScript, deterministic.

import { dragDuration, durationAmount } from '../domain/duration';
import { shownDone } from '../domain/doneFilter';
import { weekOrDayPlan } from '../domain/itemActions';
import { isEvent } from '../domain/itemKind';
import { addDays, hhmmOf, isoWeekOf, minutesOf } from '../domain/isoWeek';
import { ITEM_DURATION } from '../domain/limits';
import { beforeOf, placeAllDay, placeAtTime, placeInTimeRange, unplace } from '../domain/moveRules';
import { compareBySortKey, ensureSortKeys } from '../domain/sortKeys';
import type { Id, IsoDate, Item, Patch, TimeRange } from '../domain/types';
import { listInsertKey } from '../layout/neighbourRule';
import { BEGIN_LAST_MIN, ceil5, clockEndOf, type DayClock, DEFAULT_DURATION_MIN, type DayEntry, fitBeforeMidnight, floor5 } from './dayEntry';
import { type DayRow, rangeAt } from './timeline';

/** An action ready for ONE undo entry: its label (also the toast) and its patches. */
export interface DayPlan {
  label: string;
  patches: Patch[];
  /** „Auf morgen“: items of a series that stayed in their week. */
  kept?: number;
}

/** The patch of `after` on `item` with the fields before (beforeOf). */
export function patchOf(item: Item, after: Partial<Item>): Patch {
  return { itemId: item.id, before: beforeOf(item, after), after };
}

/** Whether `after` changes nothing of `item` (an absent field and undefined are the same). */
function unchanged(item: Item, after: Partial<Item>): boolean {
  return (Object.keys(after) as (keyof Item)[]).every((k) => after[k] === item[k]);
}

function single(item: Item, after: Partial<Item>, label: string): DayPlan | undefined {
  return unchanged(item, after) ? undefined : { label, patches: [patchOf(item, after)] };
}

/**
 * „Beginnen“ (TP-E8): today only, an open task; the start is now rounded down to 5 minutes, the duration its own (its clock time or
 * its estimate), else 30 minutes, at least 15 – near midnight shorter, never earlier; none from 23:40.
 */
export function beginPlan(item: Item, clock: DayClock): DayPlan | undefined {
  const now = clock.now;
  if (now === undefined || now >= BEGIN_LAST_MIN || isEvent(item) || shownDone(item)) return undefined;
  const fit = fitBeforeMidnight(floor5(now), dragDuration(item, DEFAULT_DURATION_MIN));
  if (!fit) return undefined;
  return single(item, placeAtTime(item, clock.day, fit.start, fit.duration), beginLabel(fit.start));
}

/**
 * „Pause“ (V1092, TP-E8): a running task gives up its clock time and goes into the range its start lay in (else none; range and
 * clock time exclude each other, RANGE_AND_TIME). The time left becomes its estimate, to 5 minutes, at least 5. No stop watch.
 */
export function pausePlan(item: Item, clock: DayClock, ranges: readonly TimeRange[]): DayPlan | undefined {
  const now = clock.now;
  if (now === undefined || !item.start || !item.end || item.date !== clock.day || isEvent(item) || shownDone(item)) return undefined;
  const start = minutesOf(item.start);
  const until = clockEndOf(minutesOf(item.end));
  if (now < start || now >= until) return undefined;
  const rest = Math.min(ITEM_DURATION.max, Math.max(ITEM_DURATION.min, Math.round((until - now) / 5) * 5));
  const range = rangeAt(ranges, start);
  const place = range ? placeInTimeRange(item, clock.day, range.id) : placeAllDay(item, clock.day);
  return single(item, { ...place, durationMin: rest }, pauseLabel(rest));
}

/** Where an item goes in the day: back into the week, into the day without clock time, into a range, into free time. */
export type DayTarget = { kind: 'week' } | { kind: 'loose' } | { kind: 'range'; rangeId: Id } | { kind: 'gap'; from: number; to?: number };

/**
 * An item into the day shown (TP-E8 „In freie Zeit legen“; TP6a drops): a range or free time replaces a clock time or range; free
 * time begins at its start, on today never before now (rounded up to 5 minutes; undefined when that is past its end). Only items of
 * the day's week (the board's unit); undefined = nothing changes or not possible.
 */
export function planInto(item: Item, target: DayTarget, clock: DayClock): DayPlan | undefined {
  if (target.kind === 'week') return item.date ? single(item, unplace(item), BACK_TO_WEEK_LABEL) : undefined;
  if (item.week !== isoWeekOf(clock.day)) return undefined;
  if (target.kind === 'loose') return single(item, placeAllDay(item, clock.day), INTO_DAY_LABEL);
  if (target.kind === 'range') return single(item, placeInTimeRange(item, clock.day, target.rangeId), INTO_RANGE_LABEL);
  const start = clock.now !== undefined ? Math.max(target.from, ceil5(clock.now)) : target.from;
  if (target.to !== undefined && start >= target.to) return undefined;
  const fit = fitBeforeMidnight(start, dragDuration(item, DEFAULT_DURATION_MIN));
  if (!fit) return undefined;
  return single(item, placeAtTime(item, clock.day, fit.start, fit.duration), plannedLabel(fit.start));
}

/**
 * „Nächste freie Zeit“ (TP-E8): the first free span from now on (today) or from the day's start that holds `need` minutes beside the
 * estimates it already carries; else the first span with any room; undefined when there is none.
 */
export function nextFree(rows: readonly DayRow[], clock: DayClock, need: number): { from: number; to: number } | undefined {
  let first: { from: number; to: number } | undefined;
  for (const r of rows) {
    if (r.kind !== 'gap' || r.past) continue;
    const from = clock.now !== undefined ? Math.max(r.from, ceil5(clock.now)) : r.from;
    const room = r.to - from - r.taken;
    if (room <= 0) continue;
    first ??= { from, to: r.to };
    if (room >= need) return { from, to: r.to };
  }
  return first;
}

/** „Nächste freie Zeit“ as an action: into the span nextFree finds, else into the day without a clock time. */
export function nextFreePlan(item: Item, rows: readonly DayRow[], clock: DayClock): DayPlan | undefined {
  const free = nextFree(rows, clock, dragDuration(item, DEFAULT_DURATION_MIN));
  const placed = free ? planInto(item, { kind: 'gap', from: free.from, to: free.to }, clock) : undefined;
  if (placed) return placed;
  const loose = planInto(item, { kind: 'loose' }, clock);
  return loose ? { ...loose, label: NO_FREE_LABEL } : undefined;
}

/**
 * „Auf morgen“ / „Rest auf morgen“ (TP-E8): `items` to the day after `day` – on Sunday Monday of the next week – with range and
 * clock time (weekOrDayPlan). An item of a series (recurrenceId) never changes its week: it stays and `kept` counts it. Items of
 * one column keep their board order and get distinct keys at the end of the new week's cell (ensureSortKeys over `store`, all
 * items). One plan = one undo entry; undefined = nothing to move and nothing kept.
 */
export function tomorrowPlan(items: readonly Item[], day: IsoDate, store: Record<Id, Item>): DayPlan | undefined {
  const next = addDays(day, 1);
  let kept = 0;
  const patches: Patch[] = [];
  for (const it of [...items].sort(compareBySortKey)) {
    if (staysInWeek(it, day)) {
      kept += 1;
      continue;
    }
    const plan = weekOrDayPlan(it, { date: next });
    if (plan) patches.push(patchOf(it, plan.patch));
  }
  if (patches.length === 0 && kept === 0) return undefined;
  return { label: tomorrowLabel(patches.length, kept), patches: ensureSortKeys(store, patches), kept };
}

/** An item of a series that „Auf morgen“ from `day` would take into another week: it stays (TP-E8, movesLockedWeek). */
export function staysInWeek(item: Pick<Item, 'recurrenceId' | 'week'>, day: IsoDate): boolean {
  return !!item.recurrenceId && item.week !== isoWeekOf(addDays(day, 1));
}

/**
 * „Umordnen im Bereich“ (V1084, TP-E8): `item` without a clock time let go at `index` of its range's shown list (`shown`: the day's
 * shown entries of ranges, as dayParts.ranged; routine days and clock times do not sort) gets only a new sortKey – day, range and
 * clock time stay. The key comes from the calendar's neighbour rule (listInsertKey over `board`, every item): the item stands at the
 * shown place, in the calendar too, and no other item moves in its board cell (tied neighbours get keys that keep their places).
 */
export function reorderPlan(item: Item, shown: readonly DayEntry[], index: number, board: readonly Item[]): DayPlan | undefined {
  if (item.start || !item.timeRangeId) return undefined;
  const list = shown.filter((e) => e.item && !e.start && e.timeRangeId === item.timeRangeId && e.date === item.date && e.id !== item.id);
  const r = listInsertKey({ list, index, item, inCell: true, board });
  const patches: Patch[] = [...r.rekey];
  if (r.sortKey !== undefined && r.sortKey !== item.sortKey) patches.push({ itemId: item.id, before: { sortKey: item.sortKey }, after: { sortKey: r.sortKey } });
  return patches.length > 0 ? { label: REORDER_LABEL, patches } : undefined;
}

// ── labels (undo entry and toast) ──

export const INTO_DAY_LABEL = 'In den Tag geholt';
export const INTO_RANGE_LABEL = 'In den Zeitbereich geholt';
export const BACK_TO_WEEK_LABEL = 'Zurück in die Woche';
export const NO_FREE_LABEL = 'Keine freie Zeit · ohne Uhrzeit in den Tag geholt';
/** The calendar's word for a move within a list (useListSort). */
export const REORDER_LABEL = 'Umsortiert';

/** „Begonnen um 09:05“. */
export function beginLabel(start: number): string {
  return `Begonnen um ${hhmmOf(start)}`;
}

/** „Pausiert · noch ~25 min“ (the stored estimate). */
export function pauseLabel(rest: number): string {
  return `Pausiert · noch ~${durationAmount(rest)}`;
}

/** „Eingeplant um 14:00“. */
export function plannedLabel(start: number): string {
  return `Eingeplant um ${hhmmOf(start)}`;
}

/** „Auf morgen verschoben“, „3 auf morgen verschoben“, „…, 1 Routine bleibt in dieser Woche“. */
export function tomorrowLabel(moved: number, kept: number): string {
  const head = moved === 0 ? '' : moved === 1 ? 'Auf morgen verschoben' : `${moved} auf morgen verschoben`;
  const tail = kept === 0 ? '' : `${kept} ${kept === 1 ? 'Routine bleibt' : 'Routinen bleiben'} in dieser Woche`;
  return head && tail ? `${head}, ${tail}` : head || tail;
}
