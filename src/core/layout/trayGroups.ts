// The calendar's tray in groups (r14-kr2, Auftrag runde14-1.0.2-teil-d Paket KR2, E57 (3); Robin N310 to N211): every column the filter
// shows has its group with „+ Aufgabe“ and „Kategorien …“ – first the columns with elements, then those without, each in the order of
// the columns. Kept apart on purpose:
// - `filled` are the groups as before r14-kr2. Only they are packs to sort in (Calendar trayPlan); an empty column is no place to
//   sort in.
// - Two lists, never one: in one keyed list a column that fills during a drag would move in front of the lifted chip's group, React
//   would then move that group's node (remove and insert), and the browser would end the drag (a lost pointer capture). As its own
//   list the filled groups keep their order – the columns' – whatever fills or empties around them.
// Überholt durch r14-kr2: a column without elements had no group, so no way to add to it.

import type { Column, Id } from '../domain/types';

/** Room kept under a new chip the list scrolls to, and over one that is not its group's first (the chip before it stays in view). */
export const TRAY_REVEAL_MARGIN = 56;
/** Room kept over the head of a group whose first chip the list scrolls to. */
export const TRAY_REVEAL_EDGE = 4;
/** Up to this far under its group's head a chip is the group's first (the gap is 6 px, TRAY_GAP). */
const FIRST_CHIP_REACH = 8;

/** A view's place in the list's content. */
export interface TraySpan {
  top: number;
  height: number;
}

/**
 * Where the tray's list scrolls to when „+ Aufgabe“ made an element that is not whole in view – or null where it is: the new chip
 * goes to the end of its column's elements, and a column that was empty moves up among the filled ones, so it may lie far from the
 * button that was pressed. `head`: the group's head as measured (name and buttons) – the group's first chip comes into view together
 * with it (Nachbesserung r14-kr2, R14-KR2-B1: with a fixed room for the mouse's head the column's name was cut at the touch, where
 * the head is higher, and with a name of two lines). `scrollY`/`viewHeight`: the list's scroll position and visible height.
 */
export function trayRevealY(chip: TraySpan, head: TraySpan | null, scrollY: number, viewHeight: number): number | null {
  if (!(viewHeight > 0)) return null;
  const first = head !== null && chip.top - (head.top + head.height) <= FIRST_CHIP_REACH;
  const start = first ? head.top : chip.top;
  const end = chip.top + chip.height;
  if (start >= scrollY && end <= scrollY + viewHeight) return null;
  const above = Math.max(0, start - (first ? TRAY_REVEAL_EDGE : TRAY_REVEAL_MARGIN));
  // in a view too low for both the head's top goes first
  return above < scrollY ? above : Math.min(above, end + TRAY_REVEAL_MARGIN - viewHeight);
}

/** A column with the tray's elements of it, in their order. */
export interface TrayGroup<I extends { columnId: Id }> {
  column: Column;
  items: I[];
}

export interface TrayGroups<I extends { columnId: Id }> {
  /** The columns with elements. */
  filled: TrayGroup<I>[];
  /** The columns without, shown after them. */
  empty: Column[];
}

/** The tray's groups: `columns` in their order (the visible ones), `items` the elements it lists, `filter` one column or all. */
export function trayGroupsOf<I extends { columnId: Id }>(columns: readonly Column[], items: readonly I[], filter: Id | 'all'): TrayGroups<I> {
  const byColumn = new Map<Id, I[]>();
  for (const it of items) {
    const list = byColumn.get(it.columnId);
    if (list) list.push(it);
    else byColumn.set(it.columnId, [it]);
  }
  const filled: TrayGroup<I>[] = [];
  const empty: Column[] = [];
  for (const column of columns) {
    const list = byColumn.get(column.id);
    // a lifted element of another column than the filter's stays listed (the calendar keeps its chip mounted while it is dragged)
    if (list) filled.push({ column, items: list });
    else if (filter === 'all' || filter === column.id) empty.push(column);
  }
  return { filled, empty };
}
