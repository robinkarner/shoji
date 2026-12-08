// The weeks the board shows as rows. Pure TypeScript, deterministic.
// History: Design-Runde 10 (Eigentümer 2026-10-10, N023: „standard scroll mehr bei akueller woche nicht sof vile. oberhalb..
// sonst weiter einfach“) cut the rows to two weeks before the current one (PAST_WEEKS_SHOWN = 2) – weeks before that were out
// of reach. r12fs/fs2 (Robin N056 point 12: „bitte etwas mehr in die vergangenheit zulassen zb jahrenanfang 2026“; V294, FS-E3):
// week 1 of the current ISO year, at least 8 weeks back – in January only 8 weeks. r14-gf15 (Auftrag runde14-1.0.1 Paket GF15
// requirement 4; Systemanalyse N3, Robin N222-2 „Funktionen überall gleich“): the board from 768 px reaches at least 52 weeks back,
// as the phone board and the calendar reach every week; a jump to an older element widens the window (appStore reachBoardWeek).
// „Nicht so viel oberhalb“ is the start position: the current week stands at the top (Board's start anchor), the rows above are
// reached by scrolling. One source (W14): the store loads the board from here (loadedFrom), so the rows, the keyboard drag's limit
// and the count of „Erledigte ausblenden“ start at the same week. Only the week board from 768 px; the calendar and the phone board
// have no limit, nor do the week menus. r14-hw (SA-N3 ganz, E43): the window also grows by a block when the rows in view near one of
// its ends (windowAtEdge) – and when the week picker jumps beyond it (windowForTop) –, so the board reaches every week as well.

import { addWeeks, compareWeeks, weekParts, weeksBetween } from '../domain/isoWeek';
import type { IsoWeek } from '../domain/types';
import { DENSITY } from './density';

/** At least this many past weeks stand above the current one (r14-gf15: a whole year; 8 from r12fs/fs2 on). */
export const PAST_WEEKS_MIN = 52;

/** The least height of a board row in any density – an empty week; every row is at least this tall (core/layout/density). */
export const BOARD_ROW_FLOOR = Math.min(DENSITY.compact.rowMinHeight, DENSITY.comfortable.rowMinHeight);

/**
 * First row of the board for the current week `current`: week 1 of its ISO year, or `past` weeks before it when that is
 * earlier – with the default 52 always the latter: 2026-W43 → 2025-W43, 2027-W02 → 2026-W03 (2026 has 53 weeks).
 */
export function boardFirstWeek(current: IsoWeek, past: number = PAST_WEEKS_MIN): IsoWeek {
  const yearStart = `${weekParts(current).year}-W01`;
  const floor = addWeeks(current, -Math.max(0, past));
  return compareWeeks(floor, yearStart) < 0 ? floor : yearStart;
}

/** Rows of the board: every week from `from` (the store's loadedFrom = boardFirstWeek) to `to`, without a gap. */
export function boardWeeks(from: IsoWeek, to: IsoWeek): IsoWeek[] {
  const n = weeksBetween(from, to);
  const out: IsoWeek[] = [];
  for (let i = 0; i <= n; i++) out.push(addWeeks(from, i));
  return out;
}

/**
 * The window `from`…`to` widened so that it holds `week` (r14-gf15 requirement 4: „Ein Sprung zu einem älteren Element erweitert
 * das Fenster“); the same object when it holds it already. It only ever grows: no row vanishes under the user.
 */
export function windowWith(win: { from: IsoWeek; to: IsoWeek }, week: IsoWeek): { from: IsoWeek; to: IsoWeek } {
  if (compareWeeks(week, win.from) < 0) return { from: week, to: win.to };
  if (compareWeeks(week, win.to) > 0) return { from: win.from, to: week };
  return win;
}

/**
 * r14-wo (R14-WO-B1, B2; Robin N224 question 10, E5): the window widened so that `week` can stand at the top of a view `viewH` px
 * tall, as after „Aktuelle KW“ – it holds the week and enough weeks after it to fill the view even when they are empty (every row
 * at least `rowFloor` tall). A week the calendar hands over from beyond the rows gets its row; one near their end no longer stops
 * lower, where the end of the rows holds the scroll (the board then read an earlier week as its own, and the next switch moved
 * the calendar back). The same object when nothing is missing; it only ever grows (windowWith).
 */
export function windowForTop(win: { from: IsoWeek; to: IsoWeek }, week: IsoWeek, viewH: number, rowFloor: number = BOARD_ROW_FLOOR): { from: IsoWeek; to: IsoWeek } {
  const after = Math.ceil(Math.max(0, viewH) / Math.max(1, rowFloor));
  return windowWith(windowWith(win, week), addWeeks(week, after));
}

/** r14-hw (SA-N3): the window grows at an end once the rows in view come this close to it (weeks between them and the end). */
export const WINDOW_EDGE_WEEKS = 8;
/** r14-hw (SA-N3): a block the window grows by at an end – as many weeks as it holds before the current week from the start. */
export const WINDOW_BLOCK_WEEKS = PAST_WEEKS_MIN;

/**
 * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E43; Systemanalyse N3 „Das Fenster beim Erreichen des Rands und beim Sprung (N2)
 * erweitern; die Startlage bleibt die aktuelle Woche“; Robin N222-2 „Funktionen überall gleich“): the window `from`…`to` when the
 * rows in view reach from `first` to `last` – grown by `block` weeks at each end the rows in view have come within `edge` weeks of
 * (so the board from 768 px reaches every week by scrolling, as the phone board and the calendar do); the same object otherwise.
 * It only ever grows; the rows in view keep their place (the board's reading anchor, as for a jump: reachBoardWeek).
 */
export function windowAtEdge(win: { from: IsoWeek; to: IsoWeek }, first: IsoWeek, last: IsoWeek, edge: number = WINDOW_EDGE_WEEKS, block: number = WINDOW_BLOCK_WEEKS): { from: IsoWeek; to: IsoWeek } {
  const grow = Math.max(1, block);
  const from = weeksBetween(win.from, first) < edge ? addWeeks(win.from, -grow) : win.from;
  const to = weeksBetween(last, win.to) < edge ? addWeeks(win.to, grow) : win.to;
  return from === win.from && to === win.to ? win : { from, to };
}
