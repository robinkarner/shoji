// The calendar's sideways wheel (r14-kr1, E55; docs/runde13/n195/SPEZ-N195.md §9.4; Robin N195 „wenn man auf Stunden geht,
// funktioniert einfach das Kalenderwoche switchen nicht mehr“): a sideways swipe on the trackpad, a tilted or a thumb wheel, or
// Umschalt + wheel pages the calendar by one step. Pure rules; the web hook is src/ui/calendar/useWeekWheel.web.ts.
//
// - Way: the wheel events add up; from CALENDAR_WHEEL_STEP_PX (60) on it is one step, to the right = forward.
// - One swipe is one step: after a step everything counts as its swing until CALENDAR_WHEEL_PAUSE_MS (120) without a wheel event.
// - What was collected and did not reach a step is forgotten: when the hand turns back, when it scrolls up or down in between (a
//   trackpad's scroll always drifts a little sideways), or after CALENDAR_WHEEL_FORGET_MS. Shorter than that it stays, so two slow
//   notches of a wheel that reports less than 60 px each still page.

/** From this way on it is a step (px). */
export const CALENDAR_WHEEL_STEP_PX = 60;
/** After a step the wheel counts again once it was quiet this long (ms). */
export const CALENDAR_WHEEL_PAUSE_MS = 120;
/** Collected way that led to no step counts this long (ms). */
export const CALENDAR_WHEEL_FORGET_MS = 600;

/** Where the wheel stands between two events. */
export interface CalendarWheelRun {
  /** Collected way (px, right = positive). */
  way: number;
  /** Time of the last event (ms). */
  at: number;
  /** The swipe already paged: the rest of it is its swing. */
  paged: boolean;
}

/** Nothing collected yet. */
export const CALENDAR_WHEEL_REST: CalendarWheelRun = { way: 0, at: Number.NEGATIVE_INFINITY, paged: false };

/**
 * The sideways way of a wheel event (px): deltaX where it is the larger part; with Umschalt the wheel's own way (Chrome already
 * hands it over as deltaX, other browsers as deltaY). 0 = the event scrolls up or down.
 */
export function sidewaysWheelWay(deltaX: number, deltaY: number, shift: boolean): number {
  if (Math.abs(deltaX) > Math.abs(deltaY)) return deltaX;
  return shift ? deltaY : 0;
}

/** One wheel event of the sideways way `way` (0 = up or down) at `now`: the new state, and the step it makes (0 = none). */
export function calendarWheelStep(run: CalendarWheelRun, way: number, now: number): { run: CalendarWheelRun; dir: -1 | 0 | 1 } {
  const quiet = now - run.at;
  if (run.paged && quiet < CALENDAR_WHEEL_PAUSE_MS) return { run: { way: 0, at: now, paged: true }, dir: 0 };
  const kept = quiet <= CALENDAR_WHEEL_FORGET_MS && Math.sign(run.way) === Math.sign(way) ? run.way : 0;
  const sum = kept + way;
  if (Math.abs(sum) < CALENDAR_WHEEL_STEP_PX) return { run: { way: sum, at: now, paged: false }, dir: 0 };
  return { run: { way: 0, at: now, paged: true }, dir: sum > 0 ? 1 : -1 };
}
