// The day close of the day plan (r14-tp1, Paket TP1 requirement 1, TP-E8, V1093): when it opens, what it lists – done and open –
// and „Rest auf morgen“. Open are the day's open tasks, „seit …“ ones included; not appointments, not routine days and on today not
// what begins later. A past day has no day close. Taken from the prototype's DayClose lists (Zweig varianten/tagesplan, 5399ce25,
// DayPlanA2.tsx) and corrected: it opens when the last time range begins (without ranges at 18:00) instead of a fixed 18:00, and
// „Rest auf morgen“ works on Sunday too (dayActions tomorrowPlan). Pure TypeScript, deterministic.

import { durationOf } from '../domain/duration';
import { minutesOf } from '../domain/isoWeek';
import type { Id, Item, TimeRange } from '../domain/types';
import { type DayPlan, staysInWeek, tomorrowPlan } from './dayActions';
import { CLOSE_DEFAULT_MIN, type DayClock, type DayEntry, startMinOf } from './dayEntry';
import type { DayParts } from './dayParts';

/** The minute the day close opens by itself: the start of the latest range (V1093), without ranges 18:00. */
export function closeOpensAt(ranges: readonly Pick<TimeRange, 'from'>[]): number {
  let at: number | undefined;
  for (const r of ranges) {
    const m = minutesOf(r.from);
    if (at === undefined || m > at) at = m;
  }
  return at ?? CLOSE_DEFAULT_MIN;
}

/** Whether the day close stands at all (not on a past day) and whether it is open by itself (today from closeOpensAt on). */
export function dayCloseState(clock: DayClock, ranges: readonly Pick<TimeRange, 'from'>[]): { visible: boolean; open: boolean } {
  return { visible: !clock.past, open: clock.now !== undefined && clock.now >= closeOpensAt(ranges) };
}

export interface DayCloseLists {
  /** Done tasks and routine days of the day. */
  done: DayEntry[];
  /** Open tasks of the day („seit …“ ones too); not appointments, routine days, nor on today what begins later. */
  open: DayEntry[];
  /** Minutes of the done ones (their durations). */
  doneMin: number;
}

export function dayCloseLists(parts: Pick<DayParts, 'counted'>, clock: DayClock): DayCloseLists {
  const lists: DayCloseLists = { done: [], open: [], doneMin: 0 };
  for (const e of parts.counted) {
    if (e.event) continue;
    if (e.done) {
      lists.done.push(e);
      lists.doneMin += durationOf(e) ?? 0;
      continue;
    }
    if (!e.item) continue;
    const s = startMinOf(e);
    if (clock.now !== undefined && s !== undefined && s > clock.now) continue;
    lists.open.push(e);
  }
  return lists;
}

/** How many open tasks „Rest auf morgen“ moves (an item of a series stays in its week on Sunday). */
export function restCount(lists: Pick<DayCloseLists, 'open'>, clock: DayClock): number {
  return lists.open.filter((e) => e.item && !staysInWeek(e.item, clock.day)).length;
}

/** „Rest auf morgen“: the open tasks to the next day as ONE undo entry (tomorrowPlan; `store`: every item, for the new keys). */
export function restPlan(lists: Pick<DayCloseLists, 'open'>, clock: DayClock, store: Record<Id, Item>): DayPlan | undefined {
  const items = lists.open.map((e) => e.item).filter((it): it is Item => it !== undefined);
  return items.length > 0 ? tomorrowPlan(items, clock.day, store) : undefined;
}
