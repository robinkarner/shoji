// „Verschieben nach …“ of the item menu (r12c/p18, Konzept §9 „Verschieben nach …“). r14-mw (E23, E25; Robin N222 „So kleine Menüs
// dann verschachtelt“, N237; überholt: the submenu of five groups Woche › Spalte › Tag › Zeitbereich › Uhrzeit …): one row without
// a submenu – a press closes the menu and opens the sheet „Verschieben nach“ (MoveSheet.tsx) at the element, with all its targets
// at once. The groups' rows stay for the pinboard's field window at an item card (CanvasCardMenu `from: 'fields'`, E23: one level):
// Woche (the item's own and four either side, „Andere …“ with a week number), Spalte (the visible columns, the item's own checked),
// Tag (Mo–So of its week, „Kein Tag“), Zeitbereich (only with a day). Every choice is one store action with one undo entry
// (moveItem); the compartment follows the date (withCanonicalSlots in applyAction). Rows that need a day say so instead of vanishing.

import { CalendarDays, CalendarX, Clock, MoveRight, Pencil, SquareDashed } from 'lucide-react-native';

import { dayLabel } from '@/core/domain/isoWeek';
import { dayChoices, type MoveTarget, weekChoices, weekOffsetHint } from '@/core/domain/itemActions';
import { byOrderThenId } from '@/core/domain/order';
import { weekdayName } from '@/core/domain/slots';
import type { CategoryColorKey, Column, Id, Item, TimeRange } from '@/core/domain/types';
import type { MoveSheetAnchor } from '@/core/layout/moveSheet';
import { type ContextMenuItem, type SubmenuRow } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useMoveSheet, useMoveWeekAsk } from '@/ui/state/itemUi';

import { MOVE_NEEDS_DAY, swatchIcon, weekMenuLabel } from './menuParts';

export { swatchIcon };

export interface MoveMenuInput {
  item: Item;
  /** Columns in their order; the hidden ones are left out (their cards are not on the board), but the item's own stays. */
  columns: readonly Column[];
  hiddenColumnIds: readonly Id[];
  timeRanges: readonly TimeRange[];
  /** Colour of a category key in the current theme. */
  cat: (key: CategoryColorKey) => string;
  /** A finger: no keyboard, so the rows carry no key hints (Alt+1 …). */
  touch: boolean;
  /** r13-g28 (web): what opened the menu – the focus goes back there when the dialog of „Andere …“ closes. */
  origin?: () => HTMLElement | null;
}

/** Where the sheet of „Verschieben nach …“ opens: read when the row is pressed (the element may have moved since the menu opened). */
export interface MoveSheetPlace {
  anchor?: MoveSheetAnchor;
  returnTo?: HTMLElement | null;
}

/**
 * The week list of an item: its own week checked and four either side with their distance, „Andere …“ with a week number (the
 * dialog in ItemDialogs). Since r14-mw only the pinboard's field window at an item card („Woche ›“, E23); the sheet has its week bar
 * (MoveWeekBar). Each row one moveItem, one undo entry, the toast names the week.
 */
export function weekRows(item: Pick<Item, 'id' | 'week'>, origin?: () => HTMLElement | null): SubmenuRow[] {
  const id = item.id;
  const rows: SubmenuRow[] = weekChoices(item.week).map(({ week, offset }) => ({
    key: `week-${week}`,
    Icon: CalendarDays,
    label: weekMenuLabel(week),
    hint: weekOffsetHint(offset),
    checked: offset === 0,
    onPress: () => void useAppStore.getState().moveItem(id, { kind: 'week', week }),
  }));
  rows.push({ key: 'week-other', Icon: Pencil, label: 'Andere …', accessibilityLabel: 'Andere Woche eingeben', ruleBefore: true, onPress: () => useMoveWeekAsk.getState().open(id, undefined, origin?.()) });
  return rows;
}

/** The groups for `input.item` – the pinboard's window at an item card (r13-u3 requirement 3). */
export interface MoveGroups {
  columnRows: SubmenuRow[];
  dayRows: SubmenuRow[];
  rangeRows: SubmenuRow[];
  /** The item has a day: Zeitbereich applies. */
  hasDay: boolean;
}

export { MOVE_NEEDS_DAY };

export function moveGroups({ item, columns, hiddenColumnIds, timeRanges, cat, touch }: MoveMenuInput): MoveGroups {
  const id = item.id;
  const go = (target: MoveTarget) => () => void useAppStore.getState().moveItem(id, target);
  const hasDay = !!item.date;

  const hidden = new Set(hiddenColumnIds);
  const columnRows: SubmenuRow[] = [...columns]
    .sort(byOrderThenId)
    .filter((c) => !hidden.has(c.id) || c.id === item.columnId)
    .map((c) => ({ key: `col-${c.id}`, Icon: swatchIcon(cat(c.colorKey)), label: c.name, checked: c.id === item.columnId, onPress: go({ kind: 'column', columnId: c.id }) }));

  const dayRows: SubmenuRow[] = dayChoices(item.week).map(({ weekday, date }) => ({
    key: `day-${weekday}`,
    Icon: CalendarDays,
    label: `${weekdayName(weekday)} · ${dayLabel(date)}`,
    hint: touch ? undefined : `Alt+${weekday}`,
    checked: item.date === date,
    onPress: go({ kind: 'day', weekday }),
  }));
  dayRows.push({ key: 'day-none', Icon: CalendarX, label: 'Kein Tag', hint: touch ? undefined : 'Alt+0', checked: !item.date, ruleBefore: true, onPress: go({ kind: 'day', weekday: null }) });

  const rangeRows: SubmenuRow[] = [...timeRanges]
    .sort(byOrderThenId)
    // R14-SCHLUSS-N1: the bounds stand whole (`trail`), a long name gives way
    .map((tr) => ({ key: `range-${tr.id}`, Icon: Clock, label: tr.name, trail: `${tr.from}–${tr.to}`, checked: item.timeRangeId === tr.id, onPress: go({ kind: 'timeRange', timeRangeId: tr.id }) }));
  rangeRows.push({
    key: 'range-none',
    Icon: SquareDashed,
    label: 'Keiner',
    // without a range (a clock time or none) this is where the item is – checked, and a press changes nothing like every other
    // checked row (moveItem: false); with a range it takes the range away (P18-B1)
    checked: !item.timeRangeId,
    ruleBefore: rangeRows.length > 0,
    onPress: go({ kind: 'timeRange', timeRangeId: null }),
  });
  return { columnRows, dayRows, rangeRows, hasDay };
}

/**
 * The row „Verschieben nach …“ (r14-mw, E23, E25): no submenu – the menu closes and the sheet „Verschieben nach“ opens for the item,
 * at the place `at()` names when the row is pressed (the element: E24).
 */
export function moveToRow(itemId: Id, at: () => MoveSheetPlace): ContextMenuItem {
  return {
    key: 'move',
    Icon: MoveRight,
    label: 'Verschieben nach …',
    ruleBefore: true,
    onPress: () => useMoveSheet.getState().open({ itemId, ...at() }),
  };
}
