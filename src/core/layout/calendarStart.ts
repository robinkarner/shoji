// Start of the calendar's view (r14-ka1, E14; Robin N235 Frage 1 „Woche. Du brauchst nicht überlegen, mach einfach“, Ansatz A R4):
// Tag | 3 Tage | Woche can be chosen in every format; without a choice in the session the calendar begins with the week where
// each of its days keeps at least WEEK_DAY_MIN px, else with three days. A day of the week: the grid without the safe area's sides,
// minus the strip of the ranges (E12) and its 1-px line, by seven – reckoned without an open side panel (the details or the tray
// bar do not change the start). 844 × 390 (iPhone across), 780 and 820 at the iPad → week; 590 (Split View), 390 and 360 → 3 days.
// Überholt durch E14: „Tag“ als Start am Handy und „Woche“ ab 768 px (calendar.tsx bis r14-ka1, mode={isMobile ? 'day' : 'week'}).

import { rangeStripWidth } from './timeRangeLayout';

/** A day of the week keeps at least this many px for the week to start (E14, A R4). */
export const WEEK_DAY_MIN = 88;

/** The view the calendar starts with (E14): the week or three days, never one day. */
export type CalendarStartView = 'week' | '3day';

export interface CalendarStartInput {
  /** The window's width, px. */
  width: number;
  /** The safe area's sides (notch), px. */
  insetLeft?: number;
  insetRight?: number;
  /** The pointer: the strip is 44 px at the touch, 36 with a mouse (E12). */
  touch: boolean;
}

/** One day's width in the week (E14): (grid without safe sides − strip − 1 px) / 7. */
export function weekDayWidth(input: CalendarStartInput): number {
  const grid = input.width - (input.insetLeft ?? 0) - (input.insetRight ?? 0);
  return (grid - rangeStripWidth(input.touch) - 1) / 7;
}

/** The view the calendar starts with in this window (E14): the week where each day keeps WEEK_DAY_MIN px, else three days. */
export function calendarStartView(input: CalendarStartInput): CalendarStartView {
  return weekDayWidth(input) >= WEEK_DAY_MIN ? 'week' : '3day';
}
