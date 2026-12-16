// Natively there is no wheel: a finger swipes the calendar's pages (useCalendarDrag). Web variant: useWeekWheel.web.ts.

import type { RefObject } from 'react';
import type { View } from 'react-native';
import type { StoreApi } from 'zustand';

import type { CalendarGestureUi } from './useCalendarDrag';

export interface WeekWheelOptions {
  /** The calendar's grid: date bar, all-day row and day body (never the tray). */
  targetRef: RefObject<View | null>;
  /** The calendar's running gestures (creating, an edge, the page under the mouse): meanwhile the wheel pages nothing. */
  gestures: StoreApi<CalendarGestureUi>;
  /** One step back or forward – the way of ‹ ›. */
  onStep: (dir: -1 | 1) => void;
}

export function useWeekWheel(_options: WeekWheelOptions): void {}
