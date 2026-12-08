// r13-kk1 (KK1-E1, ADR 0020): the month in the calendar's head – what the picker shows as picked, and where a pick leads in each
// view: a day shows that day, a week its Monday (the week view keeps its anchor for the shown week).

import { describe, expect, it } from 'vitest';

import { jumpAnchor, jumpPickerValue, pickedWeek } from '../../src/core/domain/calendarJump';

// Friday 9 October 2026 (KW 41), the day of the app's seed
const FRI = '2026-10-09';

describe('jumpPickerValue', () => {
  it('week view: only the shown week (its band), no day', () => {
    expect(jumpPickerValue('week', FRI)).toEqual({ week: '2026-W41' });
  });

  it('day and 3 days: the anchor as the day, its week as the band', () => {
    expect(jumpPickerValue('day', FRI)).toEqual({ value: FRI, week: '2026-W41' });
    expect(jumpPickerValue('3day', '2026-10-11')).toEqual({ value: '2026-10-11', week: '2026-W41' });
  });

  it('a Monday at the turn of the year belongs to the ISO week of its own year', () => {
    expect(jumpPickerValue('week', '2026-12-28')).toEqual({ week: '2026-W53' });
    expect(jumpPickerValue('day', '2027-01-03')).toEqual({ value: '2027-01-03', week: '2026-W53' });
  });
});

describe('jumpAnchor (KK1-E1)', () => {
  it('a day shows that day in every view', () => {
    for (const mode of ['week', '3day', 'day'] as const) expect(jumpAnchor(mode, FRI, { date: '2027-03-17' })).toBe('2027-03-17');
  });

  it('a week shows its Monday in „Tag“ and „3 Tage“', () => {
    expect(jumpAnchor('day', FRI, { week: '2026-W50' })).toBe('2026-12-07');
    expect(jumpAnchor('3day', FRI, { week: '2026-W50' })).toBe('2026-12-07');
    // the shown week, too: its Monday (the rule, not the anchor)
    expect(jumpAnchor('day', FRI, { week: '2026-W41' })).toBe('2026-10-05');
  });

  it('a week in the week view: another week its Monday, the shown week keeps the anchor', () => {
    expect(jumpAnchor('week', FRI, { week: '2026-W50' })).toBe('2026-12-07');
    expect(jumpAnchor('week', FRI, { week: '2026-W41' })).toBe(FRI);
  });

  it('weeks across the turn of the year: KW 53 and KW 1', () => {
    expect(jumpAnchor('week', FRI, { week: '2026-W53' })).toBe('2026-12-28');
    expect(jumpAnchor('day', FRI, { week: '2027-W01' })).toBe('2027-01-04');
  });

  it('„ohne Datum“ is no target: nothing to do', () => {
    expect(jumpAnchor('week', FRI, { none: true })).toBeUndefined();
  });
});

describe('pickedWeek (r14-hw, E43: the board’s week from the same window)', () => {
  it('a week is itself, a day its ISO week (also across the turn of a year), „ohne Datum“ nothing', () => {
    expect(pickedWeek({ week: '2026-W51' })).toBe('2026-W51');
    expect(pickedWeek({ date: FRI })).toBe('2026-W41');
    expect(pickedWeek({ date: '2027-01-01' })).toBe('2026-W53');
    expect(pickedWeek({ none: true })).toBeUndefined();
  });
});
