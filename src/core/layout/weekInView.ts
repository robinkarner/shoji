// r14-wo (Auftrag runde14-1.0.2-teil-a, Paket WO; Robin N224 question 10: „Ich würde es synken“; Systemanalyse K12, E5): the
// „Woche im Blick“ – the one week the week board, the phone's board and the calendar share when the view changes. What each view
// counts as its week, and where the calendar stands in a week it is handed. The hand-over itself (one synchronous step with the
// navigation, V061) is core/domain/viewMemory handOver; the UI side registers the views (src/ui/app/viewMemory.ts registerWeekView).
// Pure TypeScript, deterministic: dates and weeks as strings, the local day („today“) read by the caller (todayLocal).

import { isoWeekOf, weekRange } from '../domain/isoWeek';
import type { IsoDate, IsoWeek } from '../domain/types';
import { pageFirst, type PagerMode } from './pager';

/** A row of the week board in its scroll content: its week, its top and its height (px, below the column heads). */
export interface WeekBand {
  week: IsoWeek;
  top: number;
  height: number;
}

/**
 * The week board's week in view (requirement 1): the topmost week row that is more than half visible below the column heads, the
 * area `scrollY` … `scrollY + viewH` in row coordinates. A row taller than the area counts once it fills more than half of the area
 * (more than half of it can never be seen). A row whose last few px still peek in at the top does not count. Without such a row
 * (no height yet) the row at the top edge, past the last row the last one; undefined without rows. One rule for the view switch
 * and the board's create commands without a field (r14-gf5 createTarget; until r14-wo `weekAtTop` there, with „at least half“).
 */
export function boardWeekInView(rows: readonly WeekBand[], scrollY: number, viewH: number): IsoWeek | undefined {
  const bottom = scrollY + Math.max(0, viewH);
  let atTop: IsoWeek | undefined;
  for (const r of rows) {
    const end = r.top + r.height;
    if (end <= scrollY) continue;
    atTop ??= r.week;
    if (r.top >= bottom) break;
    const seen = Math.min(end, bottom) - Math.max(r.top, scrollY);
    if (seen > Math.min(r.height, viewH) / 2) return r.week;
  }
  return atTop ?? rows.at(-1)?.week;
}

/**
 * The rows the board's window holds at `scrollY` (as its worklet derives it from the scroll): first and last index of the rows
 * that reach into `scrollY` … `scrollY + viewH`; undefined when none does.
 */
export function rowSpanAt(rows: readonly { top: number; height: number }[], scrollY: number, viewH: number): [number, number] | undefined {
  let first = -1;
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.top + r.height > scrollY && r.top < scrollY + viewH) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return first < 0 ? undefined : [first, last];
}

/** The calendar's week in view (requirement 1): the week of the first day shown – day, 3 days or week. */
export function calendarWeekInView(mode: PagerMode, anchor: IsoDate): IsoWeek {
  return isoWeekOf(pageFirst(mode, anchor));
}

/**
 * Where the calendar stands when it is handed `week` (requirement 2): today when today lies in that week, else the week's Monday.
 * Day and 3 days begin there; the week view shows the whole week either way, and a later switch to day or 3 days begins there too.
 */
export function calendarAnchorFor(week: IsoWeek, today: IsoDate): IsoDate {
  return isoWeekOf(today) === week ? today : weekRange(week).monday;
}

/**
 * The calendar's anchor as it mounts: what it remembered (or today) – unless a switch handed it another week before it mounted
 * (`arrival`); the same week keeps the remembered anchor.
 */
export function calendarStartAnchor(remembered: IsoDate, mode: PagerMode, arrival: IsoWeek | undefined, today: IsoDate): IsoDate {
  if (arrival === undefined || calendarWeekInView(mode, remembered) === arrival) return remembered;
  return calendarAnchorFor(arrival, today);
}
