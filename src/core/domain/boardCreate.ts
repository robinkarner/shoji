// r14-al1 (Auftrag runde14-1.0.2-teil-d Paket AL1, E50; Systemanalyse SA-K3): an appointment made on the board or through the sheet
// „Neu“ gets a day and a clock time, as one made in the calendar („Termin“ means the same everywhere, E31) – before, it stood in its
// week without either. In the current week today, in any other the week's Monday, in a compartment of „Wochentage“ its day; from
// the next full hour where that day is today (the calendar's „+ Termin“, plusEventSpan: from 23:00 on 23:00–23:59), else from
// 09:00; the default duration. A task keeps no day, as before. Pure TypeScript, deterministic.

import { plusEventSpan } from './calendarCreate';
import { hhmmOf, isoWeekOf, weekDays } from './isoWeek';
import type { IsoDate, IsoWeek, Item } from './types';
import { MIN_DURATION_MIN } from './validate';

/** Where an appointment of another day than today begins (E50 „in einer anderen Woche 09:00“). */
export const BOARD_EVENT_START_MIN = 9 * 60;
/** The last minute of a day (23:59): nothing reaches past midnight. */
const DAY_LAST = 23 * 60 + 59;

/**
 * Day and clock time of a new appointment in `week` (E50). `nowMin` = minutes since midnight now, `durationMin` the default
 * duration (settings.defaultDurationMin), `day` the day a compartment gives (a weekday of „Wochentage“, today in „Heute“) – it wins.
 */
export function boardEventPlace(week: IsoWeek, today: IsoDate, nowMin: number, durationMin: number, day?: IsoDate): Pick<Item, 'date' | 'start' | 'end'> {
  const date = day ?? (isoWeekOf(today) === week ? today : weekDays(week)[0]);
  if (date === today) {
    const { startMin, endMin } = plusEventSpan(nowMin, durationMin);
    return { date, start: hhmmOf(startMin), end: hhmmOf(endMin) };
  }
  const end = Math.min(DAY_LAST, BOARD_EVENT_START_MIN + Math.max(MIN_DURATION_MIN, Math.round(durationMin)));
  return { date, start: hhmmOf(BOARD_EVENT_START_MIN), end: hhmmOf(end) };
}
