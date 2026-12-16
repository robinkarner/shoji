// r13-g29 (G29-E2, requirement 1, Vitest): „+ Datum“ in the date picker – the reason of every day of a month in one pass (the same
// as exceptionAt's), the mode (days, or weeks for x times a week and a week without a day), a week's reason in week mode and the day
// it hands to skipRecurringDay, and „Nächstes Mal“ (nextSkippableDay) for day and week series, at most 400 days ahead. Dates:
// 2026-10-26 is a Monday (2026-W44), 2026-10-29 („today“) a Thursday.

import { describe, expect, it } from 'vitest';

import { addDays } from '../../src/core/domain/isoWeek';
import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import {
  exceptionAt,
  exceptionMode,
  exceptionReasons,
  NEXT_SKIP_DAYS,
  nextSkippableDay,
  weekExceptionAt,
  weekExceptionReasons,
} from '../../src/core/recurrence/exceptions';
import { dayEntryId, type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const TODAY = '2026-10-29';
const W44 = '2026-W44';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-19', createdAt: T, updatedAt: T, ...over });
const day = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T, ...over });
const item = (id: string, over: Partial<SeriesItem> = {}): SeriesItem => ({ id, title: 'Laufen', columnId: 'c1', week: W44, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });
const series = (sections: Recurrence[], days: RecurrenceDay[] = []) => ({ seriesId: 's1', sections, days });

describe('exceptionReasons: one pass over a month, the same reasons as exceptionAt', () => {
  it('„Mo, Mi, Fr“: in November exactly the due open days are free, every other day names exceptionAt’s reason', () => {
    const s = series([sec({ unit: 'week', every: 1, weekdays: [1, 3, 5] })], [day('2026-11-09', { skipped: true }), day('2026-10-30', { doneAt: T })]);
    const reasons = exceptionReasons(s, [], '2026-10-26', '2026-11-30', TODAY);
    expect(reasons.size).toBe(36);
    for (const [date, reason] of reasons) {
      const at = exceptionAt(s, [], date, TODAY);
      expect(reason).toBe('error' in at ? at.error : undefined);
    }
    const free = [...reasons].filter(([, r]) => r === undefined).map(([d]) => d);
    expect(free.slice(0, 4)).toEqual(['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-11']);
    expect(reasons.get('2026-10-28')).toBe('Vergangene Tage lässt du im Raster aus.');
    expect(reasons.get('2026-10-30')).toBe('30.10.2026 ist schon geschafft.');
    expect(reasons.get('2026-11-03')).toBe('Am 3.11.2026 ist nichts fällig.');
    expect(reasons.get('2026-11-09')).toBe('9.11.2026 ist schon ausgelassen.');
  });

  it('daily: from today on every day is free, a broken span gives nothing', () => {
    const s = series([sec()]);
    const reasons = exceptionReasons(s, [], TODAY, '2026-11-04', TODAY);
    expect([...reasons.values()]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(exceptionReasons(s, [], 'x', '2026-11-04', TODAY).size).toBe(0);
  });
});

describe('exceptionMode: days, or weeks for x times a week and a week without a day', () => {
  it('the pattern of the section running today, else the next one, else the last one', () => {
    expect(exceptionMode(series([sec()]), TODAY)).toBe('day');
    expect(exceptionMode(series([sec({ unit: 'week', every: 1, weekdays: [1, 3, 5] })]), TODAY)).toBe('day');
    expect(exceptionMode(series([sec({ unit: 'week', every: 1, timesPerWeek: 3 })]), TODAY)).toBe('week');
    expect(exceptionMode(series([sec({ unit: 'week', every: 1 })]), TODAY)).toBe('week');
    // daily until yesterday, three times a week from Monday next week: the next section counts
    const changed = [sec({ until: '2026-10-28' }), sec({ id: 's1~2026-11-02', from: '2026-11-02', unit: 'week', every: 1, timesPerWeek: 3 })];
    expect(exceptionMode(series(changed), TODAY)).toBe('week');
    // ended: the last section
    expect(exceptionMode(series([sec({ unit: 'week', every: 1, timesPerWeek: 3, until: '2026-10-20' })]), TODAY)).toBe('week');
  });
});

describe('weekExceptionAt: a week in week mode', () => {
  it('x times a week: this week and later ones are free, the day handed on is the first from today on; why not otherwise', () => {
    const s = series([sec({ unit: 'week', every: 1, timesPerWeek: 3 })], [day('2026-W46', { skipped: true })]);
    expect(weekExceptionAt(s, [], W44, TODAY)).toMatchObject({ target: { key: W44, scope: 'week' }, at: TODAY });
    expect(weekExceptionAt(s, [], '2026-W45', TODAY)).toMatchObject({ target: { key: '2026-W45' }, at: '2026-11-02' });
    expect(weekExceptionAt(s, [], '2026-W43', TODAY)).toEqual({ error: 'Vergangene Wochen lässt du im Raster aus.' });
    expect(weekExceptionAt(s, [], '2026-W46', TODAY)).toEqual({ error: 'KW 46 ist schon ausgelassen.' });
    expect(weekExceptionAt(s, [], 'x', TODAY)).toEqual({ error: 'Woche als KW eingeben, z. B. 52.' });
  });

  it('weekExceptionReasons: the six weeks of a month in one pass, the same reasons as weekExceptionAt', () => {
    const s = series([sec({ unit: 'week', every: 1, timesPerWeek: 3 })], [day('2026-W46', { skipped: true })]);
    const weeks = ['2026-W43', W44, '2026-W45', '2026-W46', '2026-W47', '2026-W48'];
    const reasons = weekExceptionReasons(s, [], weeks, TODAY);
    expect([...reasons.keys()]).toEqual(weeks);
    for (const w of weeks) {
      const at = weekExceptionAt(s, [], w, TODAY);
      expect(reasons.get(w)).toBe('error' in at ? at.error : undefined);
    }
    expect([...reasons].filter(([, r]) => r === undefined).map(([w]) => w)).toEqual([W44, '2026-W45', '2026-W47', '2026-W48']);
  });

  it('a week without a day: done is history; a pause has nothing due; a week of single days names that', () => {
    const noDay = series([sec({ unit: 'week', every: 1 })]);
    expect(weekExceptionAt(noDay, [item(weekItemId('s1', W44), { doneAt: T })], W44, TODAY)).toEqual({ error: 'KW 44 ist schon geschafft.' });
    const everyOther = series([sec({ unit: 'week', every: 2 })]);
    expect(weekExceptionAt(everyOther, [], '2026-W44', TODAY)).toEqual({ error: 'In KW 44 ist nichts fällig.' });
    const mixed = series([sec({ unit: 'week', every: 1, timesPerWeek: 3, until: '2026-11-01' }), sec({ id: 's1~2026-11-02', from: '2026-11-02' })]);
    expect(weekExceptionAt(mixed, [], '2026-W45', TODAY)).toEqual({ error: 'In KW 45 lässt du einzelne Tage aus.' });
  });
});

describe('nextSkippableDay („Nächstes Mal“)', () => {
  it('daily: today; done today – tomorrow; tomorrow skipped as well – the day after', () => {
    expect(nextSkippableDay(series([sec()]), [], TODAY)).toEqual({ date: TODAY });
    expect(nextSkippableDay(series([sec()], [day(TODAY, { doneAt: T })]), [], TODAY)).toEqual({ date: '2026-10-30' });
    expect(nextSkippableDay(series([sec()], [day(TODAY, { doneAt: T }), day('2026-10-30', { skipped: true })]), [], TODAY)).toEqual({ date: '2026-10-31' });
  });

  it('„Mo, Mi, Fr“ on a Thursday: Friday; a series from later on: its first day', () => {
    expect(nextSkippableDay(series([sec({ unit: 'week', every: 1, weekdays: [1, 3, 5] })]), [], TODAY)).toEqual({ date: '2026-10-30' });
    expect(nextSkippableDay(series([sec({ from: '2026-12-01' })]), [], TODAY)).toEqual({ date: '2026-12-01' });
  });

  it('week series: x times a week this week, skipped – the next; a week without a day done this week – the next', () => {
    const times = sec({ unit: 'week', every: 1, timesPerWeek: 3 });
    expect(nextSkippableDay(series([times]), [], TODAY)).toEqual({ week: W44 });
    expect(nextSkippableDay(series([times], [day(W44, { skipped: true })]), [], TODAY)).toEqual({ week: '2026-W45' });
    expect(nextSkippableDay(series([sec({ unit: 'week', every: 1 })]), [item(weekItemId('s1', W44), { doneAt: T })], TODAY)).toEqual({ week: '2026-W45' });
  });

  it('at most 400 days ahead: a series starting later, ended or wholly skipped has none', () => {
    expect(NEXT_SKIP_DAYS).toBe(400);
    expect(nextSkippableDay(series([sec({ from: addDays(TODAY, 400) })]), [], TODAY)).toEqual({ date: addDays(TODAY, 400) });
    expect(nextSkippableDay(series([sec({ from: addDays(TODAY, 401) })]), [], TODAY)).toBeUndefined();
    expect(nextSkippableDay(series([sec({ until: '2026-10-28' })]), [], TODAY)).toBeUndefined();
    expect(nextSkippableDay(series([sec({ unit: 'week', every: 1, timesPerWeek: 2, from: addDays(TODAY, 420) })]), [], TODAY)).toBeUndefined();
    expect(nextSkippableDay(series([sec()]), [], 'x')).toBeUndefined();
  });
});
