// r13-w5 (W5 requirements 1, 2, 4 and 8, main build): what the calendar's routine days add to the core – the packing in the hour
// grid takes routine days like any item (they come from `occurrences` in the same form), the board's point of a moved day stays
// on its own day with its state and where it went (requirement 4), a check or a skip of a moved day picks its occurrence by its
// original date, the move tells the rule's time (the toast offers „Ab hier übernehmen“ for another one), and the `Repeat` of a
// week item with one day takes the room of one more sign in a compact block. Dates: 2026-10-26 is a Monday (2026-W44),
// 2026-10-29 („today“) a Thursday.

import { describe, expect, it } from 'vitest';

import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { packOverlaps } from '../../src/core/layout/calendarPacking';
import { type CompactBlockMetrics, compactTextWidth } from '../../src/core/layout/compactBlock';
import { calendarDaysOfWeek, moveDay } from '../../src/core/recurrence/calendarDays';
import { skipTargetAt } from '../../src/core/recurrence/exceptions';
import { dotToggles, routineFace } from '../../src/core/recurrence/face';
import { dayEntryId } from '../../src/core/recurrence/ids';
import { toggleDay } from '../../src/core/recurrence/toggleDay';
import { weekView } from '../../src/core/recurrence/weekView';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const TODAY = '2026-10-29';
const W44 = '2026-W44';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-26', createdAt: T, updatedAt: T, ...over });
const day = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T, ...over });
const series = (sections: Recurrence[], days: RecurrenceDay[] = []) => ({ seriesId: 's1', sections, days });
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

describe('packing with routine days (requirement 8: „Packung mit Routine-Einträgen“)', () => {
  it('a routine day at its time packs beside an overlapping item; moved away it takes the full width', () => {
    const days = calendarDaysOfWeek(series([sec({ start: '07:00', end: '07:30' })]), [], W44, TODAY);
    const tue = days.find((d) => d.date === '2026-10-27');
    expect(tue?.time).toEqual({ kind: 'time', start: '07:00', end: '07:30' });
    const block = (d: NonNullable<typeof tue>) => (d.time.kind === 'time' ? { id: dayEntryId(d.seriesId, d.key), startMin: minutes(d.time.start), endMin: minutes(d.time.end) } : null);
    const meeting = { id: 'item-1', startMin: minutes('07:15'), endMin: minutes('08:00') };
    const packed = packOverlaps([block(tue!)!, meeting]);
    expect(packed.map((p) => [p.id, p.column, p.columnCount])).toEqual([
      ['s1~2026-10-27', 0, 2],
      ['item-1', 1, 2],
    ]);
    // the same day moved to 09:00 (only this day): no overlap, each alone
    const moved = calendarDaysOfWeek(series([sec({ start: '07:00', end: '07:30' })], [day('2026-10-27', { movedStart: '09:00', movedEnd: '09:30' })]), [], W44, TODAY).find((d) => d.key === '2026-10-27')!;
    const again = packOverlaps([block(moved)!, meeting]);
    expect(again.every((p) => p.columnCount === 1)).toBe(true);
  });

  it('ten daily routines without a time: ten all-day days on every day of the week (the row counts them for „+ n weitere“)', () => {
    const per = new Map<string, number>();
    for (let i = 0; i < 10; i++) {
      const s = sec({ id: `s${i}`, seriesId: `s${i}` });
      for (const d of calendarDaysOfWeek({ seriesId: `s${i}`, sections: [s], days: [] }, [], W44, TODAY)) per.set(d.date, (per.get(d.date) ?? 0) + (d.time.kind === 'allDay' ? 1 : 0));
    }
    expect([...per.values()]).toEqual([10, 10, 10, 10, 10, 10, 10]);
  });
});

describe('the board point of a moved day (requirement 4: „Im Board bleibt der Punkt am ursprünglichen Tag“)', () => {
  it('stays on its day with the state it has where it lies, `movedTo` for the tooltip; the mouse switches it while that day is ≤ today', () => {
    const moved = day('2026-10-27', { movedDate: '2026-10-30' });
    const view = weekView([sec()], [moved], [], W44, TODAY);
    const tue = view.dots.find((d) => d.date === '2026-10-27')!;
    expect(tue).toEqual({ date: '2026-10-27', state: 'upcoming', movedTo: '2026-10-30' });
    // Friday is in the future: no click; moved to Wednesday (past) it is missed and takes the click
    expect(dotToggles(tue, TODAY)).toBe(false);
    const back = weekView([sec()], [day('2026-10-27', { movedDate: '2026-10-28' })], [], W44, TODAY).dots.find((d) => d.date === '2026-10-27')!;
    expect(back).toEqual({ date: '2026-10-27', state: 'missed', movedTo: '2026-10-28' });
    expect(dotToggles(back, TODAY)).toBe(true);
    // checked where it lies, the point on Tuesday is done; Wednesday's own point is untouched
    const t = toggleDay(series([sec()], [day('2026-10-27', { movedDate: '2026-10-28' })]), [], '2026-10-28', TODAY, T, '2026-10-27');
    const after = weekView([sec()], [t!.entry.after], [], W44, TODAY);
    expect(after.dots.slice(1, 3)).toEqual([
      { date: '2026-10-27', state: 'done', movedTo: '2026-10-28' },
      { date: '2026-10-28', state: 'missed' },
    ]);
  });
});

describe('skip by key (the routine day card, the point menu)', () => {
  it('skipTargetAt picks the occurrence by its original date among those on a day; without a key the day’s own goes first', () => {
    const sr = series([sec()], [day('2026-10-27', { movedDate: '2026-10-28' })]);
    expect(skipTargetAt(sr, [], '2026-10-28', '2026-10-27')?.key).toBe('2026-10-27');
    expect(skipTargetAt(sr, [], '2026-10-28')?.key).toBe('2026-10-28');
    expect(skipTargetAt(sr, [], '2026-10-28', '2026-10-26')).toBeUndefined();
  });
});

describe('R13-W5-B3: the today row takes the occurrence that lies today (BM-14, W-E11)', () => {
  // Monday and Wednesday; today is Thursday – not due by the pattern
  const monWed = sec({ unit: 'week', weekdays: [1, 3] });

  it('a day moved onto today (not due by the pattern): the row is a check, „verschoben von Mo“; its check is that occurrence', () => {
    const days = [day('2026-10-26', { movedDate: TODAY })];
    const face = routineFace([monWed], days, W44, TODAY);
    // r14-gf9 (N220): „heute“ as in the card's meta line, no weekday after it
    expect(face.today).toMatchObject({ kind: 'check', date: TODAY, done: false, head: 'heute', tail: 'verschoben von Mo' });
    // the same occurrence as toggleDay without a pick (the row's circle, the D key, the circle outside the row)
    const t = toggleDay(series([monWed], days), [], TODAY, TODAY, T);
    expect(t?.key).toBe('2026-10-26');
    const checked = routineFace([monWed], [t!.entry.after], W44, TODAY);
    expect(checked.today).toMatchObject({ kind: 'check', done: true });
    expect(checked.key).not.toBe(face.key);
    // Monday's point stays on Monday, done where it lies now
    expect(checked.dots[0]).toEqual({ date: '2026-10-26', state: 'done', movedTo: TODAY });
  });

  it('today’s own occurrence moved away: no circle today, „nächster“ names where it lies; moved to the past and done it is no check of today', () => {
    const daily = sec();
    const later = routineFace([daily], [day(TODAY, { movedDate: '2026-10-31' })], W44, TODAY);
    // r14-gf9 (N220): Friday is tomorrow – „morgen“ as on the board
    expect(later.today).toMatchObject({ kind: 'note', label: 'nächster: morgen' });
    const earlier = routineFace([daily], [day(TODAY, { movedDate: '2026-10-27', doneAt: T })], W44, TODAY);
    expect(earlier.today?.kind).toBe('note');
    expect(toggleDay(series([daily], [day(TODAY, { movedDate: '2026-10-27', doneAt: T })]), [], TODAY, TODAY, T)).toBeUndefined();
  });

  it('today’s own skipped and another moved here: the moved one (the row and the toggle agree)', () => {
    const daily = sec();
    const days = [day(TODAY, { skipped: true }), day('2026-10-27', { movedDate: TODAY })];
    expect(routineFace([daily], days, W44, TODAY).today).toMatchObject({ kind: 'check', tail: 'verschoben von Di' });
    expect(toggleDay(series([daily], days), [], TODAY, TODAY, T)?.key).toBe('2026-10-27');
    // without a moved one, the skipped own day keeps its note (as before W5)
    expect(routineFace([daily], [day(TODAY, { skipped: true })], W44, TODAY).today?.kind).toBe('note');
  });
});

describe('R13-W5-B4: an appointment series’ days are never missed (W-E12: normal appointments in the calendar)', () => {
  it('past days are `past`, today `open`, later `upcoming`; never done, never missed', () => {
    const ev = sec({ kind: 'event', unit: 'week', weekdays: [2, 4, 6], start: '18:00', end: '19:00' });
    const list = calendarDaysOfWeek(series([ev], [day('2026-10-27', { doneAt: T })]), [], W44, TODAY);
    expect(list.map((d) => [d.date, d.state])).toEqual([
      ['2026-10-27', 'past'],
      ['2026-10-29', 'open'],
      ['2026-10-31', 'upcoming'],
    ]);
    expect(list.every((d) => d.event && d.doneAt === undefined)).toBe(true);
  });
});

describe('moveDay tells the rule’s time (the toast’s „Ab hier übernehmen“)', () => {
  it('ruleTime is the time the rule gives the day; the edit carries no other field', () => {
    const m = moveDay(series([sec({ start: '07:00', end: '07:30' })]), '2026-10-27', { date: '2026-10-28', time: { kind: 'time', start: '09:00', end: '09:30' } }, T);
    expect(m?.ruleTime).toEqual({ kind: 'time', start: '07:00', end: '07:30' });
    expect(Object.keys(m!.after).sort()).toEqual(['id', 'key', 'movedDate', 'movedEnd', 'movedStart', 'seriesId', 'updatedAt']);
  });
});

describe('compactTextWidth with `Repeat` (requirement 1: a week item with one day carries it)', () => {
  const M: CompactBlockMetrics = { borderLeft: 3, borderRight: 1, padX: 6, padXNarrow: 4, narrowBelow: 60, checkboxReserve: 22, checkboxMinWidth: 60, clipReserve: 16, oneLineH: 26, titleLine: 16, timeLine: 16, maxLines: 6, minWrapWidth: 60 };
  it('one sign takes clipReserve, paperclip and Repeat together two', () => {
    const base = compactTextWidth({ width: 200, clip: false }, M);
    expect(compactTextWidth({ width: 200, clip: false, repeat: true }, M)).toBe(base - 16);
    expect(compactTextWidth({ width: 200, clip: true, repeat: true }, M)).toBe(base - 32);
  });
});
