// The board's week window (core/layout/weekWindow). r12fs/fs2 (Robin N056 point 12: „bitte etwas mehr in die vergangenheit
// zulassen zb jahrenanfang 2026“; V294, FS-E3): the first row is week 1 of the current ISO year, at least PAST_WEEKS_MIN weeks
// back; r14-gf15 (Auftrag GF15 requirement 4, Systemanalyse N3, Robin N222-2): PAST_WEEKS_MIN is a whole year (52) – in January the
// board no longer reaches only 8 weeks back. The rows run from there to the end of the loaded window without a cut; a jump to a
// week outside widens it (windowWith).

import { describe, expect, it } from 'vitest';

import { addWeeks, compareWeeks, weeksBetween } from '../../src/core/domain/isoWeek';
import { BOARD_ROW_FLOOR, boardFirstWeek, boardWeeks, PAST_WEEKS_MIN, WINDOW_BLOCK_WEEKS, WINDOW_EDGE_WEEKS, windowAtEdge, windowForTop, windowWith } from '../../src/core/layout/weekWindow';

describe('boardFirstWeek (r12fs/fs2, r14-gf15)', () => {
  it('52 weeks back – also in January (before r14-gf15: week 1 of the year, at least 8 back)', () => {
    expect(PAST_WEEKS_MIN).toBe(52);
    expect(boardFirstWeek('2026-W43')).toBe('2025-W43');
    expect(boardFirstWeek('2026-W41')).toBe('2025-W41');
    expect(boardFirstWeek('2026-W05')).toBe('2025-W05');
    // 2026 has 53 weeks: 52 back from 2027-W02 is 2026-W03
    expect(boardFirstWeek('2027-W02')).toBe('2026-W03');
    expect(boardFirstWeek('2026-W53')).toBe('2026-W01');
    expect(boardFirstWeek('2027-W01')).toBe('2026-W02');
  });

  it('never fewer than PAST_WEEKS_MIN weeks above the current one, never later than week 1 of its year', () => {
    for (let n = 0; n < 160; n++) {
      const current = addWeeks('2025-W40', n);
      const first = boardFirstWeek(current);
      expect(weeksBetween(first, current), current).toBeGreaterThanOrEqual(PAST_WEEKS_MIN);
      expect(compareWeeks(first, `${current.slice(0, 4)}-W01`), current).toBeLessThanOrEqual(0);
    }
  });

  it('`past` other than the default (0: week 1, or the current week itself in week 1; 8: the rule before r14-gf15)', () => {
    expect(boardFirstWeek('2026-W41', 0)).toBe('2026-W01');
    expect(boardFirstWeek('2026-W01', 0)).toBe('2026-W01');
    expect(boardFirstWeek('2026-W03', 4)).toBe('2025-W51');
    expect(boardFirstWeek('2026-W05', 8)).toBe('2025-W49');
  });
});

describe('boardWeeks', () => {
  it('every week from the first to the last, without a gap and without a cut', () => {
    const weeks = boardWeeks('2026-W01', '2027-W41');
    expect(weeks[0]).toBe('2026-W01');
    expect(weeks.at(-1)).toBe('2027-W41');
    expect(weeks).toHaveLength(weeksBetween('2026-W01', '2027-W41') + 1);
    for (let i = 1; i < weeks.length; i++) expect(weeks[i]).toBe(addWeeks(weeks[i - 1], 1));
    expect(weeks.includes('2026-W53')).toBe(true);
  });

  it('the store’s window at the fixture clock (KW 41): the first row is 2025-W41, the current week 52 rows below', () => {
    const current = '2026-W41';
    const weeks = boardWeeks(boardFirstWeek(current), addWeeks(current, 52));
    expect(weeks[0]).toBe('2025-W41');
    expect(weeks.indexOf(current)).toBe(52);
    expect(weeks).toHaveLength(105);
  });
});

describe('windowWith (r14-gf15: a jump to an older element widens the window)', () => {
  const win = { from: '2025-W41', to: '2027-W41' };
  it('the same object when the week is inside, the first or last row moved to it when it is outside', () => {
    expect(windowWith(win, '2026-W10')).toBe(win);
    expect(windowWith(win, '2025-W41')).toBe(win);
    expect(windowWith(win, '2027-W41')).toBe(win);
    expect(windowWith(win, '2024-W30')).toEqual({ from: '2024-W30', to: '2027-W41' });
    expect(windowWith(win, '2028-W02')).toEqual({ from: '2025-W41', to: '2028-W02' });
  });
});

// r14-wo (R14-WO-B1, B2; Robin N224 question 10, E5): a week a view switch hands the board stands on top – its row exists, and
// enough weeks follow it to fill the view even when they are empty (the end of the rows held the scroll below the week before).
describe('windowForTop (r14-wo: a handed week can stand on top)', () => {
  // the store's window at the fixture clock (KW 41 2026): −52 … +52
  const win = { from: '2025-W41', to: '2027-W41' };
  it('the least row height is the empty week of the denser density (64 px)', () => {
    expect(BOARD_ROW_FLOOR).toBe(64);
  });
  it('the same object when the week is inside and a view of weeks follows it (KW+3, KW−55 widened before)', () => {
    expect(windowForTop(win, '2026-W44', 900)).toBe(win);
    // 900 px / 64 px = 14.06 → 15 weeks after the week: 2027-W26 + 15 = 2027-W41, exactly the last row
    expect(windowForTop(win, '2027-W26', 900)).toBe(win);
    expect(windowForTop(win, '2025-W41', 900)).toBe(win);
  });
  it('KW−53 and KW−55 (before the rows): the first row moves to the week, the end stays', () => {
    expect(windowForTop(win, '2025-W40', 900)).toEqual({ from: '2025-W40', to: '2027-W41' });
    expect(windowForTop(win, '2025-W38', 900)).toEqual({ from: '2025-W38', to: '2027-W41' });
  });
  it('near the end (KW+49 = 2027-W37) and beyond it (KW+55): the last row moves a view of weeks past the week', () => {
    expect(windowForTop(win, '2027-W37', 900)).toEqual({ from: '2025-W41', to: '2027-W52' });
    expect(windowForTop(win, '2027-W27', 900)).toEqual({ from: '2025-W41', to: '2027-W42' });
    // across the turn of a year with 52 weeks (2027) – 2028-W44 + 15
    expect(windowForTop(win, '2028-W44', 900)).toEqual({ from: '2025-W41', to: '2029-W07' });
  });
  it('the rows from the week on fill the view even when every one is empty (at least rowFloor tall)', () => {
    for (const viewH of [0, 63, 64, 65, 390, 844, 900, 1180, 2160]) {
      const next = windowForTop(win, '2027-W30', viewH);
      const rowsFromWeek = weeksBetween('2027-W30', next.to) + 1;
      expect([viewH, rowsFromWeek * BOARD_ROW_FLOOR >= viewH]).toEqual([viewH, true]);
      // and never more than one view and one row beyond what is needed
      expect([viewH, rowsFromWeek <= Math.ceil(viewH / BOARD_ROW_FLOOR) + 1 || compareWeeks(next.to, win.to) === 0]).toEqual([viewH, true]);
    }
  });
  it('another row floor (comfortable: 72 px) and a negative height (no room yet) – it only ever grows', () => {
    expect(windowForTop(win, '2027-W37', 900, 72)).toEqual({ from: '2025-W41', to: '2027-W50' });
    expect(windowForTop(win, '2027-W37', -10)).toBe(win);
    expect(addWeeks('2027-W37', 13)).toBe('2027-W50');
  });
});

describe('windowAtEdge (r14-hw, SA-N3 ganz: the board reaches every week by scrolling)', () => {
  // the start window of 2026-W48: 52 weeks back, 52 on
  const start = { from: '2025-W48', to: '2027-W48' };
  it('far from both ends – the start position with the current week on top – the same object', () => {
    expect(windowAtEdge(start, '2026-W48', '2026-W53')).toBe(start);
    // eight weeks between the rows in view and an end are still far enough
    expect(windowAtEdge(start, addWeeks(start.from, WINDOW_EDGE_WEEKS), addWeeks(start.to, -WINDOW_EDGE_WEEKS))).toBe(start);
  });

  it('near the start: a block (52 weeks) more before it, the end stays; at the very first row as well', () => {
    expect(WINDOW_BLOCK_WEEKS).toBe(52);
    expect(windowAtEdge(start, addWeeks(start.from, 7), addWeeks(start.from, 12))).toEqual({ from: '2024-W48', to: start.to });
    expect(windowAtEdge(start, start.from, addWeeks(start.from, 4))).toEqual({ from: '2024-W48', to: start.to });
  });

  it('near the end: a block more after it; a view reaching both ends grows both (a short window)', () => {
    expect(windowAtEdge(start, addWeeks(start.to, -10), addWeeks(start.to, -2))).toEqual({ from: start.from, to: '2028-W48' });
    const short = { from: '2026-W40', to: '2026-W50' };
    expect(windowAtEdge(short, '2026-W42', '2026-W48')).toEqual({ from: addWeeks('2026-W40', -52), to: addWeeks('2026-W50', 52) });
  });

  it('it only ever grows, and grown once the rows in view are far from the new end (no second block for the same rows)', () => {
    const grown = windowAtEdge(start, addWeeks(start.from, 3), addWeeks(start.from, 8));
    expect(compareWeeks(grown.from, start.from)).toBeLessThan(0);
    expect(windowAtEdge(grown, addWeeks(start.from, 3), addWeeks(start.from, 8))).toBe(grown);
    // other sizes of the edge and the block
    expect(windowAtEdge(start, addWeeks(start.from, 2), '2026-W10', 3, 4)).toEqual({ from: addWeeks(start.from, -4), to: start.to });
    expect(weeksBetween('2024-W48', '2025-W48')).toBe(52);
  });
});
