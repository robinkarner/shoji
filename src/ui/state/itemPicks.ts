// What the details panel and the calendar's detail card change by the same rule (r13-kd3, Auftrag runde13-los-m Paket KD3
// requirement 8, KD3-E1; N037): the pick of the date picker in „week or
// day“ (core weekOrDayPlan; a new week takes the end of that week's cell as its sort key), a change of the column (one patch
// `columnId` with the target cell's sort key – the label stays stored, shownLabelOf shows it only in its own column, U11
// requirement 4) and the busy days the picker dots. The callers apply the patch as one undo entry (applyAction).

// r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW requirement 2): the picks of the details' day choice, time switch and range chips
// (dayPick, timeModePick, rangePick) live here too – one rule for the details and the sheet „Verschieben nach“ (PlaceParts.tsx).

import { clockTimeInRange } from '@/core/domain/clockInRange';
import { datesWithItems, monthOf, monthRange, type PickValue } from '@/core/domain/datePick';
import { weekOrDayPlan } from '@/core/domain/itemActions';
import { placeAllDay, placeAtTime, placeInTimeRange, placeOnDay, unplace } from '@/core/domain/moveRules';
import { precisionOf } from '@/core/domain/placement';
import type { Id, IsoDate, Item, TimeRange } from '@/core/domain/types';

import { appendKeyIn, useAppStore } from './appStore';

/** A change ready for applyAction: its undo label, the fields after it, whether a toast names it. */
export interface ItemPick {
  label: string;
  after: Partial<Item>;
  toast: boolean;
}

/** A pick in „week or day“ for `item` (undefined: nothing changes). */
export function weekOrDayPatch(item: Item, v: PickValue): ItemPick | undefined {
  const plan = weekOrDayPlan(item, v);
  if (!plan) return undefined;
  const after = plan.week ? { ...plan.patch, sortKey: appendKeyIn(plan.week, item.columnId, item.id) } : plan.patch;
  return { label: plan.label, after, toast: plan.toast };
}

/** `item` into the column `columnId` (undefined: it is there already). */
export function columnPatch(item: Item, columnId: Id): ItemPick | undefined {
  if (columnId === item.columnId) return undefined;
  return { label: 'Umkategorisiert', after: { columnId, sortKey: appendKeyIn(item.week, columnId, item.id) }, toast: false };
}

/** A day of `item`'s week, or none (null) – the details' day choice (undefined: it is there already). */
export function dayPick(item: Item, date: IsoDate | null): ItemPick | undefined {
  if (date === null) return item.date ? { label: 'Tag entfernt', after: unplace(item), toast: false } : undefined;
  return item.date === date ? undefined : { label: 'Tag gesetzt', after: placeOnDay(item, date), toast: false };
}

/** The three stages of „Zeit“ with a day: the day only, a time range, a clock time. */
export type TimeMode = 'none' | 'range' | 'time';

/** The stage `item` stands at (with a day). */
export function timeModeOf(item: Item): TimeMode {
  const p = precisionOf(item);
  return p === 3 ? 'time' : p === 2 ? 'range' : 'none';
}

/**
 * The switch „Nur Tag · Zeitbereich · Uhrzeit“ (r13-kd7, KV-10 rows 3 to 5): leaving the clock time keeps its duration, a range
 * takes the first of `timeRanges`, a clock time starts at the item's range with its own duration – r14-gl3 (G-E12, N372): from
 * „Vormittag“ 08:00, without a range 09:00 (clockTimeInRange; before always 09:00). Needs a day; undefined: nothing changes.
 */
export function timeModePick(item: Item, mode: TimeMode, timeRanges: readonly TimeRange[], defaultDurationMin: number): ItemPick | undefined {
  if (!item.date) return undefined;
  const p = precisionOf(item);
  const firstRangeId = timeRanges[0]?.id;
  if (mode === 'none' && p > 1) return { label: 'Zeit entfernt', after: placeAllDay(item, item.date), toast: false };
  if (mode === 'range' && p !== 2 && firstRangeId) return { label: 'Zeitbereich gesetzt', after: placeInTimeRange(item, item.date, firstRangeId), toast: false };
  if (mode === 'time' && p !== 3) {
    const at = clockTimeInRange(item, timeRanges, defaultDurationMin);
    return { label: 'Uhrzeit gesetzt', after: placeAtTime(item, item.date, at.startMin, at.durationMin), toast: false };
  }
  return undefined;
}

/** A range chip of „Zeit“ (needs a day). */
export function rangePick(item: Item, rangeId: Id): ItemPick | undefined {
  return item.date ? { label: 'Zeitbereich gesetzt', after: placeInTimeRange(item, item.date, rangeId), toast: false } : undefined;
}

/**
 * The busy days for a picker of `exceptId` (r13-g30, G30-E1): a day with at least one open item other than it; read from the store
 * once per month the picker shows (lazily, at its first cell), never subscribed – the window is open for a moment, a change
 * meanwhile shows the next time it opens. r13-kk1: the calendar's head has no own item and counts only the columns it shows
 * (`columns`; a hidden column's items stand in no day there).
 */
export function busyDays(exceptId?: Id, columns?: ReadonlySet<Id>): (date: IsoDate) => boolean {
  const months = new Map<string, ReadonlySet<IsoDate>>();
  return (date) => {
    const month = monthOf(date);
    let days = months.get(month);
    if (!days) {
      const { first, last } = monthRange(month);
      const items = Object.values(useAppStore.getState().items);
      days = datesWithItems(columns ? items.filter((i) => columns.has(i.columnId)) : items, first, last, exceptId);
      months.set(month, days);
    }
    return days.has(date);
  };
}
