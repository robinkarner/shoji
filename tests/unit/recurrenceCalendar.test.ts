// r13-w5 (W5 requirements 1, 4 and 8, Anlauf): routine days in the calendar – the days of one ISO week from `occurrences`
// (all-day without a time, at the rule's time, moved within the week), their states, what does not appear (skipped, paused, not
// due, x times a week, at most one day a week), title and column of the week's item; moving a day (W-E10: within its week only,
// a move back clears the fields and keeps the entry, never an all-day day for a rule with a time) and checking by key – the same
// day entry the board's point writes. Dates: 2026-10-26 is a Monday (2026-W44), 2026-10-29 („today“) a Thursday.

import { describe, expect, it } from 'vitest';

import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { validateRecurrenceDay } from '../../src/core/domain/validate';
import { dayEntryId, type SeriesItem } from '../../src/core/recurrence/ids';
import { toggleDay } from '../../src/core/recurrence/toggleDay';
import { weekView } from '../../src/core/recurrence/weekView';
import { calendarDaysOfWeek, moveDay, movedTimeOf, showsDaysInCalendar } from '../../src/core/recurrence/calendarDays';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const TODAY = '2026-10-29';
const W44 = '2026-W44';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-26', createdAt: T, updatedAt: T, ...over });
const day = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T, ...over });
const item = (id: string, over: Partial<SeriesItem> = {}): SeriesItem => ({ id, title: 'Laufen', columnId: 'c1', week: W44, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });
const series = (sections: Recurrence[], days: RecurrenceDay[] = []) => ({ seriesId: 's1', sections, days });

describe('calendarDaysOfWeek: the routine days of one week', () => {
  it('a daily routine without a time: seven all-day days, states by today and the checks', () => {
    const list = calendarDaysOfWeek(series([sec()], [day('2026-10-26', { doneAt: T })]), [], W44, TODAY);
    expect(list.map((d) => d.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(list.map((d) => d.state)).toEqual(['done', 'missed', 'missed', 'open', 'upcoming', 'upcoming', 'upcoming']);
    expect(list.every((d) => d.time.kind === 'allDay' && d.ruleTime.kind === 'allDay' && d.week === W44 && !d.event)).toBe(true);
    expect(list[0].doneAt).toBe(T);
    expect(list[1].doneAt).toBeUndefined();
  });

  it('a routine with a clock time stands at that time; one with a time range in its range', () => {
    const timed = calendarDaysOfWeek(series([sec({ start: '07:00', end: '07:30' })]), [], W44, TODAY);
    expect(timed).toHaveLength(7);
    expect(timed[0].time).toEqual({ kind: 'time', start: '07:00', end: '07:30' });
    const ranged = calendarDaysOfWeek(series([sec({ timeRangeId: 'tr-morning' })]), [], W44, TODAY);
    expect(ranged[0].time).toEqual({ kind: 'range', timeRangeId: 'tr-morning' });
  });

  it('skipped, paused and not due days do not appear; the series begins mid-week', () => {
    const skipped = calendarDaysOfWeek(series([sec()], [day('2026-10-27', { skipped: true })]), [], W44, TODAY);
    expect(skipped.map((d) => d.key)).not.toContain('2026-10-27');
    expect(skipped).toHaveLength(6);
    // paused from Wednesday to Friday: a gap between two sections (W-E8)
    const paused = calendarDaysOfWeek(series([sec({ until: '2026-10-27', pause: {} }), sec({ id: 's1~2026-10-31', from: '2026-10-31' })]), [], W44, TODAY);
    expect(paused.map((d) => d.key)).toEqual(['2026-10-26', '2026-10-27', '2026-10-31', '2026-11-01']);
    const weekdays = calendarDaysOfWeek(series([sec({ unit: 'week', weekdays: [1, 3, 5] })]), [], W44, TODAY);
    expect(weekdays.map((d) => d.key)).toEqual(['2026-10-26', '2026-10-28', '2026-10-30']);
    const late = calendarDaysOfWeek(series([sec({ from: '2026-10-29' })]), [], W44, TODAY);
    expect(late.map((d) => d.key)).toEqual(['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  });

  it('x times a week and patterns with at most one day a week stand elsewhere (tray, real items): no days', () => {
    expect(calendarDaysOfWeek(series([sec({ unit: 'week', timesPerWeek: 3 })]), [], W44, TODAY)).toEqual([]);
    expect(calendarDaysOfWeek(series([sec({ unit: 'week', weekdays: [5] })]), [], W44, TODAY)).toEqual([]);
    expect(calendarDaysOfWeek(series([sec({ unit: 'week' })]), [], W44, TODAY)).toEqual([]);
    expect(calendarDaysOfWeek(series([sec({ every: 7 })]), [], W44, TODAY)).toEqual([]);
    expect(showsDaysInCalendar(sec())).toBe(true);
    expect(showsDaysInCalendar(sec({ unit: 'week', timesPerWeek: 3 }))).toBe(false);
    expect(showsDaysInCalendar(sec({ unit: 'week', weekdays: [5] }))).toBe(false);
  });

  it('title, column and label come from the week item (a week moved to another column takes its colour along)', () => {
    const own = item(`s1~${W44}`, { columnId: 'c2', labelId: 'lb', sortKey: 'a3' });
    const list = calendarDaysOfWeek(series([sec()]), [own, item('other', { recurrenceId: 'x' })], W44, TODAY);
    expect(list.every((d) => d.columnId === 'c2' && d.labelId === 'lb' && d.order === 'a3')).toBe(true);
    const bare = calendarDaysOfWeek(series([sec({ labelId: 'lr' })]), [], W44, TODAY);
    expect(bare.every((d) => d.columnId === 'c1' && d.labelId === 'lr' && d.order === '')).toBe(true);
  });

  it('a moved day lies on its new day at its new time, keeps its key and names where it came from', () => {
    const moved = calendarDaysOfWeek(series([sec()], [day('2026-10-27', { movedDate: '2026-10-30', movedStart: '18:00', movedEnd: '18:45' })]), [], W44, TODAY);
    const d = moved.find((x) => x.key === '2026-10-27');
    expect(d).toMatchObject({ date: '2026-10-30', movedFrom: '2026-10-27', time: { kind: 'time', start: '18:00', end: '18:45' }, ruleTime: { kind: 'allDay' }, state: 'upcoming' });
    // two days on Friday now, sorted by the day they lie on, then by key
    expect(moved.filter((x) => x.date === '2026-10-30').map((x) => x.key)).toEqual(['2026-10-27', '2026-10-30']);
  });

  it('an appointment series (W-E12): days without a check', () => {
    const list = calendarDaysOfWeek(series([sec({ kind: 'event', unit: 'week', weekdays: [2, 4], start: '18:00', end: '19:00' })]), [], W44, TODAY);
    expect(list.map((d) => [d.key, d.event])).toEqual([
      ['2026-10-27', true],
      ['2026-10-29', true],
    ]);
  });
});

describe('moveDay: a routine day within its week (W-E10)', () => {
  const s = series([sec()]);

  it('to another day of the week: one entry with the moved date, valid for the day entry rules', () => {
    const m = moveDay(s, '2026-10-27', { date: '2026-10-29', time: { kind: 'allDay' } }, T);
    expect(m?.before).toBeNull();
    expect(m?.after).toEqual({ id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', movedDate: '2026-10-29', updatedAt: T });
    expect(validateRecurrenceDay(m!.after)).toEqual([]);
  });

  it('to a clock time on the same day; back to the original day and the rule time clears the fields, keeps the entry and its check', () => {
    const m = moveDay(s, '2026-10-27', { date: '2026-10-27', time: { kind: 'time', start: '09:00', end: '10:00' } }, T);
    expect(m?.after).toMatchObject({ movedStart: '09:00', movedEnd: '10:00' });
    expect(m?.after.movedDate).toBeUndefined();
    const checked = series([sec()], [{ ...m!.after, doneAt: T - 1 }]);
    const back = moveDay(checked, '2026-10-27', { date: '2026-10-27', time: { kind: 'allDay' } }, T + 1);
    expect(back?.after).toEqual({ id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', doneAt: T - 1, updatedAt: T + 1 });
  });

  it('a time range; a rule with a time: the all-day row is not allowed, the rule time clears the move', () => {
    expect(moveDay(s, '2026-10-27', { date: '2026-10-28', time: { kind: 'range', timeRangeId: 'tr' } }, T)?.after).toMatchObject({ movedDate: '2026-10-28', movedTimeRangeId: 'tr' });
    const timed = series([sec({ start: '07:00', end: '07:30' })]);
    expect(moveDay(timed, '2026-10-27', { date: '2026-10-28', time: { kind: 'allDay' } }, T)).toBeUndefined();
    const ruled = moveDay(timed, '2026-10-27', { date: '2026-10-28', time: { kind: 'time', start: '07:00', end: '07:30' } }, T);
    expect(ruled?.after).toEqual({ id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', movedDate: '2026-10-28', updatedAt: T });
  });

  it('refused: another week, the place it stands on, a skipped day, a day that is not due, no points', () => {
    expect(moveDay(s, '2026-10-27', { date: '2026-11-02', time: { kind: 'allDay' } }, T)).toBeUndefined();
    expect(moveDay(s, '2026-11-01', { date: '2026-10-26', time: { kind: 'allDay' } }, T)?.after.movedDate).toBe('2026-10-26');
    expect(moveDay(s, '2026-10-27', { date: '2026-10-27', time: { kind: 'allDay' } }, T)).toBeUndefined();
    expect(moveDay(series([sec()], [day('2026-10-27', { skipped: true })]), '2026-10-27', { date: '2026-10-28', time: { kind: 'allDay' } }, T)).toBeUndefined();
    expect(moveDay(series([sec({ unit: 'week', weekdays: [1, 3] })]), '2026-10-27', { date: '2026-10-28', time: { kind: 'allDay' } }, T)).toBeUndefined();
    expect(moveDay(series([sec({ unit: 'week', weekdays: [2] })]), '2026-10-27', { date: '2026-10-28', time: { kind: 'allDay' } }, T)).toBeUndefined();
    expect(moveDay(s, '2026-10-27', { date: '2026-10-28', time: { kind: 'time', start: '10:00', end: '09:00' } }, T)).toBeUndefined();
  });
});

describe('the check in the calendar is the board point’s day entry', () => {
  it('toggleDay by key writes <seriesId>~<original date>; the week view shows the check on the day it lies now', () => {
    const moved = day('2026-10-27', { movedDate: '2026-10-28' });
    const sr = series([sec()], [moved]);
    const own = [item(`s1~${W44}`)];
    // two occurrences on Wednesday now: the key picks the moved one, the day alone the first
    const byKey = toggleDay(sr, own, '2026-10-28', TODAY, T, '2026-10-27');
    expect(byKey?.entry.id).toBe('s1~2026-10-27');
    expect(byKey?.entry.after).toMatchObject({ movedDate: '2026-10-28', doneAt: T });
    const other = toggleDay(sr, own, '2026-10-28', TODAY, T, '2026-10-28');
    expect(other?.entry.id).toBe('s1~2026-10-28');
    // a key whose day lies elsewhere does not switch
    expect(toggleDay(sr, own, '2026-10-27', TODAY, T, '2026-10-27')).toBeUndefined();
    const after = calendarDaysOfWeek(series([sec()], [byKey!.entry.after]), own, W44, TODAY);
    expect(after.find((d) => d.key === '2026-10-27')?.state).toBe('done');
    // the board counts the same entry (x/y); its point stays at the original day with the state, „verschoben auf Mi“ (W5
    // requirement 4); Wednesday's point is Wednesday's own occurrence
    const view = weekView([sec()], [byKey!.entry.after], own, W44, TODAY);
    expect(view.done).toBe(1);
    expect(view.dots.find((d) => d.date === '2026-10-27')).toEqual({ date: '2026-10-27', state: 'done', movedTo: '2026-10-28' });
    expect(view.dots.find((d) => d.date === '2026-10-28')).toEqual({ date: '2026-10-28', state: 'missed' });
    // without a key the day's own occurrence goes first (the today row, a point of the board)
    expect(toggleDay(sr, own, '2026-10-28', TODAY, T)?.entry.id).toBe('s1~2026-10-28');
  });

  it('a future day takes no check (upcoming)', () => {
    expect(toggleDay(series([sec()]), [], '2026-10-30', TODAY, T, '2026-10-30')).toBeUndefined();
  });
});

// r13-h6: the one movedTimeOf of the calendar days and the ICS export (icsSeries.ts: a moved time, else the rule's)
describe('movedTimeOf: the moved time of a day entry', () => {
  it('a time range wins, then start and end; only a day moved, half a time or no entry give undefined', () => {
    expect(movedTimeOf(day('2026-10-27', { movedTimeRangeId: 'tr1' }))).toEqual({ kind: 'range', timeRangeId: 'tr1' });
    expect(movedTimeOf(day('2026-10-27', { movedTimeRangeId: 'tr1', movedStart: '07:00', movedEnd: '08:00' }))).toEqual({ kind: 'range', timeRangeId: 'tr1' });
    expect(movedTimeOf(day('2026-10-27', { movedStart: '07:00', movedEnd: '08:00' }))).toEqual({ kind: 'time', start: '07:00', end: '08:00' });
    expect(movedTimeOf(day('2026-10-27', { movedDate: '2026-10-28' }))).toBeUndefined();
    expect(movedTimeOf(day('2026-10-27', { movedStart: '07:00' }))).toBeUndefined();
    expect(movedTimeOf(day('2026-10-27', { movedEnd: '08:00' }))).toBeUndefined();
    expect(movedTimeOf(day('2026-10-27'))).toBeUndefined();
    expect(movedTimeOf(undefined)).toBeUndefined();
  });

  it('a day moved to a time shows there in the calendar (moveDay writes what movedTimeOf reads)', () => {
    const moved = moveDay(series([sec()]), '2026-10-27', { date: '2026-10-27', time: { kind: 'time', start: '07:00', end: '08:00' } }, T);
    expect(moved && movedTimeOf(moved.after)).toEqual({ kind: 'time', start: '07:00', end: '08:00' });
  });
});
