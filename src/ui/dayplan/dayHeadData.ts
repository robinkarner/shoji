// What the day plan's head shows, read from the store (r14-tp2, Paket TP2, TP-E5 and TP-E12): the week strip's points, the day's
// progress and – for the menu „Ansicht“ – the number of done ones (TP-E11). One pass over the items through the core's dayParts
// (r14-tp1), the routine days of the day's week from the calendar's cache (routineDays.ts). The prototype subscribed its whole day
// (DayBody: a store subscription per list, rendered on every change anywhere); here one selector returns the same object while what
// the head shows stays the same, and while the day plan is hidden it returns the last one without reading anything (Paket TP2
// requirement 6: a hidden day plan renders 0 times for a change on the board).

import { useCallback, useRef } from 'react';

import { type RoutineDay } from '@/core/dayplan/dayEntry';
import { doneCountOf } from '@/core/dayplan/dayHead';
import { type DayDots, dayParts, type DayProgress, progressOf, weekDots } from '@/core/dayplan/dayParts';
import { isoWeekOf } from '@/core/domain/isoWeek';
import type { IsoDate, IsoWeek, Item } from '@/core/domain/types';
import { type RoutineDayItem, routineDaysOf, weekItemInDays } from '@/ui/calendar/routineDays';
import { type AppState, selectVisibleColumns, useAppStore } from '@/ui/state/appStore';

import { shownDayNow } from './dayPlanDay';

/** The head's numbers of one day. */
export interface DayHead {
  week: IsoWeek;
  dots: readonly DayDots[];
  progress: DayProgress;
  /** The done ones of the day (TP-E11, the menu's count). */
  done: number;
}

/** A routine day of the calendar as the core reads it (core/dayplan/dayEntry RoutineDay; the timeline shares it, daySource.ts). */
export function routineDayOf(it: RoutineDayItem): RoutineDay {
  const d = it.routineDay;
  const out: RoutineDay = { id: it.id, title: it.title, columnId: it.columnId, date: d.date, done: !d.event && d.doneAt !== undefined, event: d.event, order: d.order };
  if (it.start !== undefined) out.start = it.start;
  if (it.end !== undefined) out.end = it.end;
  if (it.timeRangeId !== undefined) out.timeRangeId = it.timeRangeId;
  return out;
}

/** The head of `day` (at most `dotsMax` places per day of the strip) – one pass over the items. */
export function dayHeadOf(s: AppState, day: IsoDate, dotsMax: number): DayHead {
  const week = isoWeekOf(day);
  const routine = routineDaysOf(s, [week]);
  const routineDays: RoutineDay[] = [];
  for (const list of routine.byDate.values()) for (const it of list) routineDays.push(routineDayOf(it));
  const columns = selectVisibleColumns(s);
  const parts = dayParts({
    day,
    today: s.today,
    items: Object.values(s.items) as Item[],
    routineDays,
    columns,
    ranges: s.timeRanges,
    showDone: !s.settings.hideDone,
    inDays: (it) => weekItemInDays(s, it),
  });
  return { week, dots: weekDots(parts, columns, dotsMax), progress: progressOf(parts), done: doneCountOf(parts) };
}

/** The menu's count (TP-E11): the done ones of the day shown – read only while the menu is open. */
export function selectDayplanDoneCount(s: AppState): number {
  return dayHeadOf(s, shownDayNow(), 1).done;
}

/** What the head reads of the store: while each is the same object, nothing is computed again. */
function inputsOf(s: AppState): readonly unknown[] {
  return [s.items, s.seriesSections, s.seriesDays, s.columns, s.settings.hiddenColumnIds, s.settings.hideDone, s.timeRanges, s.today];
}

const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Two heads that look the same (the points, the numbers). */
function sameHead(a: DayHead, b: DayHead): boolean {
  return a.week === b.week && a.done === b.done && JSON.stringify(a.progress) === JSON.stringify(b.progress) && JSON.stringify(a.dots) === JSON.stringify(b.dots);
}

/**
 * Hook: the head of `day`. `active`: the day plan is the shown view – hidden, the last head stays without reading the store (0 renders
 * for a change elsewhere); shown again, it is read once in that same commit.
 */
export function useDayHead(day: IsoDate, active: boolean, dotsMax: number): DayHead {
  const cache = useRef<{ key: string; inputs: readonly unknown[]; head: DayHead } | null>(null);
  const select = useCallback(
    (s: AppState): DayHead => {
      const prev = cache.current;
      const key = `${day}|${dotsMax}`;
      if (prev && (!active || (prev.key === key && sameList(prev.inputs, inputsOf(s))))) return prev.head;
      const fresh = dayHeadOf(s, day, dotsMax);
      const head = prev && sameHead(prev.head, fresh) ? prev.head : fresh;
      cache.current = { key, inputs: inputsOf(s), head };
      return head;
    },
    [day, active, dotsMax],
  );
  return useAppStore(select);
}
