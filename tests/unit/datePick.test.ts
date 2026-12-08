import { describe, expect, it } from 'vitest';

import {
  addMonths,
  addMonthsToDate,
  dateA11yLabel,
  dateButtonLabel,
  datePreview,
  dayDisabledReason,
  daysInMonth,
  dayState,
  earliestText,
  focusKeyOf,
  latestText,
  MONTH_GRID_ROWS,
  monthGrid,
  monthOf,
  monthRange,
  monthsLongEnd,
  monthTitle,
  moveFocus,
  moveWeekFocus,
  quickChoices,
  weekPreview,
  type FocusKey,
  type QuickChoice,
} from '../../src/core/domain/datePick';
import { addDays, isoWeekOf, isoWeekday } from '../../src/core/domain/isoWeek';

describe('months', () => {
  it('monthOf, addMonths and daysInMonth', () => {
    expect(monthOf('2026-10-28')).toBe('2026-10');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-10', -22)).toBe('2024-12');
    expect(addMonths('2026-10', 0)).toBe('2026-10');
    expect(addMonths('2026-10', 26)).toBe('2028-12');
    expect([daysInMonth('2027-02'), daysInMonth('2028-02'), daysInMonth('2100-02'), daysInMonth('2000-02')]).toEqual([28, 29, 28, 29]);
    expect([daysInMonth('2026-04'), daysInMonth('2026-12'), daysInMonth('2026-01')]).toEqual([30, 31, 31]);
    expect(monthRange('2027-02')).toEqual({ first: '2027-02-01', last: '2027-02-28' });
  });

  it('rejects a month that is no month', () => {
    expect(() => addMonths('2026-1', 1)).toThrow('Ungültiger Monat');
    expect(() => monthGrid('Oktober')).toThrow('Ungültiger Monat');
  });

  it('addMonthsToDate keeps the day and cuts it at the month end', () => {
    expect(addMonthsToDate('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsToDate('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsToDate('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonthsToDate('2026-10-15', 12)).toBe('2027-10-15');
    expect(addMonthsToDate('2026-10-15', -10)).toBe('2025-12-15');
    expect(addMonthsToDate('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('monthsLongEnd: the day before the same day of the month, the month end where that day is missing', () => {
    expect(monthsLongEnd('2026-01-15', 3)).toBe('2026-04-14');
    expect(monthsLongEnd('2026-01-31', 3)).toBe('2026-04-30');
    expect(monthsLongEnd('2026-11-30', 3)).toBe('2027-02-28');
    expect(monthsLongEnd('2026-03-01', 3)).toBe('2026-05-31');
    expect(monthsLongEnd('2026-11-01', 1)).toBe('2026-11-30');
  });
});

describe('monthGrid (G25-E2)', () => {
  it('February 2027 starts on a Monday and fills four weeks, the grid still has six rows', () => {
    const grid = monthGrid('2027-02');
    expect(grid).toHaveLength(MONTH_GRID_ROWS);
    expect(grid.map((r) => r.week)).toEqual(['2027-W05', '2027-W06', '2027-W07', '2027-W08', '2027-W09', '2027-W10']);
    expect(grid[0].days[0]).toBe('2027-02-01');
    expect(grid[5].days[6]).toBe('2027-03-14');
  });

  it('across the new year with a 53-week year', () => {
    expect(monthGrid('2026-12').map((r) => r.week)).toEqual(['2026-W49', '2026-W50', '2026-W51', '2026-W52', '2026-W53', '2027-W01']);
    expect(monthGrid('2026-12')[0].days[0]).toBe('2026-11-30');
    const january = monthGrid('2027-01');
    expect(january.map((r) => r.week)).toEqual(['2026-W53', '2027-W01', '2027-W02', '2027-W03', '2027-W04', '2027-W05']);
    // 2027-01-01 lies in 2026-W53
    expect(january[0].days).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('every month 2020–2032: six rows of Monday to Sunday, the 1st in the first row, each row its ISO week', () => {
    for (let y = 2020; y <= 2032; y++) {
      for (let m = 1; m <= 12; m++) {
        const month = `${y}-${String(m).padStart(2, '0')}`;
        const grid = monthGrid(month);
        expect(grid).toHaveLength(6);
        const flat = grid.flatMap((r) => r.days);
        expect(flat).toHaveLength(42);
        for (let i = 1; i < flat.length; i++) expect(flat[i]).toBe(addDays(flat[i - 1], 1));
        expect(isoWeekday(flat[0])).toBe(1);
        expect(grid[0].days).toContain(`${month}-01`);
        expect(flat).toContain(monthRange(month).last);
        grid.forEach((r) => r.days.forEach((d) => expect(isoWeekOf(d)).toBe(r.week)));
      }
    }
  });
});

describe('labels (G25-E7)', () => {
  it('trigger, spoken name, month head and previews', () => {
    expect(dateButtonLabel('2026-10-28')).toBe('Mi, 28.10.2026');
    expect(dateA11yLabel('2026-10-28')).toBe('Mittwoch, 28. Oktober 2026, KW 44');
    expect(monthTitle('2026-10')).toBe('Oktober 2026');
    expect(monthTitle('2027-01')).toBe('Jänner 2027');
    expect(datePreview('2026-10-28')).toBe('Mittwoch, 28. Oktober 2026 · KW 44');
    expect(datePreview('2027-01-01')).toBe('Freitag, 1. Jänner 2027 · KW 53');
    // r14-gf15: the stages of isoWeek weekRangeForms – NBSP inside each date and before the dash
    expect(weekPreview('2026-W46')).toBe('KW 46 · 9.–15. Nov 2026');
    expect(weekPreview('2026-W40')).toBe('KW 40 · 28. Sep – 4. Okt 2026');
    expect(weekPreview('2026-W53')).toBe('KW 53 · 28. Dez 2026 – 3. Jän 2027');
  });

  it('bound texts in day and week mode', () => {
    expect(earliestText('2026-11-02')).toBe('Frühestens Mo, 2.11.2026.');
    expect(latestText('2026-12-31')).toBe('Spätestens Do, 31.12.2026.');
    expect(earliestText('2026-11-04', 'week')).toBe('Frühestens KW 45 · 2.–8. Nov 2026.');
    expect(latestText('2026-11-20', 'week')).toBe('Spätestens KW 47 · 16.–22. Nov 2026.');
  });
});

describe('dayState', () => {
  const ctx = {
    today: '2026-11-04',
    month: '2026-11',
    value: '2026-11-10',
    rangeFrom: '2026-11-06',
    min: '2026-11-02',
    max: '2026-12-31',
    disabled: (d: string) => (d === '2026-11-12' ? 'Schon ausgelassen.' : undefined),
  };

  it('neighbour days, today, past, selection and span', () => {
    expect(dayState('2026-10-30', ctx)).toEqual({
      inMonth: false,
      today: false,
      past: true,
      selected: false,
      inRange: false,
      disabledReason: 'Frühestens Mo, 2.11.2026.',
    });
    expect(dayState('2026-11-04', ctx)).toEqual({ inMonth: true, today: true, past: false, selected: false, inRange: false });
    expect(dayState('2026-11-03', ctx)).toMatchObject({ past: true, today: false });
    expect(dayState('2026-11-06', ctx)).toMatchObject({ inRange: true, selected: false });
    expect(dayState('2026-11-10', ctx)).toMatchObject({ inRange: true, selected: true });
    expect(dayState('2026-11-11', ctx)).toMatchObject({ inRange: false, selected: false });
    expect(dayState('2026-11-05', ctx)).toMatchObject({ inRange: false });
  });

  it('blocked: outside min/max first, then the caller’s reason', () => {
    expect(dayState('2026-11-12', ctx).disabledReason).toBe('Schon ausgelassen.');
    expect(dayState('2027-01-01', ctx).disabledReason).toBe('Spätestens Do, 31.12.2026.');
    expect(dayDisabledReason('2026-11-12', {})).toBeUndefined();
    expect(dayDisabledReason('2026-11-01', { min: '2026-11-02', disabled: () => 'nie' })).toBe('Frühestens Mo, 2.11.2026.');
  });

  it('no span without both ends, nothing blocked without bounds', () => {
    const plain = dayState('2026-11-06', { today: '2026-11-04', month: '2026-11', rangeFrom: '2026-11-06' });
    expect(plain).toEqual({ inMonth: true, today: false, past: false, selected: false, inRange: false });
    expect('disabledReason' in plain).toBe(false);
  });
});

describe('moveFocus (G25 requirement 4)', () => {
  const today = '2026-11-04';
  const move = (date: string, key: FocusKey, over = {}) => moveFocus(date, key, { today, ...over });
  const weekend = (d: string) => (isoWeekday(d) >= 6 ? 'Wochenende' : undefined);

  it('arrows across month and year bounds', () => {
    expect(move('2026-11-01', 'ArrowLeft')).toBe('2026-10-31');
    expect(move('2026-12-31', 'ArrowRight')).toBe('2027-01-01');
    expect(move('2026-11-04', 'ArrowUp')).toBe('2026-10-28');
    expect(move('2026-12-28', 'ArrowDown')).toBe('2027-01-04');
  });

  it('Pos1/Ende, Bild, Umschalt+Bild and T', () => {
    expect(move('2026-11-04', 'Home')).toBe('2026-11-02');
    expect(move('2026-11-04', 'End')).toBe('2026-11-08');
    expect(move('2026-11-02', 'Home')).toBe('2026-11-02');
    expect(move('2026-03-31', 'PageUp')).toBe('2026-02-28');
    expect(move('2027-01-31', 'PageDown')).toBe('2027-02-28');
    expect(move('2026-12-15', 'PageDown')).toBe('2027-01-15');
    expect(move('2028-02-29', 'Shift+PageUp')).toBe('2027-02-28');
    expect(move('2026-11-04', 'Shift+PageDown')).toBe('2027-11-04');
    expect(move('2027-05-05', 'Today')).toBe('2026-11-04');
  });

  it('stops at min and max', () => {
    expect(move('2026-11-05', 'ArrowUp', { min: '2026-11-02' })).toBe('2026-11-02');
    expect(move('2026-11-02', 'ArrowLeft', { min: '2026-11-02' })).toBe('2026-11-02');
    expect(move('2026-11-15', 'PageDown', { max: '2026-11-30' })).toBe('2026-11-30');
    expect(move('2026-11-20', 'Today', { min: '2026-11-10' })).toBe('2026-11-10');
  });

  it('skips blocked days in the key’s direction', () => {
    expect(move('2026-11-06', 'ArrowRight', { disabled: weekend })).toBe('2026-11-09');
    expect(move('2026-11-09', 'ArrowLeft', { disabled: weekend })).toBe('2026-11-06');
    expect(move('2026-11-02', 'ArrowDown', { disabled: (d: string) => (d === '2026-11-09' ? 'x' : undefined) })).toBe('2026-11-10');
    // Pos1 and Ende search towards the focused day and never leave the week
    expect(move('2026-11-04', 'Home', { disabled: (d: string) => (d === '2026-11-02' ? 'x' : undefined) })).toBe('2026-11-03');
    expect(move('2026-11-04', 'End', { disabled: weekend })).toBe('2026-11-06');
    expect(move('2026-11-02', 'Today', { disabled: (d: string) => (d === today ? 'x' : undefined) })).toBe('2026-11-05');
  });

  it('stays when no pickable day is left in that direction', () => {
    expect(move('2026-11-06', 'ArrowRight', { max: '2026-11-08', disabled: weekend })).toBe('2026-11-06');
    expect(move('2026-11-04', 'ArrowRight', { disabled: () => 'gesperrt' })).toBe('2026-11-04');
  });

  it('focusKeyOf maps keyboard keys', () => {
    expect(focusKeyOf('ArrowLeft', false)).toBe('ArrowLeft');
    expect(focusKeyOf('ArrowUp', true)).toBe('ArrowUp');
    expect(focusKeyOf('Home', false)).toBe('Home');
    expect(focusKeyOf('PageUp', false)).toBe('PageUp');
    expect(focusKeyOf('PageUp', true)).toBe('Shift+PageUp');
    expect(focusKeyOf('PageDown', true)).toBe('Shift+PageDown');
    expect(focusKeyOf('t', false)).toBe('Today');
    expect(focusKeyOf('T', true)).toBe('Today');
    expect(focusKeyOf('Enter', false)).toBeUndefined();
    expect(focusKeyOf('x', false)).toBeUndefined();
  });
});

describe('moveWeekFocus', () => {
  const today = '2026-11-04';
  const move = (week: string, key: FocusKey, over = {}) => moveWeekFocus(week, key, { today, ...over });

  it('a week per arrow, across the new year', () => {
    expect(move('2026-W45', 'ArrowUp')).toBe('2026-W44');
    expect(move('2026-W45', 'ArrowLeft')).toBe('2026-W44');
    expect(move('2026-W53', 'ArrowDown')).toBe('2027-W01');
    expect(move('2026-W53', 'ArrowRight')).toBe('2027-W01');
  });

  it('Bild a month, Umschalt+Bild a year (by the week’s Thursday), T this week', () => {
    expect(move('2026-W45', 'PageDown')).toBe('2026-W49');
    expect(move('2026-W45', 'PageUp')).toBe('2026-W41');
    expect(move('2027-W05', 'PageDown')).toBe('2027-W09');
    expect(move('2026-W45', 'Shift+PageDown')).toBe('2027-W44');
    expect(move('2026-W45', 'Shift+PageUp')).toBe('2025-W45');
    expect(move('2027-W20', 'Today')).toBe('2026-W45');
  });

  it('Pos1/Ende: first and last row holding a day of the shown month', () => {
    expect(move('2026-W46', 'Home', { month: '2026-11' })).toBe('2026-W44');
    expect(move('2026-W46', 'End', { month: '2026-11' })).toBe('2026-W49');
    expect(move('2026-W45', 'Home')).toBe('2026-W44');
    // shown month differs from the week's own: December 2026 ends in KW 53
    expect(move('2026-W49', 'End', { month: '2026-12' })).toBe('2026-W53');
  });

  it('stops at min/max and skips blocked weeks', () => {
    expect(move('2026-W45', 'ArrowUp', { min: '2026-11-04' })).toBe('2026-W45');
    expect(move('2026-W45', 'PageDown', { max: '2026-11-20' })).toBe('2026-W47');
    const blocked = (w: string) => (w === '2026-W46' ? 'Schon ausgelassen.' : undefined);
    expect(move('2026-W45', 'ArrowDown', { disabled: blocked })).toBe('2026-W47');
    expect(move('2026-W47', 'ArrowUp', { disabled: blocked })).toBe('2026-W45');
    expect(move('2026-W45', 'ArrowDown', { disabled: () => 'gesperrt' })).toBe('2026-W45');
  });
});

describe('quickChoices (G25-E6)', () => {
  const today = '2026-11-04';
  const pairs = (list: QuickChoice[]) => list.map((c) => [c.label, c.value]);

  it('start: relative to today', () => {
    expect(pairs(quickChoices('start', { today }))).toEqual([
      ['Heute', { date: '2026-11-04' }],
      ['Morgen', { date: '2026-11-05' }],
      ['Nächster Montag', { date: '2026-11-09' }],
      ['In 1 Woche', { date: '2026-11-11' }],
      ['In 2 Wochen', { date: '2026-11-18' }],
    ]);
    expect(quickChoices('start', { today, min: '2026-11-05' }).map((c) => c.key)).toEqual(['tomorrow', 'nextMonday', 'in1Week', 'in2Weeks']);
  });

  it('end: relative to Beginn, „lang“ to the day before the same day of the month', () => {
    expect(pairs(quickChoices('end', { today, from: '2026-11-15' }))).toEqual([
      ['4 Wochen lang', { date: '2026-12-12' }],
      ['3 Monate lang', { date: '2027-02-14' }],
      ['6 Monate lang', { date: '2027-05-14' }],
      ['Bis Jahresende', { date: '2026-12-31' }],
    ]);
    expect(pairs(quickChoices('end', { today, from: '2027-01-31' })).slice(1, 4)).toEqual([
      ['3 Monate lang', { date: '2027-04-30' }],
      ['6 Monate lang', { date: '2027-07-30' }],
      ['Bis Jahresende', { date: '2027-12-31' }],
    ]);
    expect(quickChoices('end', { today })[0].value).toEqual({ date: '2026-12-01' });
    expect(quickChoices('end', { today, from: '2026-11-15', max: '2027-03-01' }).map((c) => c.key)).toEqual([
      'long4Weeks',
      'long3Months',
      'yearEnd',
    ]);
  });

  it('deadline and pause: with their way to stay without a date', () => {
    expect(pairs(quickChoices('deadline', { today }))).toEqual([
      ['Ohne Datum', { none: true }],
      ['In 30 Tagen', { date: '2026-12-04' }],
      ['In 3 Monaten', { date: '2027-02-04' }],
      ['Bis Jahresende', { date: '2026-12-31' }],
    ]);
    expect(pairs(quickChoices('pause', { today }))).toEqual([
      ['Offen', { none: true }],
      ['1 Woche', { date: '2026-11-10' }],
      ['2 Wochen', { date: '2026-11-17' }],
      ['1 Monat', { date: '2026-12-03' }],
    ]);
    expect(quickChoices('deadline', { today, max: '2026-11-30' }).map((c) => c.key)).toEqual(['none']);
  });

  it('week and weekOrDay', () => {
    expect(pairs(quickChoices('week', { today }))).toEqual([
      ['Diese Woche', { week: '2026-W45' }],
      ['Nächste Woche', { week: '2026-W46' }],
      ['In 2 Wochen', { week: '2026-W47' }],
      ['In 4 Wochen', { week: '2026-W49' }],
    ]);
    expect(pairs(quickChoices('weekOrDay', { today }))).toEqual([
      ['Heute', { date: '2026-11-04' }],
      ['Morgen', { date: '2026-11-05' }],
      ['Vorige Woche', { week: '2026-W44' }],
      ['Diese Woche', { week: '2026-W45' }],
      ['Nächste Woche', { week: '2026-W46' }],
      ['In 2 Wochen', { week: '2026-W47' }],
      ['In 4 Wochen', { week: '2026-W49' }],
    ]);
  });

  it('a week stays while one of its days is inside min/max', () => {
    expect(quickChoices('week', { today, min: '2026-11-08' }).map((c) => c.key)).toEqual(['thisWeek', 'nextWeek', 'in2Weeks', 'in4Weeks']);
    expect(quickChoices('week', { today, max: '2026-11-16' }).map((c) => c.key)).toEqual(['thisWeek', 'nextWeek', 'in2Weeks']);
    expect(quickChoices('weekOrDay', { today, min: '2026-11-05' }).map((c) => c.key)).toEqual([
      'tomorrow',
      'thisWeek',
      'nextWeek',
      'in2Weeks',
      'in4Weeks',
    ]);
  });
});
