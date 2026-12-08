// r13-kd2 (KV-13, CAL-21): a fixed order of the calendar's all-day row without new data; the routine days stand after the day's own
// items (r13-w5), in the same order among themselves. r13-kd6b (Auftrag runde13-los-m Paket KD6b requirement 2, KD6b-E1): ONE order
// for a time-range section and the all-day row – clock times first by their start, then the board key (binary, as the board and
// the tray), then the id (compareInSection). The row lost KD2's column groups: sorting across columns (KD-E11 B, Robin N112) would
// not be possible there otherwise; its order changed once visibly. Pure TypeScript, deterministic.

import type { Id, Item, TimeRange } from '../domain/types';
import { compareInSection } from './rangeSections';

type Ordered = Pick<Item, 'id' | 'sortKey' | 'start' | 'end' | 'timeRangeId'>;

/** KD6b-E1: clock times first by their start, then the board key, then the id – the section's order (compareInSection). */
export function compareAllDay(a: Ordered, b: Ordered): number {
  return compareInSection(a, b);
}

/** The all-day row of a day: its own items in the one order, then the `late` ones (routine days) in the same order. */
export function sortAllDay<T extends Ordered>(items: readonly T[], late: (it: T) => boolean): T[] {
  const own = items.filter((it) => !late(it)).sort(compareAllDay);
  const after = items.filter(late).sort(compareAllDay);
  return after.length === 0 ? own : [...own, ...after];
}

type RangeOrdered = Ordered;

/**
 * r13-kf2 (KD-E10 C, Anf. 2 A): the all-day row of the hour view where the items of a time range stand in it – first the day's
 * all-day items (`allDay`, in the order of sortAllDay), then the range items (a range, no clock time): by the range's start, then
 * its end, then its id; within one range in the section's order (compareInSection: routine days first, then the board key). An
 * item whose range does not exist (CAL-23) stands after the known ranges, in the same order – it is never lost. Deterministic.
 */
export function sortHourAllDay<T extends RangeOrdered>(allDay: readonly T[], rangeItems: readonly T[], late: (it: T) => boolean, ranges: readonly Pick<TimeRange, 'id' | 'from' | 'to'>[]): T[] {
  const own = sortAllDay(allDay, late);
  if (rangeItems.length === 0) return own;
  const order = [...ranges].sort((a, b) => (a.from !== b.from ? (a.from < b.from ? -1 : 1) : a.to !== b.to ? (a.to < b.to ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rank = new Map(order.map((r, i) => [r.id, i]));
  const rankOf = (it: T) => rank.get(it.timeRangeId ?? '') ?? order.length;
  const ranged = [...rangeItems].sort((a, b) => rankOf(a) - rankOf(b) || compareInSection(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...own, ...ranged];
}

/**
 * r13-kd6b (KD6b-E1, KD6b-E3): the sorting group of an item of the all-day row – one for the day's own all-day items, one per range
 * for the hour view's range items (sorting stays within the group, a range item keeps its range); null = it does not sort (a routine
 * day, a clock time). The items of a group stand together in the row's order (sortAllDay, sortHourAllDay).
 */
export function allDayGroupKey(item: Pick<Item, 'start' | 'timeRangeId'>, routine: boolean): string | null {
  if (routine || item.start) return null;
  return item.timeRangeId ? `r|${item.timeRangeId}` : 'a';
}

/** The range name of an item in the hour view's all-day row: for its label, and whether it stands as a line below the title. */
export interface HourRowMeta {
  spoken: string;
  line: boolean;
}

/**
 * r13-kf2 (Anf. 5a; R13-KF2-B1, B2): the line below a range item's title in the hour view's all-day row – the range's name, in the
 * place of an appointment's time (the board's meta line „Do · Abend“ without the day). One rule for the row's height (Calendar
 * allDayLines) and the drawing (DayColumn AllDay):
 * - only an item of a range without a clock time whose range exists with a name; a lost range (CAL-23) shows none, as the board's
 *   meta line (placement metaLabel);
 * - as a line only where each item of the collapsed row has two lines (`rowLines` ≥ 2) or the row is open (`rowLines` undefined);
 *   with one line the name is only spoken (the item's label) and the block keeps the row's height;
 * - r14-zz (R14-ZZ-G2): as a line only where the name stands whole (`fits`, measured by the view in the block's width): „A…“ says
 *   nothing – the title takes the line then, the name stays spoken.
 */
export function hourRowMeta(item: Pick<Item, 'timeRangeId' | 'start'>, names: ReadonlyMap<Id, string> | undefined, rowLines: number | undefined, fits: (name: string) => boolean): HourRowMeta {
  const spoken = names && item.timeRangeId && !item.start ? (names.get(item.timeRangeId) ?? '') : '';
  return { spoken, line: spoken !== '' && (rowLines === undefined || rowLines >= 2) && fits(spoken) };
}
