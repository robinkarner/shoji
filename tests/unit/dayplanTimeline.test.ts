// r14-tp1 (Auftrag runde14-1.1-tagesplan Paket TP1, TP-E6): the day plan's timeline rows – free time, load, now line – with the
// prototype's bugs 1, 2 and 7 each shown by a test, and the edge cases of requirement 5 that concern the timeline.

import { describe, expect, it } from 'vitest';

import { type DayRow, type GapRow, type ItemRow, rangeAt, timelineRows } from '../../src/core/dayplan/timeline';
import { hiddenAsDone } from '../../src/core/domain/doneFilter';
import { minutesOf } from '../../src/core/domain/isoWeek';
import type { Item } from '../../src/core/domain/types';
import { rangeLoads } from '../../src/core/layout/rangeLoad';
import { clockAt, item, min, partsOf, RANGES, routine, TUE, WED } from './dayplanFixture';

const gaps = (rows: DayRow[], rangeId?: string): GapRow[] => rows.filter((r): r is GapRow => r.kind === 'gap' && (rangeId === undefined || r.rangeId === rangeId));
const itemRows = (rows: DayRow[]): ItemRow[] => rows.filter((r): r is ItemRow => r.kind === 'item');
const rangeRow = (rows: DayRow[], id: string) => rows.find((r) => r.kind === 'range' && r.range.id === id) as Extract<DayRow, { kind: 'range' }>;
const span = (g: GapRow) => [g.from, g.to];

describe('timelineRows: free time', () => {
  it('bug 1: an appointment reaching into the next range takes its time there – the afternoon is free only from 14:00', () => {
    const appt = item({ date: WED, start: '11:00', end: '14:00', kind: 'event' });
    const rows = timelineRows(partsOf([appt], WED, TUE), RANGES, clockAt(WED, TUE));
    expect(gaps(rows, 'am').map(span)).toEqual([[min('08:00'), min('11:00')]]);
    // the prototype showed 13:00–17:00 as free here
    expect(gaps(rows, 'pm').map(span)).toEqual([[min('14:00'), min('17:00')]]);
    // the block stands once, in the range it begins in
    expect(itemRows(rows).map((r) => [r.entry.id, r.rangeId])).toEqual([[appt.id, 'am']]);
  });

  it('a block that begins before every range (outside) still takes the first range’s time', () => {
    const early = item({ date: WED, start: '07:30', end: '08:45' });
    const rows = timelineRows(partsOf([early], WED, TUE), RANGES, clockAt(WED, TUE));
    expect(rows[0]).toMatchObject({ kind: 'item', entry: { id: early.id } });
    expect(rows[0]).not.toHaveProperty('rangeId');
    expect(gaps(rows, 'am').map(span)).toEqual([[min('08:45'), min('12:00')]]);
  });

  it('bug 2: done tasks without a clock time no longer take free time – only the open estimate does', () => {
    const done = item({ date: WED, timeRangeId: 'pm', durationMin: 60, doneAt: 1 });
    const open = item({ date: WED, timeRangeId: 'pm', durationMin: 30, sortKey: 'a1' });
    const appt = item({ date: WED, timeRangeId: 'pm', durationMin: 45, kind: 'event', sortKey: 'a2' });
    const [g] = gaps(timelineRows(partsOf([done, open, appt], WED, TUE), RANGES, clockAt(WED, TUE)), 'pm');
    // the prototype took 60 + 30 (+ 45) here
    expect(g).toMatchObject({ open: 240, taken: 30, free: 210 });
  });

  it('the estimates fill the spans in order and stop at what is free', () => {
    const block = item({ date: WED, start: '09:00', end: '10:00' });
    const a = item({ date: WED, timeRangeId: 'am', durationMin: 45, sortKey: 'a1' });
    const b = item({ date: WED, timeRangeId: 'am', durationMin: 120, sortKey: 'a2' });
    const [g1, g2] = gaps(timelineRows(partsOf([block, a, b], WED, TUE), RANGES, clockAt(WED, TUE)), 'am');
    expect(g1).toMatchObject({ from: min('08:00'), to: min('09:00'), taken: 60, free: 0 });
    expect(g2).toMatchObject({ from: min('10:00'), to: min('12:00'), taken: 105, free: 15 });
  });

  it('on today only the time from now on is free; a span before now is past', () => {
    const block = item({ date: WED, start: '08:00', end: '08:30' });
    const later = item({ date: WED, start: '08:40', end: '09:00' });
    const task = item({ date: WED, timeRangeId: 'am', durationMin: 90, sortKey: 'a1' });
    const rows = timelineRows(partsOf([block, later, task], WED, WED), RANGES, clockAt(WED, WED, '10:00'));
    const [only, none] = gaps(rows, 'am');
    // 08:30–08:40 is under 15 minutes (no row); 09:00–12:00 holds now: 2 h are left, the estimate takes 90 min of them
    expect(only).toMatchObject({ from: min('09:00'), to: min('12:00'), now: min('10:00'), past: false, open: 120, taken: 90, free: 30 });
    expect(none).toBeUndefined();
    const evening = timelineRows(partsOf([], WED, WED), RANGES, clockAt(WED, WED, '13:30'));
    expect(gaps(evening, 'am')[0]).toMatchObject({ past: true, open: 0, free: 0 });
    expect(gaps(evening, 'pm')[0]).toMatchObject({ open: 210, now: min('13:30') });
  });

  it('a past day has no free time and every item is past', () => {
    const task = item({ date: TUE, start: '09:00', end: '10:00' });
    const rows = timelineRows(partsOf([task], TUE, WED), RANGES, clockAt(TUE, WED, '10:00'));
    expect(gaps(rows).every((g) => g.past && g.free === 0)).toBe(true);
    expect(itemRows(rows).every((r) => r.past)).toBe(true);
    expect(rows.some((r) => r.kind === 'now')).toBe(false);
  });

  it('a full range has no free span; two items at the same time stand both, the span begins after the later end', () => {
    const full = [item({ date: WED, start: '13:00', end: '15:00' }), item({ date: WED, start: '15:00', end: '17:00' })];
    expect(gaps(timelineRows(partsOf(full, WED, TUE), RANGES, clockAt(WED, TUE)), 'pm')).toEqual([]);
    const a = item({ date: WED, start: '09:00', end: '10:00', sortKey: 'a0' });
    const b = item({ date: WED, start: '09:00', end: '10:30', sortKey: 'a1' });
    const rows = timelineRows(partsOf([a, b], WED, TUE), RANGES, clockAt(WED, TUE));
    expect(itemRows(rows).map((r) => r.entry.id)).toEqual([a.id, b.id]);
    expect(gaps(rows, 'am').map(span)).toEqual([
      [min('08:00'), min('09:00')],
      [min('10:30'), min('12:00')],
    ]);
  });

  it('a free span under 15 minutes is no row; between ranges and without ranges there is no free time', () => {
    const a = item({ date: WED, start: '08:10', end: '11:50' });
    const rows = timelineRows(partsOf([a], WED, TUE), RANGES, clockAt(WED, TUE));
    expect(gaps(rows, 'am')).toEqual([]);
    expect(gaps(rows).some((g) => g.from >= min('12:00') && g.to <= min('13:00'))).toBe(false);
    const plain = timelineRows(partsOf([a, item({ date: WED, start: '15:00', end: '16:00' })], WED, TUE, { ranges: [] }), [], clockAt(WED, TUE));
    expect(plain.map((r) => r.kind)).toEqual(['item', 'item']);
  });

  it('a range that is gone: its item counts as without a clock time (loose), the timeline does not show it', () => {
    const lost = item({ date: WED, timeRangeId: 'gone', durationMin: 60 });
    const parts = partsOf([lost], WED, TUE);
    expect(parts.loose.map((e) => e.id)).toEqual([lost.id]);
    expect(itemRows(timelineRows(parts, RANGES, clockAt(WED, TUE)))).toEqual([]);
  });
});

describe('timelineRows: load as in the calendar (bug 7)', () => {
  /** The calendar's list for a range's load (CardChips rangeLoadText, DayColumn): the day's items of visible columns, done ones
   * left out where the calendar hides them, and the day's routine days. */
  function calendarLoad(items: Item[], day: string, hideDone: boolean, routineItems: Item[], rangeId: string) {
    const r = RANGES.find((x) => x.id === rangeId)!;
    const list = [...items, ...routineItems].filter((it) => it.date === day && !(hideDone && hiddenAsDone(it)));
    return rangeLoads(list, [{ id: r.id, fromMin: minutesOf(r.from), toMin: minutesOf(r.to) }])[0];
  }

  it('the same planned minutes, capacity, count without duration and excess as the calendar – also for a block from the morning', () => {
    const items = [
      item({ date: WED, start: '11:00', end: '14:00', kind: 'event' }),
      item({ date: WED, timeRangeId: 'pm', durationMin: 90, sortKey: 'a1' }),
      item({ date: WED, timeRangeId: 'pm', sortKey: 'a2' }),
      item({ date: WED, timeRangeId: 'pm', durationMin: 120, doneAt: 5, sortKey: 'a3' }),
    ];
    const day = routine({ date: WED, timeRangeId: 'pm' });
    const dayAsItem: Item = { id: day.id, title: day.title, columnId: day.columnId, week: '2026-W50', date: WED, timeRangeId: 'pm', sortKey: ' ', createdAt: 0, updatedAt: 0 };
    for (const showDone of [true, false]) {
      const rows = timelineRows(partsOf(items, WED, TUE, { routineDays: [day], showDone }), RANGES, clockAt(WED, TUE));
      expect(rangeRow(rows, 'pm').load).toEqual(calendarLoad(items, WED, !showDone, [dayAsItem], 'pm'));
      expect(rangeRow(rows, 'am').load).toEqual(calendarLoad(items, WED, !showDone, [dayAsItem], 'am'));
    }
    // the prototype counted the block from the morning in the afternoon not at all
    const pm = rangeRow(timelineRows(partsOf(items, WED, TUE, { routineDays: [day] }), RANGES, clockAt(WED, TUE)), 'pm').load;
    expect(pm).toMatchObject({ plannedMin: 60 + 90 + 120, capacityMin: 240, withoutDuration: 2, overMin: 30 });
  });
});

describe('timelineRows: rows, now line, edge cases', () => {
  it('a range shows its items without a clock time first (routine days lead), then its clock times', () => {
    const t = item({ date: WED, start: '09:00', end: '09:30' });
    const a = item({ date: WED, timeRangeId: 'am', sortKey: 'a1', columnId: 'c3' });
    const b = item({ date: WED, timeRangeId: 'am', sortKey: 'a0', columnId: 'c2' });
    const r = routine({ date: WED, timeRangeId: 'am' });
    const rows = timelineRows(partsOf([t, a, b], WED, TUE, { routineDays: [r] }), RANGES, clockAt(WED, TUE));
    expect(rows.filter((x) => x.kind !== 'gap').map((x) => x.key)).toEqual(['r-am', `i-${r.id}`, `i-${b.id}`, `i-${a.id}`, `i-${t.id}`, 'r-pm', 'r-eve']);
  });

  it('a running block carries the now line (no own row); inside a free span the span carries it; else it stands by time', () => {
    const run = item({ date: WED, start: '09:00', end: '10:00' });
    const rows = timelineRows(partsOf([run], WED, WED), RANGES, clockAt(WED, WED, '09:15'));
    expect(rows.some((r) => r.kind === 'now')).toBe(false);
    expect(itemRows(rows)[0].run).toEqual({ left: 45, share: 0.25 });
    const inGap = timelineRows(partsOf([run], WED, WED), RANGES, clockAt(WED, WED, '10:30'));
    expect(gaps(inGap, 'am')[1].now).toBe(min('10:30'));
    const between = timelineRows(partsOf([run], WED, WED), RANGES, clockAt(WED, WED, '12:30'));
    expect(between.map((r) => r.key)).toEqual(['r-am', 'g-am-480', `i-${run.id}`, 'g-am-600', 'now', 'r-pm', 'g-pm-780', 'r-eve', 'g-eve-1080']);
  });

  it('an item until 23:59 still runs at 23:59 and is not past', () => {
    const late = item({ date: WED, start: '23:00', end: '23:59' });
    const [row] = itemRows(timelineRows(partsOf([late], WED, WED, { ranges: [] }), [], clockAt(WED, WED, '23:59')));
    expect(row.past).toBe(false);
    expect(row.run).toEqual({ left: 1, share: 59 / 60 });
  });

  it('a change of daylight saving time does nothing: times are strings (29 March 2026)', () => {
    const night = item({ date: '2026-03-29', week: '2026-W13', start: '02:00', end: '03:00' });
    const [row] = itemRows(timelineRows(partsOf([night], '2026-03-29', '2026-03-28', { ranges: [] }), [], clockAt('2026-03-29', '2026-03-28')));
    expect([row.start, row.end]).toEqual([120, 180]);
  });

  it('rangeAt finds the range of a minute (from ≤ m < to)', () => {
    expect(rangeAt(RANGES, min('08:00'))?.id).toBe('am');
    expect(rangeAt(RANGES, min('12:00'))).toBeUndefined();
    expect(rangeAt(RANGES, min('16:59'))?.id).toBe('pm');
  });
});
