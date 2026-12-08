// "Erledigte ausblenden" on the board (r12s/p07, E-07 default A: the toggle shows how many it hides). Pure TypeScript,
// deterministic: which done items the filter takes away from the board's rows.
// r13-u6 (U-E10): the filter takes done TASKS only – an appointment is never done and stays standing, even one that came with a
// done mark all the same (an old copy); one rule for the board, the phone, the calendar and the store (hiddenAsDone).

import { isEvent } from './itemKind';
import { compareWeeks } from './isoWeek';
import type { Id, IsoDate, IsoWeek, Item } from './types';

/**
 * The item reads as done – struck through in ink2 at the card, the calendar block, the tray chip and the ghost; left out of the
 * counts of open items: a done task. An appointment never, also one with a done mark all the same (R13-U6-B2: an old copy, an
 * import, a device without U6).
 */
export function shownDone(item: Pick<Item, 'doneAt' | 'kind'>): boolean {
  return !!item.doneAt && !isEvent(item);
}

/** The item is one „Erledigte ausblenden“ takes away: one that reads as done (never an appointment, r13-u6). */
export function hiddenAsDone(item: Pick<Item, 'doneAt' | 'kind'>): boolean {
  return shownDone(item);
}

/**
 * Number of done items in the weeks `first`…`last` (both included) outside the hidden columns – what the board's filter hides
 * from its rows. Columns the board leaves out for lack of room still count: their items are there, only not in view.
 */
export function doneInWeeks(items: Readonly<Record<Id, Item>>, first: IsoWeek, last: IsoWeek, hiddenColumnIds: readonly Id[]): number {
  const hidden = hiddenColumnIds.length > 0 ? new Set(hiddenColumnIds) : undefined;
  let n = 0;
  for (const id in items) {
    const it = items[id];
    if (!hiddenAsDone(it) || compareWeeks(it.week, first) < 0 || compareWeeks(it.week, last) > 0) continue;
    if (hidden?.has(it.columnId)) continue;
    n++;
  }
  return n;
}

/** What the calendar shows right now: the days of its page and the week whose items without a day stand in its tray. */
export interface CalendarPeriod {
  days: readonly IsoDate[];
  trayWeek: IsoWeek;
}

/**
 * r14-kr3 (E58, SA-K10): number of done items in the period the calendar shows – on its days and, without a day, in its tray's week –
 * outside the columns it leaves out: what „Erledigte ausblenden“ takes away there. `items` with the routine days of those days;
 * `inDays`: a week item whose days stand in the calendar one by one (it is not in the tray).
 */
export function doneInCalendar(items: Iterable<Item>, period: CalendarPeriod, hiddenColumnIds: readonly Id[], inDays: (item: Item) => boolean): number {
  const days = new Set(period.days);
  const hidden = new Set(hiddenColumnIds);
  let n = 0;
  for (const it of items) {
    if (!hiddenAsDone(it) || hidden.has(it.columnId)) continue;
    if (it.date ? days.has(it.date) : it.week === period.trayWeek && !inDays(it)) n++;
  }
  return n;
}
