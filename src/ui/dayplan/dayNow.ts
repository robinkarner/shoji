// The day plan's clock (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3 requirement 5; „Für alle Pakete“ 7): one tick every 30 s,
// only while the day plan is the shown view and the app is in front (natively AppState, in the web visibilitychange through
// react-native-web). The minute lives in a small store of its own, read only by the day's source (daySource.ts) – a tick that changes
// the minute reaches the rows that show it (the now line, the running block), never the page; the calendar's now minute
// (calendar/nowMinute.ts) stays the calendar's, so a hidden calendar never renders for this clock. Taken from the prototype's
// useNowMinutes (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx) – without its parameter ?jetzt= (tests fix the browser's clock,
// Jest its fake timers, „Für alle Pakete“ 9) and without its state in the page (each tick rendered the whole day).

import { useLayoutEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { nowMinutesLocal } from '@/core/domain/isoWeek';

/** The tick (ms, TP3 requirement 5). */
export const DAY_TICK_MS = 30_000;

let minute = nowMinutesLocal(new Date());
const listeners = new Set<() => void>();

/** Subscribe to a change of the minute (the day's source). */
export function subscribeDayNow(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The minute of the day the clock read last. */
export function dayNowMinute(): number {
  return minute;
}

/** Read the clock now; listeners hear only a change of the minute. */
export function tickDayNow(): void {
  const next = nowMinutesLocal(new Date());
  if (next === minute) return;
  minute = next;
  for (const fn of listeners) fn();
}

// the web spec reads the clock at once after it moved the browser's (tagesplan-zeitstrahl.spec.ts: the renders of one tick), as the
// timer would within 30 s
if (Platform.OS === 'web') (globalThis as unknown as { __appDayTick?: () => void }).__appDayTick = tickDayNow;

/**
 * Hook of the page: the clock runs while `shown` (the day plan is the shown view) and the app is in front. Shown again or back in
 * front it reads the minute at once, before the paint.
 */
export function useDayNowClock(shown: boolean): void {
  useLayoutEffect(() => {
    if (!shown) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const run = () => {
      if (timer !== undefined) return;
      tickDayNow();
      timer = setInterval(tickDayNow, DAY_TICK_MS);
    };
    const halt = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') run();
    const sub = AppState.addEventListener('change', (state) => (state === 'active' ? run() : halt()));
    return () => {
      halt();
      sub.remove();
    };
  }, [shown]);
}
