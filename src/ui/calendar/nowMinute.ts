// The calendar's now minute (r14-gl7 Nachbesserung, R14-GL7-B1; KP-3): one value for the now line. The clock (NowClock in
// Calendar.tsx) sets it while the calendar is shown – at once when it comes into view, then on each full minute; only the now line
// and its dot of today's column read it (NowLine, NowDot in DayColumn.tsx). A tick, or a switch back into view after a minute, renders
// those two and nothing else – before, the minute was state of Calendar: each tick rendered the whole calendar, and the switch back
// rendered it a second time before the paint.

import { useSyncExternalStore } from 'react';

import { nowMinutesLocal } from '@/core/domain/isoWeek';

let minute = nowMinutesLocal(new Date());
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const read = (): number => minute;
const none = (): number => -1;

/** Set the now minute (minutes since local midnight); readers render only when it changes. */
export function setNowMinute(next: number): void {
  if (next === minute) return;
  minute = next;
  for (const fn of listeners) fn();
}

/** The now minute for a day whose now line `on` shows (today), else −1 – a day without the line never renders for the clock. */
export function useNowMinute(on: boolean): number {
  const get = on ? read : none;
  return useSyncExternalStore(subscribe, get, get);
}
