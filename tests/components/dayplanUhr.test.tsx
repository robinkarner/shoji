// Nachbesserung r14-tp3 (R14-TP3-B5; Auftrag runde14-1.1-tagesplan Paket TP3 requirement 5, „Für alle Pakete“ 7; GEMEINSAM
// „Prüftiefe“ (4)): the day plan's clock (src/ui/dayplan/dayNow.ts useDayNowClock) ticks only while the day plan is shown and the
// app is in front – Jest's fake timers, the AppState listener held by the test (as draftsOnLeave.test.tsx):
// - hidden: no tick after 30 s and more, no timer at all;
// - shown: a tick every 30 s (the minute moves on);
// - „background“ (and „inactive“) clears the interval – no tick while away; „active“ reads the minute at once and runs again;
// - hidden again clears it, shown again reads the minute at once.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { nowMinutesLocal } from '@/core/domain/isoWeek';
import { DAY_TICK_MS, dayNowMinute, subscribeDayNow, useDayNowClock } from '@/ui/dayplan/dayNow';

/** The AppState listeners the clock registered. */
const appState: ((s: AppStateStatus) => void)[] = [];
/** How often the clock told its listeners of a new minute. */
let heard = 0;
let off: (() => void) | undefined;

const tellApp = (s: AppStateStatus) => act(() => {
  for (const fn of [...appState]) fn(s);
});
const advance = (ms: number) => act(() => {
  jest.advanceTimersByTime(ms);
});

beforeAll(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, fn: (s: AppStateStatus) => void) => {
    appState.push(fn);
    return { remove: () => appState.splice(appState.indexOf(fn), 1) };
  }) as never);
});

afterAll(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  jest.setSystemTime(new Date(2026, 9, 9, 10, 0, 0));
  heard = 0;
  off = subscribeDayNow(() => {
    heard += 1;
  });
});

afterEach(() => {
  off?.();
  jest.useRealTimers();
});

describe('r14-tp3: the day plan’s clock ticks only shown and in front (useDayNowClock)', () => {
  it('hidden: no tick after 30 s and more, no timer', async () => {
    const before = dayNowMinute();
    const { unmount } = await renderHook(() => useDayNowClock(false));
    expect(jest.getTimerCount()).toBe(0);
    await advance(DAY_TICK_MS);
    await advance(3 * DAY_TICK_MS);
    expect(heard).toBe(0);
    expect(dayNowMinute()).toBe(before);
    expect(appState).toHaveLength(0);
    await unmount();
  });

  it('shown: one timer, a tick every 30 s; „background“ clears it, „active“ reads at once and runs again', async () => {
    const { unmount } = await renderHook(() => useDayNowClock(true));
    // shown: read at once, before the paint
    expect(dayNowMinute()).toBe(nowMinutesLocal(new Date()));
    expect(jest.getTimerCount()).toBe(1);
    heard = 0;
    await advance(2 * DAY_TICK_MS);
    expect(heard).toBe(1);
    expect(dayNowMinute()).toBe(10 * 60 + 1);
    // in the background: no timer, no tick for minutes
    await tellApp('background');
    expect(jest.getTimerCount()).toBe(0);
    jest.setSystemTime(new Date(2026, 9, 9, 10, 5, 0));
    await advance(6 * DAY_TICK_MS);
    expect(heard).toBe(1);
    expect(dayNowMinute()).toBe(10 * 60 + 1);
    // „inactive“ (the iPad's app switcher) does not start it either
    await tellApp('inactive');
    expect(jest.getTimerCount()).toBe(0);
    // back in front: the minute at once, without waiting for the timer, and the timer again
    await tellApp('active');
    expect(heard).toBe(2);
    expect(dayNowMinute()).toBe(nowMinutesLocal(new Date()));
    expect(jest.getTimerCount()).toBe(1);
    await unmount();
    // unmounted: the timer and the listener are gone
    expect(jest.getTimerCount()).toBe(0);
    expect(appState).toHaveLength(0);
  });

  it('hidden again clears the timer; shown again reads the minute at once', async () => {
    const { rerender, unmount } = await renderHook((p: { shown: boolean }) => useDayNowClock(p.shown), { initialProps: { shown: true } });
    expect(jest.getTimerCount()).toBe(1);
    await rerender({ shown: false });
    expect(jest.getTimerCount()).toBe(0);
    heard = 0;
    await advance(4 * DAY_TICK_MS);
    expect(heard).toBe(0);
    await rerender({ shown: true });
    expect(heard).toBe(1);
    expect(dayNowMinute()).toBe(nowMinutesLocal(new Date()));
    expect(jest.getTimerCount()).toBe(1);
    await unmount();
  });
});
