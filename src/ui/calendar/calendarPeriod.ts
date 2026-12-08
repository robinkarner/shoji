// The period the calendar shows (r14-kr3, E58): its days and its tray's week, for the menu „Ansicht“ – the menu lives at the app's
// root, the days in the calendar's tree. The calendar hands over a reader, nothing renders for it; the menu reads it while it is open.

import { type CalendarPeriod, doneInCalendar } from '@/core/domain/doneFilter';
import type { Item } from '@/core/domain/types';
import type { AppState } from '@/ui/state/appStore';

import { routineDaysOf, weekItemInDays, weeksOf } from './routineDays';

let read: (() => CalendarPeriod | null) | null = null;

/** The mounted calendar's reader; returns its removal (an effect's cleanup). */
export function registerCalendarPeriod(reader: () => CalendarPeriod | null): () => void {
  read = reader;
  return () => {
    if (read === reader) read = null;
  };
}

/** Done items in the calendar's period (0 without a calendar) – the number beside „Erledigte anzeigen“ in its menu. */
export function selectCalendarDoneCount(s: AppState): number {
  const period = read?.() ?? null;
  if (!period) return 0;
  const routine = routineDaysOf(s, weeksOf(period.days)).byDate;
  const items: Item[] = Object.values(s.items);
  for (const date of period.days) items.push(...(routine.get(date) ?? []));
  return doneInCalendar(items, period, s.settings.showHiddenInCalendar ? [] : s.settings.hiddenColumnIds, (it) => weekItemInDays(s, it));
}
