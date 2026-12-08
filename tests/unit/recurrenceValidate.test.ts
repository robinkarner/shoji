// Checks of recurrences (r13-u5w1, W1 requirement 2): every error code of a section, a day entry and a series with a case that
// raises it and the valid neighbour that does not.

import { describe, expect, it } from 'vitest';

import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { validateRecurrence, validateRecurrenceDay, validateSeries } from '../../src/core/domain/validate';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const ctx = { columns: [{ id: 'c1' }], timeRanges: [{ id: 'tr1' }] };
const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-26', createdAt: T, updatedAt: T, ...over });
const codes = (over: Partial<Recurrence>) => validateRecurrence(sec(over), ctx).map((e) => e.code);

describe('validateRecurrence', () => {
  it('valid sections of every pattern of G1 pass', () => {
    const valid: Partial<Recurrence>[] = [
      {},
      { every: 30, until: '2026-12-31' },
      { unit: 'week', every: 12, weekdays: [1, 3, 5], start: '07:00', end: '07:30' },
      { unit: 'week', weekdays: [1, 2, 3, 4, 5], timeRangeId: 'tr1', count: 999 },
      { unit: 'week', every: 2 },
      { unit: 'week', timesPerWeek: 7, start: '18:00', end: '18:15' },
      { unit: 'month', every: 12, monthBy: 'day', from: '2026-01-31' },
      { unit: 'month', monthBy: 'weekday', from: '2026-10-28' },
      { unit: 'month', monthBy: 'lastWeekday', from: '2026-10-28' },
      { unit: 'year', every: 10, from: '2028-02-29' },
      { id: 's1~2026-11-02', from: '2026-11-02' },
      { until: '2026-10-28', pause: { restCount: 7 } },
      { until: '2026-10-28', pause: { restUntil: '2026-12-31' } },
      { kind: 'event', labelId: 'l1', slotId: 'f1' },
      { counts: true, goal: { target: 30, since: '2026-10-26', by: '2026-12-31', atGoal: 'end' } },
    ];
    for (const v of valid) expect(codes(v), JSON.stringify(v)).toEqual([]);
  });

  it('identity, template, kind and compartment', () => {
    expect(codes({ id: 'other' })).toEqual(['REC_ID']);
    expect(codes({ id: 'a~b', seriesId: 'a~b' })).toEqual(['REC_ID']);
    expect(codes({ seriesId: '' })).toEqual(['REC_ID']);
    expect(codes({ title: '  ' })).toEqual(['REC_TITLE']);
    expect(codes({ title: 'x'.repeat(121) })).toEqual(['REC_TITLE']);
    expect(codes({ columnId: 'weg' })).toEqual(['REC_COLUMN_MISSING']);
    expect(codes({ kind: 'task' as never })).toEqual(['REC_KIND']);
    expect(codes({ slotId: '' })).toEqual(['REC_SLOT']);
  });

  it('pattern ranges by unit (G1)', () => {
    expect(codes({ unit: 'hour' as never })).toEqual(['REC_UNIT']);
    expect(codes({ every: 0 })).toEqual(['REC_EVERY']);
    expect(codes({ every: 31 })).toEqual(['REC_EVERY']);
    expect(codes({ every: 1.5 })).toEqual(['REC_EVERY']);
    expect(codes({ unit: 'week', every: 13 })).toEqual(['REC_EVERY']);
    expect(codes({ unit: 'year', every: 11, from: '2028-02-29' })).toEqual(['REC_EVERY']);
    expect(codes({ weekdays: [1] })).toEqual(['REC_WEEKDAYS']);
    expect(codes({ unit: 'week', weekdays: [] })).toEqual(['REC_WEEKDAYS']);
    expect(codes({ unit: 'week', weekdays: [3, 1] })).toEqual(['REC_WEEKDAYS']);
    expect(codes({ unit: 'week', weekdays: [1, 1] })).toEqual(['REC_WEEKDAYS']);
    expect(codes({ unit: 'week', weekdays: [8 as never] })).toEqual(['REC_WEEKDAYS']);
    expect(codes({ timesPerWeek: 2 })).toEqual(['REC_TIMES']);
    expect(codes({ unit: 'week', every: 2, timesPerWeek: 2 })).toEqual(['REC_TIMES']);
    expect(codes({ unit: 'week', weekdays: [1, 2], timesPerWeek: 2 })).toEqual(['REC_TIMES']);
    expect(codes({ unit: 'week', timesPerWeek: 8 })).toEqual(['REC_TIMES']);
    expect(codes({ unit: 'month' })).toEqual(['REC_MONTH_BY']);
    expect(codes({ unit: 'month', monthBy: 'lastWeekday', from: '2026-10-21' })).toEqual(['REC_MONTH_BY']);
    expect(codes({ monthBy: 'day' })).toEqual(['REC_MONTH_BY']);
  });

  it('start, end and pause', () => {
    expect(codes({ from: '2026-02-30' })).toEqual(['REC_FROM']);
    expect(codes({ until: '2026-10-25' })).toEqual(['REC_UNTIL']);
    expect(codes({ until: 'morgen' })).toEqual(['REC_UNTIL']);
    expect(codes({ count: 0 })).toEqual(['REC_COUNT']);
    expect(codes({ count: 1000 })).toEqual(['REC_COUNT']);
    expect(codes({ until: '2026-12-31', count: 5 })).toEqual(['REC_END_BOTH']);
    expect(codes({ pause: {} })).toEqual(['REC_PAUSE']);
    expect(codes({ until: '2026-10-28', pause: { restUntil: '2026-10-28' } })).toEqual(['REC_PAUSE']);
    expect(codes({ until: '2026-10-28', pause: { restCount: 0 } })).toEqual(['REC_PAUSE']);
    expect(codes({ until: '2026-10-28', pause: { restUntil: '2026-12-31', restCount: 3 } })).toEqual(['REC_PAUSE']);
  });

  it('time only for patterns with a date or points, never both kinds, at least 15 minutes', () => {
    expect(codes({ unit: 'week', start: '07:00', end: '08:00' })).toEqual(['REC_TIME']);
    expect(codes({ timeRangeId: 'tr1', start: '07:00', end: '08:00' })).toEqual(['REC_TIME']);
    expect(codes({ start: '07:00' })).toEqual(['REC_TIME']);
    expect(codes({ start: '07:00', end: '07:10' })).toEqual(['REC_TIME']);
    expect(codes({ start: '7:00', end: '08:00' })).toEqual(['REC_TIME']);
    expect(codes({ timeRangeId: 'weg' })).toEqual(['REC_TIME_RANGE_MISSING']);
    expect(validateRecurrence(sec({ timeRangeId: 'weg' }), { columns: ctx.columns })).toEqual([]);
  });

  it('goal only with „Als Routine zählen“, 1–999, since ≤ by', () => {
    const goal = { target: 30, since: '2026-10-26', atGoal: 'continue' as const };
    expect(codes({ goal })).toEqual(['REC_GOAL']);
    expect(codes({ counts: true, goal: { ...goal, target: 0 } })).toEqual(['REC_GOAL']);
    expect(codes({ counts: true, goal: { ...goal, target: 1000 } })).toEqual(['REC_GOAL']);
    expect(codes({ counts: true, goal: { ...goal, by: '2026-10-25' } })).toEqual(['REC_GOAL']);
    expect(codes({ counts: true, goal: { ...goal, since: 'heute' } })).toEqual(['REC_GOAL']);
    expect(codes({ counts: true, goal: { ...goal, atGoal: 'stop' as never } })).toEqual(['REC_GOAL']);
  });
});

describe('validateRecurrenceDay', () => {
  const entry = (over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: 's1~2026-10-28', seriesId: 's1', key: '2026-10-28', updatedAt: T, ...over });
  const dcodes = (over: Partial<RecurrenceDay>) => validateRecurrenceDay(entry(over)).map((e) => e.code);

  it('id from series and key; a date or a week; a move only of a date, within its week', () => {
    expect(dcodes({})).toEqual([]);
    expect(dcodes({ id: 's1~2026-W44', key: '2026-W44', skipped: true })).toEqual([]);
    expect(dcodes({ doneAt: T, movedDate: '2026-11-01', movedStart: '07:00', movedEnd: '08:00' })).toEqual([]);
    expect(dcodes({ movedTimeRangeId: 'tr1' })).toEqual([]);
    expect(dcodes({ id: 's1~2026-10-29' })).toEqual(['DAY_ID']);
    expect(dcodes({ id: 's1~morgen', key: 'morgen' })).toEqual(['DAY_KEY']);
    expect(dcodes({ movedDate: '2026-11-02' })).toEqual(['DAY_MOVED']);
    expect(dcodes({ id: 's1~2026-W44', key: '2026-W44', movedDate: '2026-10-28' })).toEqual(['DAY_MOVED']);
    expect(dcodes({ movedStart: '07:00' })).toEqual(['DAY_MOVED']);
    expect(dcodes({ movedStart: '07:00', movedEnd: '08:00', movedTimeRangeId: 'tr1' })).toEqual(['DAY_MOVED']);
  });
});

describe('validateSeries', () => {
  it('one series id; sections never overlap by their own start and end', () => {
    const head = sec({ until: '2026-10-28' });
    const tail = sec({ id: 's1~2026-10-29', from: '2026-10-29' });
    expect(validateSeries([])).toEqual([]);
    expect(validateSeries([head, tail])).toEqual([]);
    expect(validateSeries([sec({ until: '2026-10-28', pause: {} }), sec({ id: 's1~2026-11-09', from: '2026-11-09' })])).toEqual([]);
    expect(validateSeries([sec({ count: 3 }), sec({ id: 's1~2026-10-29', from: '2026-10-29' })])).toEqual([]);
    expect(validateSeries([sec({ count: 4 }), sec({ id: 's1~2026-10-29', from: '2026-10-29' })]).map((e) => e.code)).toEqual(['SERIES_OVERLAP']);
    expect(validateSeries([sec(), tail]).map((e) => e.code)).toEqual(['SERIES_OVERLAP']);
    expect(validateSeries([head, { ...tail, seriesId: 's2' }]).map((e) => e.code)).toEqual(['SERIES_MIXED']);
  });
});
