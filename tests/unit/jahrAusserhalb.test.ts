// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 8, GPV6): a week outside the ISO year of today's week names its year –
// in the board's KW cell (r14-gl5 Sammelrunde, R14-GL5-G1: beside the label in the wide column, „KW 49 ’25“, kwYearLabel; in the
// narrow one on a line below the range, kwRangeLabel, the row's least height counting the line, kwRowMinHeight) and in the calendar
// head's short form („KW 43 ’25“: its fixed place headMonthWidth holds the year always, R7-E6 a).
// The current year's weeks as before.

import { describe, expect, it } from 'vitest';

import { addWeeks, compareWeeks, MONTHS_SHORT, NBSP, weekRange, yearOutside } from '@/core/domain/isoWeek';
import type { IsoWeek } from '@/core/domain/types';
import { headMonthWidth, headShortYear } from '@/core/layout/calendarHead';
import { DENSITY, type Density } from '@/core/layout/density';
import { KW_YEAR_GAP, kwCellHeight, kwLabelSize, kwRangeLabel, kwRowMinHeight, kwTextWidth, kwYearBeside, kwYearLabel } from '@/core/layout/kwLabel';
import { textWidth } from '@/core/layout/textWidth';

const TODAY: IsoWeek = '2026-W41';
const DENSITIES = Object.keys(DENSITY) as Density[];

describe('a week outside the current ISO year (GPV6)', () => {
  it('the ISO year of the week against that of today, past and future', () => {
    expect(yearOutside('2026-W02', TODAY)).toBe(false);
    expect(yearOutside('2026-W52', TODAY)).toBe(false);
    expect(yearOutside('2025-W41', TODAY)).toBe(true);
    expect(yearOutside('2027-W03', TODAY)).toBe(true);
    // 29 Dec 2025 – 4 Jan 2026 belongs to ISO year 2026
    expect(yearOutside('2026-W01', TODAY)).toBe(false);
  });

  it('the KW cell of the current year: as before (with today or without)', () => {
    for (let w: IsoWeek = '2026-W01'; compareWeeks(w, '2026-W53') < 0 && w.startsWith('2026'); w = addWeeks(w, 1)) {
      for (const kw of [88, 56]) expect([w, kw, kwRangeLabel(w, kw, TODAY)]).toEqual([w, kw, kwRangeLabel(w, kw)]);
    }
  });

  it('another year, the wide column (R14-GL5-G1): „KW 41 ’25“ – the year beside the label, the range as every week shows it', () => {
    expect(kwYearBeside(88)).toBe(true);
    expect(kwYearLabel('2025-W41', 88, TODAY)).toBe('’25');
    expect(kwYearLabel('2027-W03', 88, TODAY)).toBe('’27');
    expect(kwRangeLabel('2025-W41', 88, TODAY)).toEqual(kwRangeLabel('2025-W41', 88));
    expect(kwRangeLabel('2025-W40', 88, TODAY)).toEqual(kwRangeLabel('2025-W40', 88));
    // the current year, no today, or the turn of a year (it names its years already): no year beside
    expect(kwYearLabel('2026-W42', 88, TODAY)).toBeUndefined();
    expect(kwYearLabel('2025-W41', 88)).toBeUndefined();
    expect(kwYearLabel('2025-W01', 88, TODAY)).toBeUndefined();
    // the widest label („KW 53“, 16 px mono: 48), the gap and the widest short year fit the 72 px of the wide column
    expect(5 * 0.6 * kwLabelSize(88) + KW_YEAR_GAP + textWidth("'44", 'regular', 12)).toBeLessThanOrEqual(kwTextWidth(88));
  });

  it('another year, the narrow column: the year on a line below the range (no room beside „KW 41“)', () => {
    expect(kwYearBeside(56)).toBe(false);
    expect(kwYearLabel('2025-W41', 56, TODAY)).toBeUndefined();
    expect(kwRangeLabel('2025-W41', 56, TODAY)).toEqual({ text: '6.10.–\n12.10.\n2025', lines: 3 });
    // the turn of a year names its years already: as before
    expect(kwRangeLabel('2025-W01', 56, TODAY)).toEqual(kwRangeLabel('2025-W01', 56));
  });

  it('every week of 2020–2028 outside 2026 names its year once – beside at 88, below at 56 – each line fits, at most three lines', () => {
    for (let w: IsoWeek = '2020-W01'; compareWeeks(w, '2028-W52') <= 0; w = addWeeks(w, 1)) {
      if (!yearOutside(w, TODAY)) continue;
      const { monday, sunday } = weekRange(w);
      const year = sunday.slice(0, 4);
      const turn = monday.slice(0, 4) !== year;
      // wide: the range as in the current year, the year beside the label unless the week turns the year
      expect([w, kwRangeLabel(w, 88, TODAY)]).toEqual([w, kwRangeLabel(w, 88)]);
      expect([w, kwYearLabel(w, 88, TODAY)]).toEqual([w, turn ? undefined : `’${year.slice(2)}`]);
      // narrow: the year alone on a last line of its own (the turn of a year: as before)
      const r = kwRangeLabel(w, 56, TODAY);
      expect([w, r.lines <= 3 && r.text.split('\n').length === r.lines]).toEqual([w, true]);
      expect([w, r.text.endsWith(year) || (turn && /\d{2}$/.test(r.text))]).toEqual([w, true]);
      expect([w, textWidth(r.text.split('\n').at(-1)!, 'medium', 12) <= kwTextWidth(56)]).toEqual([w, true]);
      expect([w, r.lines]).toEqual([w, kwRangeLabel(w, 56).lines + (turn ? 0 : 1)]);
    }
  });

  it('the row: the wide column keeps the height of every week; the narrow one counts the year line – the heights the Nachweis names', () => {
    const at = (week: IsoWeek, kw: number) => Object.fromEntries(DENSITIES.map((d) => [d, { before: kwRowMinHeight(week, kw, d), after: kwRowMinHeight(week, kw, d, TODAY) }]));
    const table = { '2025-W41@88': at('2025-W41', 88), '2025-W40@88': at('2025-W40', 88), '2025-W41@56': at('2025-W41', 56), rowMinHeight: Object.fromEntries(DENSITIES.map((d) => [d, DENSITY[d].rowMinHeight])) };
    console.log(`[jahr] Zeilenhöhen: ${JSON.stringify(table)}`);
    for (const d of DENSITIES) {
      // the current year: unchanged
      expect(kwRowMinHeight('2026-W42', 88, d, TODAY)).toBe(kwRowMinHeight('2026-W42', 88, d));
      const need = (lines: number) => (kwCellHeight(lines, d) > DENSITY[d].rowMinHeight ? kwCellHeight(lines, d) : 0);
      // wide: as every week (the year stands beside the label); narrow: 2 → 3 lines
      expect([d, table['2025-W41@88'][d]]).toEqual([d, { before: need(1), after: need(1) }]);
      expect([d, table['2025-W40@88'][d]]).toEqual([d, { before: need(2), after: need(2) }]);
      expect([d, table['2025-W41@56'][d]]).toEqual([d, { before: need(2), after: need(3) }]);
    }
  });

  it('the calendar head: the short form shows the year of another year in the month place, which holds every short month and year', () => {
    expect(headShortYear(2025)).toBe('’25');
    expect(headShortYear(2007)).toBe('’07');
    const room = headMonthWidth('short');
    for (const m of MONTHS_SHORT) expect([m, textWidth(m, 'medium', 18) <= room]).toEqual([m, true]);
    for (let y = 2000; y < 2100; y++) expect([y, textWidth(headShortYear(y), 'medium', 18) <= room]).toEqual([y, true]);
    // the place grew by under 2 px (the widest year „’44“ against „Nov“): the head's levels stay
    expect(room - Math.max(...MONTHS_SHORT.map((m) => textWidth(m, 'medium', 18)))).toBeLessThan(2);
    expect(room).toBeLessThan(headMonthWidth('long'));
  });
});
