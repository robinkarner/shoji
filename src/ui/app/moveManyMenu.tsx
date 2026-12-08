// „Verschieben nach …“ of the bar of the board's multiple choice (r13-u12, U12 requirement 4): the groups of the item menu's move
// (moveMenu.tsx) for several cards at once. Without the router (the board renders without one, BoardNative.test.tsx).

import { CalendarDays, CalendarX, Clock, Columns3, Pencil, SquareDashed } from 'lucide-react-native';

import { dayLabel } from '@/core/domain/isoWeek';
import { dayChoices, type MoveTarget, weekChoices, weekOffsetHint } from '@/core/domain/itemActions';
import { byOrderThenId } from '@/core/domain/order';
import { weekdayName } from '@/core/domain/slots';
import type { CategoryColorKey, Column, Id, Item, TimeRange } from '@/core/domain/types';
import type { ContextMenuItem, SubmenuRow } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useMoveWeekAsk } from '@/ui/state/itemUi';

import { MOVE_NEEDS_DAY as NEEDS_DAY, swatchIcon, weekMenuLabel } from './menuParts';

export interface MoveManyInput {
  /** The chosen items (in the order chosen; the last one gives the week list its middle). */
  items: readonly Item[];
  columns: readonly Column[];
  hiddenColumnIds: readonly Id[];
  timeRanges: readonly TimeRange[];
  cat: (key: CategoryColorKey) => string;
  /** After a row moved the cards (not „Andere …“, whose dialog moves later). */
  onMoved?: () => void;
  /** r13-g28 (web): the bar's button – the focus goes back there when the dialog of „Andere …“ closes without a move. */
  origin?: () => HTMLElement | null;
}

/**
 * „Verschieben nach …“ of the bar of the multiple choice (r13-u12, U12 requirement 4): the groups Woche, Spalte, Tag and Zeitbereich
 * for all chosen cards – each row ONE store action with ONE undo entry (moveItems). A row is checked when every card is there
 * already. The week list lies around the week of the card chosen last („Andere …“ asks a week number for all); the days are the
 * weekdays of each card's own week (with dates when all share one week); a time range only lands on cards with a day (the toast
 * names the others). No „Uhrzeit …“: one clock time for several cards is not a move.
 */
export function moveManyRows({ items, columns, hiddenColumnIds, timeRanges, cat, onMoved, origin }: MoveManyInput): ContextMenuItem[] {
  const ids = items.map((i) => i.id);
  const last = items[items.length - 1];
  if (!last) return [];
  const go = (target: MoveTarget) => () => {
    void useAppStore.getState().moveItems(ids, target);
    onMoved?.();
  };
  const all = (test: (it: Item) => boolean) => items.every(test);
  const oneWeek = all((it) => it.week === last.week);

  // r14-mw (E23): the groups are this menu's one level – their rows open none
  const weekList: SubmenuRow[] = weekChoices(last.week).map(({ week, offset }) => ({
    key: `week-${week}`,
    Icon: CalendarDays,
    label: weekMenuLabel(week),
    hint: oneWeek ? weekOffsetHint(offset) : undefined,
    checked: all((it) => it.week === week),
    onPress: go({ kind: 'week', week }),
  }));
  weekList.push({ key: 'week-other', Icon: Pencil, label: 'Andere …', accessibilityLabel: 'Andere Woche eingeben', ruleBefore: true, onPress: () => useMoveWeekAsk.getState().open(last.id, ids, origin?.()) });

  const hidden = new Set(hiddenColumnIds);
  const columnRows: SubmenuRow[] = [...columns]
    .sort(byOrderThenId)
    .filter((c) => !hidden.has(c.id) || items.some((it) => it.columnId === c.id))
    .map((c) => ({ key: `col-${c.id}`, Icon: swatchIcon(cat(c.colorKey)), label: c.name, checked: all((it) => it.columnId === c.id), onPress: go({ kind: 'column', columnId: c.id }) }));

  const dayRows: SubmenuRow[] = dayChoices(last.week).map(({ weekday, date }) => ({
    key: `day-${weekday}`,
    Icon: CalendarDays,
    label: oneWeek ? `${weekdayName(weekday)} · ${dayLabel(date)}` : weekdayName(weekday),
    checked: oneWeek && all((it) => it.date === date),
    onPress: go({ kind: 'day', weekday }),
  }));
  dayRows.push({ key: 'day-none', Icon: CalendarX, label: 'Kein Tag', checked: all((it) => !it.date), ruleBefore: true, onPress: go({ kind: 'day', weekday: null }) });

  const anyDay = items.some((it) => !!it.date);
  const rangeRows: SubmenuRow[] = [...timeRanges]
    .sort(byOrderThenId)
    // R14-SCHLUSS-N1: the bounds stand whole (`trail`), a long name gives way
    .map((tr) => ({ key: `range-${tr.id}`, Icon: Clock, label: tr.name, trail: `${tr.from}–${tr.to}`, checked: all((it) => it.timeRangeId === tr.id), onPress: go({ kind: 'timeRange', timeRangeId: tr.id }) }));
  rangeRows.push({ key: 'range-none', Icon: SquareDashed, label: 'Keiner', checked: all((it) => !it.timeRangeId), ruleBefore: rangeRows.length > 0, onPress: go({ kind: 'timeRange', timeRangeId: null }) });

  return [
    { key: 'move-week', Icon: CalendarDays, label: 'Woche', submenu: weekList },
    { key: 'move-column', Icon: Columns3, label: 'Spalte', submenu: columnRows },
    { key: 'move-day', Icon: CalendarDays, label: 'Tag', submenu: dayRows },
    anyDay
      ? { key: 'move-range', Icon: Clock, label: 'Zeitbereich', submenu: rangeRows }
      : { key: 'move-range', Icon: Clock, label: 'Zeitbereich', hint: NEEDS_DAY, accessibilityLabel: 'Zeitbereich – erst einen Tag wählen' },
  ];
}
