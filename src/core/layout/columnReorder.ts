// Reordering the board's columns by dragging a column head (r12s/p12; Robin N024, V049: Spalten umsortieren – „Spaltenkopf
// greifen, waagrecht ziehen, die anderen Köpfe und Lanes weichen per Feder aus“). Pure TypeScript, deterministic. The worklet
// functions run in the head's pan gesture and in the heads' reactions (UI thread natively, the JS thread in the web); they read
// module constants in their bodies only, never as parameter defaults (L-01).
//
// Geometry: the shown columns stand at fixed slots one `step` (column width + gap) apart. While a column is dragged by `dx`,
// its centre sits at the fractional slot `from + dx / step`; the target is the nearest slot, with a little hysteresis at the
// midpoints so a hand resting there does not make the neighbours flicker. The columns between the source and the target slot
// move one step towards the source – the gap travels with the hand.

import { byOrderThenId } from '../domain/order';
import type { Id } from '../domain/types';
import { COLUMN_GAP } from './breakpoints';

/** Hysteresis at the midpoint between two slots (px): the target changes once the centre is this far past the midpoint. */
export const COLUMN_DROP_HYSTERESIS = 12;
/** How far the dragged column may go beyond the first and the last slot (px) – a short give at the ends, not a free float. */
export const COLUMN_DRAG_OVERSHOOT = 24;

/** Distance between the left edges of two neighbouring shown columns. */
export function columnStep(columnWidth: number): number {
  'worklet';
  return columnWidth + COLUMN_GAP;
}

/**
 * Target slot (index among the shown columns) of the column dragged from `from` by `dx` px; `prev` is the target so far (−1 at
 * the start). Nearest slot to the column's centre, clamped to 0 … count − 1; once a target is set it changes only when the centre
 * is COLUMN_DROP_HYSTERESIS px past the midpoint to the next slot.
 */
export function columnDropIndex(from: number, dx: number, count: number, step: number, prev: number): number {
  'worklet';
  if (count <= 1 || step <= 0) return from;
  const pos = from + dx / step;
  let to = Math.round(pos);
  if (prev >= 0 && prev < count && to !== prev && Math.abs(pos - prev) < 0.5 + COLUMN_DROP_HYSTERESIS / step) to = prev;
  return Math.max(0, Math.min(count - 1, to));
}

/**
 * Offset of the column shown at `index` while the column from slot `from` hovers over slot `to`: the columns in between move one
 * step towards `from`, all others stay. The dragged column itself follows the hand (0 here). `from` < 0: no drag.
 */
export function columnShiftFor(index: number, from: number, to: number, step: number): number {
  'worklet';
  if (from < 0 || index === from) return 0;
  if (from < to && index > from && index <= to) return -step;
  if (to < from && index >= to && index < from) return step;
  return 0;
}

/** The hand's offset, limited so the dragged column stays within COLUMN_DRAG_OVERSHOOT px beyond the first and the last slot. */
export function clampColumnDrag(from: number, dx: number, count: number, step: number): number {
  'worklet';
  const min = -from * step - COLUMN_DRAG_OVERSHOOT;
  const max = (Math.max(1, count) - 1 - from) * step + COLUMN_DRAG_OVERSHOOT;
  return Math.max(min, Math.min(max, dx));
}

/** The shown columns of a published board layout: ids in their order, left edges, the common width. */
export interface ShownColumns {
  ids: readonly Id[];
  lefts: readonly number[];
  width: number;
}

/**
 * Offsets (old left − new left, per id) when the same shown columns – same ids, same width – only changed their order (undo or
 * redo of a move, the column manager's arrows, a sync): the board then moves every column from where it stood with its column
 * motion instead of letting the DOM reorder (a re-inserted element starts no CSS transition: some columns jumped, others
 * glided). null: no such pure reorder (other columns, other width, the same order).
 */
export function columnReorderOffsets(prev: ShownColumns | null, next: ShownColumns): Record<Id, number> | null {
  if (!prev || prev.width !== next.width || prev.ids.length !== next.ids.length) return null;
  if (prev.ids.every((id, i) => id === next.ids[i])) return null;
  const oldLeft = new Map(prev.ids.map((id, i) => [id, prev.lefts[i]]));
  const out: Record<Id, number> = {};
  for (let i = 0; i < next.ids.length; i++) {
    const before = oldLeft.get(next.ids[i]);
    if (before === undefined) return null;
    out[next.ids[i]] = before - next.lefts[i];
  }
  return out;
}

/** Same columns (by id), other sequence by `order`: a pure reorder of the column list (the store's columns before and after). */
export function columnsReordered(prev: readonly { id: Id; order: number }[], next: readonly { id: Id; order: number }[]): boolean {
  if (prev.length !== next.length) return false;
  const seq = (cols: readonly { id: Id; order: number }[]) => [...cols].sort(byOrderThenId).map((c) => c.id);
  const a = seq(prev);
  const b = seq(next);
  const ids = new Set(a);
  if (b.some((id) => !ids.has(id))) return false;
  return a.some((id, i) => id !== b[i]);
}

/**
 * Where a column lands in the FULL order (index into `allIds`, the ids sorted by `order`) when it is dragged to slot `to` among the
 * shown columns (`shownIds`, in their order). Hidden columns – and those the board has no room for – keep their places next to
 * their neighbours: the moved column goes right before the shown column that follows it in the new shown order, or, at the end
 * of the shown ones, right after the one before it. The result is the index in the order without the moved column, ready for
 * `moveColumnOrders`. Unknown ids: the current index (nothing moves).
 */
export function fullIndexForShownMove(allIds: readonly Id[], shownIds: readonly Id[], movedId: Id, to: number): number {
  const current = allIds.indexOf(movedId);
  if (current < 0 || !shownIds.includes(movedId)) return current;
  const shownRest = shownIds.filter((id) => id !== movedId);
  const allRest = allIds.filter((id) => id !== movedId);
  const at = Math.max(0, Math.min(Math.round(to), shownRest.length));
  const after = shownRest[at];
  if (after !== undefined) {
    const i = allRest.indexOf(after);
    if (i >= 0) return i;
  }
  const before = shownRest[at - 1];
  if (before !== undefined) {
    const i = allRest.indexOf(before);
    if (i >= 0) return i + 1;
  }
  return current;
}
