// r14-wo (Auftrag runde14-1.0.2-teil-a, Paket WO, requirements 1, 2 and 6 (a); Robin N224 question 10, E5): the „Woche im Blick“ –
// the board's topmost row more than half in view (half visible, KW 53, the turn of the year), the calendar's week of its first
// day, where the calendar begins in a week it is handed, with the local day. The board's rule is also the one of its create
// commands without a field (r14-gf5 K1; its cases moved here from addReveal.test.ts, where it was `weekAtTop` with „at least half“).

import { describe, expect, it } from 'vitest';

import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { boardWeekInView, calendarAnchorFor, calendarStartAnchor, calendarWeekInView, rowSpanAt } from '../../src/core/layout/weekInView';

describe('boardWeekInView', () => {
  // rows of 300 px from y 0: W47 0–300, W48 300–600, W49 600–900
  const rows = [
    { week: '2026-W47', top: 0, height: 300 },
    { week: '2026-W48', top: 300, height: 300 },
    { week: '2026-W49', top: 600, height: 300 },
  ];

  it('the topmost row more than half in view; exactly half does not count (requirement 1)', () => {
    expect(boardWeekInView(rows, 0, 800)).toBe('2026-W47');
    expect(boardWeekInView(rows, 149, 800)).toBe('2026-W47');
    // exactly 150 of 300 px of W47 show: half, not more than half – W48 is the week in view
    expect(boardWeekInView(rows, 150, 800)).toBe('2026-W48');
    expect(boardWeekInView(rows, 151, 800)).toBe('2026-W48');
    expect(boardWeekInView(rows, 590, 800)).toBe('2026-W49');
  });

  it('a row half hidden at the bottom of a short view: the upper one counts when more than half of it shows', () => {
    // view 400 px: at 250 W47 shows 50 px (no), W48 fully (yes)
    expect(boardWeekInView(rows, 250, 400)).toBe('2026-W48');
    // at 100: W47 shows 200 of 300 px – more than half
    expect(boardWeekInView(rows, 100, 400)).toBe('2026-W47');
  });

  it('a row taller than the view counts once it fills more than half of the view', () => {
    const tall = [{ week: '2026-W47', top: 0, height: 2000 }, ...rows.slice(1).map((r) => ({ ...r, top: r.top + 1700 }))];
    expect(boardWeekInView(tall, 1500, 600)).toBe('2026-W47');
    // 290 px of W47 left in a 600-px view: less than half the view – the next row, fully in view, counts
    expect(boardWeekInView(tall, 1710, 600)).toBe('2026-W48');
  });

  it('past the last row the last one; no height yet the row at the top edge; no rows nothing', () => {
    expect(boardWeekInView(rows, 5000, 800)).toBe('2026-W49');
    expect(boardWeekInView(rows, 320, 0)).toBe('2026-W48');
    expect(boardWeekInView([], 0, 800)).toBeUndefined();
  });

  it('KW 53 and the turn of the year: the rows run 2026-W52, 2026-W53, 2027-W01', () => {
    const turn = [
      { week: '2026-W52', top: 0, height: 400 },
      { week: '2026-W53', top: 400, height: 400 },
      { week: '2027-W01', top: 800, height: 400 },
    ];
    expect(boardWeekInView(turn, 400, 700)).toBe('2026-W53');
    expect(boardWeekInView(turn, 601, 700)).toBe('2027-W01');
    expect(boardWeekInView(turn, 599, 700)).toBe('2026-W53');
  });
});

describe('rowSpanAt', () => {
  const rows = [
    { top: 0, height: 300 },
    { top: 300, height: 300 },
    { top: 600, height: 300 },
    { top: 900, height: 300 },
  ];
  it('the first and last row reaching into the view (as the board window from the scroll)', () => {
    expect(rowSpanAt(rows, 0, 500)).toEqual([0, 1]);
    expect(rowSpanAt(rows, 300, 300)).toEqual([1, 1]);
    expect(rowSpanAt(rows, 299, 302)).toEqual([0, 2]);
    expect(rowSpanAt(rows, 2000, 500)).toBeUndefined();
  });
});

describe('calendarWeekInView', () => {
  it('the week of the first day shown – week, 3 days and day', () => {
    // Wednesday of KW 47: the week view begins on its Monday
    expect(calendarWeekInView('week', '2026-11-18')).toBe('2026-W47');
    // 3 days from Sunday 22 Nov: Sun, Mon, Tue – the first day's week
    expect(calendarWeekInView('3day', '2026-11-22')).toBe('2026-W47');
    expect(calendarWeekInView('day', '2026-11-23')).toBe('2026-W48');
  });

  it('KW 53 across the turn of the year', () => {
    // Friday 1 Jan 2027 lies in 2026-W53 (Mon 28 Dec 2026 – Sun 3 Jan 2027)
    expect(calendarWeekInView('week', '2027-01-01')).toBe('2026-W53');
    expect(calendarWeekInView('3day', '2027-01-03')).toBe('2026-W53');
    expect(calendarWeekInView('day', '2027-01-04')).toBe('2027-W01');
  });
});

describe('calendarAnchorFor', () => {
  it('today when today lies in the week, else its Monday (requirement 2)', () => {
    expect(calendarAnchorFor('2026-W47', '2026-11-19')).toBe('2026-11-19');
    expect(calendarAnchorFor('2026-W50', '2026-11-19')).toBe('2026-12-07');
    expect(calendarAnchorFor('2026-W45', '2026-11-19')).toBe('2026-11-02');
  });

  it('KW 53 and week 1 of the next year', () => {
    expect(calendarAnchorFor('2026-W53', '2026-11-19')).toBe('2026-12-28');
    expect(calendarAnchorFor('2027-W01', '2026-11-19')).toBe('2027-01-04');
    expect(calendarAnchorFor('2026-W53', '2027-01-02')).toBe('2027-01-02');
  });

  it('with the local day: shortly after midnight on Monday, today is already in the new week (whatever UTC says)', () => {
    // local clock: Monday 4 Jan 2027 00:30 – east of UTC that instant is still Sunday 3 Jan there; the app reckons the local day
    const mondayNight = todayLocal(new Date(2027, 0, 4, 0, 30));
    expect(mondayNight).toBe('2027-01-04');
    expect(isoWeekOf(mondayNight)).toBe('2027-W01');
    expect(calendarAnchorFor('2027-W01', mondayNight)).toBe('2027-01-04');
    expect(calendarAnchorFor('2026-W53', mondayNight)).toBe('2026-12-28');
    // local clock: Sunday 3 Jan 2027 23:30 – still KW 53 here, while UTC may already have Monday
    const sundayLate = todayLocal(new Date(2027, 0, 3, 23, 30));
    expect(calendarAnchorFor('2026-W53', sundayLate)).toBe('2027-01-03');
    expect(calendarAnchorFor('2027-W01', sundayLate)).toBe('2027-01-04');
  });
});

describe('calendarStartAnchor', () => {
  it('without a handed week what the calendar remembered; the same week keeps it; another week begins there', () => {
    expect(calendarStartAnchor('2026-11-20', 'week', undefined, '2026-11-19')).toBe('2026-11-20');
    expect(calendarStartAnchor('2026-11-20', 'week', '2026-W47', '2026-11-19')).toBe('2026-11-20');
    expect(calendarStartAnchor('2026-11-20', 'day', '2026-W50', '2026-11-19')).toBe('2026-12-07');
    // 3 days from Sunday 22 Nov: the first day lies in W47 – handed W48 begins on its Monday
    expect(calendarStartAnchor('2026-11-22', '3day', '2026-W48', '2026-11-19')).toBe('2026-11-23');
  });
});
