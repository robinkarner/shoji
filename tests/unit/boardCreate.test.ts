// r14-al1 (E50, SA-K3): an appointment made on the board or through the sheet „Neu“ gets a day and a clock time
// (core/domain/boardCreate.ts) – as one made in the calendar.

import { describe, expect, it } from 'vitest';

import { BOARD_EVENT_START_MIN, boardEventPlace } from '@/core/domain/boardCreate';
import { weekDays } from '@/core/domain/isoWeek';

const TODAY = '2026-11-27'; // a Friday in 2026-W48
const CURRENT = '2026-W48';

describe('boardEventPlace', () => {
  it('in the current week: today, from the next full hour, the default duration', () => {
    expect(boardEventPlace(CURRENT, TODAY, 14 * 60 + 20, 60)).toEqual({ date: TODAY, start: '15:00', end: '16:00' });
    expect(boardEventPlace(CURRENT, TODAY, 9 * 60, 45)).toEqual({ date: TODAY, start: '10:00', end: '10:45' });
  });
  it('late in the day as the calendar’s „+ Termin“: from 23:00 on 23:00–23:59, never past midnight', () => {
    expect(boardEventPlace(CURRENT, TODAY, 22 * 60 + 30, 60)).toEqual({ date: TODAY, start: '23:00', end: '23:59' });
    expect(boardEventPlace(CURRENT, TODAY, 23 * 60 + 40, 60)).toEqual({ date: TODAY, start: '23:00', end: '23:59' });
  });
  it('in another week: its Monday at 09:00, the default duration', () => {
    expect(BOARD_EVENT_START_MIN).toBe(9 * 60);
    expect(boardEventPlace('2026-W50', TODAY, 14 * 60, 60)).toEqual({ date: weekDays('2026-W50')[0], start: '09:00', end: '10:00' });
    expect(boardEventPlace('2026-W47', TODAY, 14 * 60, 90)).toEqual({ date: '2026-11-16', start: '09:00', end: '10:30' });
  });
  it('a compartment’s day wins: today from the next hour, another day from 09:00', () => {
    expect(boardEventPlace(CURRENT, TODAY, 8 * 60 + 5, 30, TODAY)).toEqual({ date: TODAY, start: '09:00', end: '09:30' });
    expect(boardEventPlace(CURRENT, TODAY, 8 * 60 + 5, 30, '2026-11-25')).toEqual({ date: '2026-11-25', start: '09:00', end: '09:30' });
  });
  it('a duration below the least keeps the least (15 min), as the calendar', () => {
    expect(boardEventPlace('2026-W50', TODAY, 0, 5)).toEqual({ date: weekDays('2026-W50')[0], start: '09:00', end: '09:15' });
  });
});
