// r14-tp1 (Auftrag runde14-1.1-tagesplan Paket TP1, TP-E8): the day plan's actions as patches – Beginnen, Pause, into the day or
// free time, next free time, Auf morgen / Rest auf morgen, Umordnen im Bereich – with the prototype's bugs 4, 5 and 6 each shown
// by a test, and the edge cases of requirement 5 that concern actions.

import { describe, expect, it } from 'vitest';

import { beginPlan, nextFree, nextFreePlan, pausePlan, planInto, reorderPlan, staysInWeek, tomorrowPlan } from '../../src/core/dayplan/dayActions';
import { timelineRows } from '../../src/core/dayplan/timeline';
import { applyPatch } from '../../src/core/domain/moveRules';
import { compareBySortKey } from '../../src/core/domain/sortKeys';
import type { Id, Item, Patch } from '../../src/core/domain/types';
import { clockAt, item, min, NEXT_MON, partsOf, RANGES, SUN, THU, TUE, WED } from './dayplanFixture';

const after = (it: Item, patches: Patch[] | undefined) => applyPatch(it, patches?.find((p) => p.itemId === it.id)?.after ?? {});
const store = (list: Item[]): Record<Id, Item> => Object.fromEntries(list.map((i) => [i.id, i]));

describe('beginPlan', () => {
  it('bug 6: the start is now rounded DOWN to 5 minutes – at 09:02 it begins 09:00 (the prototype gave 09:05)', () => {
    const task = item({ date: WED, timeRangeId: 'am', durationMin: 45 });
    const plan = beginPlan(task, clockAt(WED, WED, '09:02'));
    expect(plan?.label).toBe('Begonnen um 09:00');
    expect(plan?.patches).toHaveLength(1);
    expect(after(task, plan?.patches)).toMatchObject({ date: WED, start: '09:00', end: '09:45' });
    expect(after(task, plan?.patches).timeRangeId).toBeUndefined();
    expect(plan?.patches[0].before).toMatchObject({ timeRangeId: 'am' });
  });

  it('the duration is the estimate, else 30 minutes, at least 15 (an estimate of 5 minutes gives 15)', () => {
    const plain = item({ date: WED });
    expect(after(plain, beginPlan(plain, clockAt(WED, WED, '10:00'))?.patches)).toMatchObject({ start: '10:00', end: '10:30' });
    const short = item({ date: WED, durationMin: 5 });
    expect(after(short, beginPlan(short, clockAt(WED, WED, '10:00'))?.patches)).toMatchObject({ start: '10:00', end: '10:15' });
  });

  it('near midnight the duration gets shorter, never the start earlier: 23:38 → 23:35–23:59; from 23:40 (and at 23:45) none', () => {
    const task = item({ date: WED, durationMin: 60 });
    expect(after(task, beginPlan(task, clockAt(WED, WED, '23:38'))?.patches)).toMatchObject({ start: '23:35', end: '23:59' });
    expect(beginPlan(task, clockAt(WED, WED, '23:40'))).toBeUndefined();
    expect(beginPlan(task, clockAt(WED, WED, '23:45'))).toBeUndefined();
  });

  it('only today, only an open task; a „seit …“ task begins on today', () => {
    const task = item({ date: WED });
    expect(beginPlan(task, clockAt(WED, TUE, '10:00'))).toBeUndefined();
    expect(beginPlan(item({ date: WED, kind: 'event' }), clockAt(WED, WED, '10:00'))).toBeUndefined();
    expect(beginPlan(item({ date: WED, doneAt: 1 }), clockAt(WED, WED, '10:00'))).toBeUndefined();
    const since = item({ date: TUE, durationMin: 20 });
    expect(after(since, beginPlan(since, clockAt(WED, WED, '10:00'))?.patches)).toMatchObject({ date: WED, start: '10:00', end: '10:20' });
  });
});

describe('pausePlan', () => {
  it('a running task gives up its clock time, goes into the range of its start; the rest (to 5 min, at least 5) is its estimate', () => {
    const run = item({ date: WED, start: '09:00', end: '10:00' });
    const plan = pausePlan(run, clockAt(WED, WED, '09:22'), RANGES);
    expect(plan?.label).toBe('Pausiert · noch ~40 min');
    const a = after(run, plan?.patches);
    expect([a.start, a.end, a.timeRangeId, a.durationMin]).toEqual([undefined, undefined, 'am', 40]);
    expect(after(run, pausePlan(run, clockAt(WED, WED, '09:59'), RANGES)?.patches).durationMin).toBe(5);
  });

  it('without a range at its start it goes into the day without clock time; not running = no pause', () => {
    const run = item({ date: WED, start: '12:10', end: '12:50' });
    const a = after(run, pausePlan(run, clockAt(WED, WED, '12:20'), RANGES)?.patches);
    expect([a.start, a.timeRangeId, a.durationMin, a.date]).toEqual([undefined, undefined, 30, WED]);
    expect(pausePlan(run, clockAt(WED, WED, '12:50'), RANGES)).toBeUndefined();
    expect(pausePlan(run, clockAt(WED, TUE, '12:20'), RANGES)).toBeUndefined();
  });
});

describe('planInto and nextFree', () => {
  it('bug 5: into free time that has begun – the start is not in the past (10:02 → 10:05)', () => {
    const task = item({ durationMin: 45 });
    const plan = planInto(task, { kind: 'gap', from: min('09:00'), to: min('12:00') }, clockAt(WED, WED, '10:02'));
    expect(plan?.label).toBe('Eingeplant um 10:05');
    expect(after(task, plan?.patches)).toMatchObject({ date: WED, start: '10:05', end: '10:50' });
    expect(planInto(task, { kind: 'gap', from: min('09:00'), to: min('10:00') }, clockAt(WED, WED, '10:02'))).toBeUndefined();
    expect(after(task, planInto(task, { kind: 'gap', from: min('09:00') }, clockAt(THU, WED, '10:02'))?.patches).start).toBe('09:00');
  });

  it('a block keeps its duration; late in the day it gets shorter, never earlier', () => {
    const block = item({ date: TUE, start: '14:00', end: '15:00' });
    expect(after(block, planInto(block, { kind: 'gap', from: min('09:00') }, clockAt(WED, TUE))?.patches)).toMatchObject({ date: WED, start: '09:00', end: '10:00' });
    expect(after(block, planInto(block, { kind: 'gap', from: min('23:30') }, clockAt(WED, TUE))?.patches)).toMatchObject({ start: '23:30', end: '23:59' });
  });

  it('into a range, into the day, back to the week; another week or no change = nothing', () => {
    const pool = item({ durationMin: 30 });
    expect(after(pool, planInto(pool, { kind: 'range', rangeId: 'pm' }, clockAt(WED, TUE))?.patches)).toMatchObject({ date: WED, timeRangeId: 'pm' });
    const timed = item({ date: WED, start: '09:00', end: '10:30' });
    const loose = after(timed, planInto(timed, { kind: 'loose' }, clockAt(WED, TUE))?.patches);
    expect([loose.start, loose.timeRangeId, loose.durationMin]).toEqual([undefined, undefined, 90]);
    expect(after(timed, planInto(timed, { kind: 'week' }, clockAt(WED, TUE))?.patches).date).toBeUndefined();
    expect(planInto(item({ week: '2026-W51' }), { kind: 'loose' }, clockAt(WED, TUE))).toBeUndefined();
    expect(planInto(item({ date: WED }), { kind: 'loose' }, clockAt(WED, TUE))).toBeUndefined();
  });

  it('next free time: the first from now that holds the duration beside its estimates, else the first with room, else none', () => {
    const list = [item({ date: WED, start: '08:00', end: '10:40' }), item({ date: WED, start: '11:00', end: '12:00' }), item({ date: WED, timeRangeId: 'pm', durationMin: 210 })];
    const rows = timelineRows(partsOf(list, WED, WED), RANGES, clockAt(WED, WED, '10:41'));
    // 10:40–11:00 starts at 10:45 (15 min), the afternoon has 30 min beside the 3 h 30 of estimates, the evening 4 h
    expect(nextFree(rows, clockAt(WED, WED, '10:41'), 15)).toEqual({ from: min('10:45'), to: min('11:00') });
    expect(nextFree(rows, clockAt(WED, WED, '10:41'), 30)).toEqual({ from: min('13:00'), to: min('17:00') });
    expect(nextFree(rows, clockAt(WED, WED, '10:41'), 60)).toEqual({ from: min('18:00'), to: min('22:00') });
    expect(nextFree(rows, clockAt(WED, WED, '10:41'), 300)).toEqual({ from: min('10:45'), to: min('11:00') });
    const none = timelineRows(partsOf([], WED, WED, { ranges: [] }), [], clockAt(WED, WED, '10:00'));
    const task = item({ durationMin: 30 });
    const plan = nextFreePlan(task, none, clockAt(WED, WED, '10:00'));
    expect(plan?.label).toBe('Keine freie Zeit · ohne Uhrzeit in den Tag geholt');
    expect(after(task, plan?.patches)).toMatchObject({ date: WED });
  });
});

describe('tomorrowPlan', () => {
  it('Wednesday to Thursday: range and clock time stay, the keys too (same cell)', () => {
    const a = item({ date: WED, start: '09:00', end: '10:00', sortKey: 'a1' });
    const b = item({ date: WED, timeRangeId: 'pm', sortKey: 'a2' });
    const plan = tomorrowPlan([a, b], WED, store([a, b]));
    expect(plan?.label).toBe('2 auf morgen verschoben');
    expect(after(a, plan?.patches)).toMatchObject({ date: THU, start: '09:00', end: '10:00', sortKey: 'a1' });
    expect(after(b, plan?.patches)).toMatchObject({ date: THU, timeRangeId: 'pm', sortKey: 'a2' });
  });

  it('bug 4: on Sunday to Monday of the next week; three items of one column keep their order with distinct keys at the cell’s end', () => {
    const next = [item({ week: '2026-W51', date: NEXT_MON, sortKey: 'a5' })];
    const three = [item({ date: SUN, sortKey: 'a2' }), item({ date: SUN, sortKey: 'a0' }), item({ date: SUN, sortKey: 'a1' })];
    const plan = tomorrowPlan(three, SUN, store([...next, ...three]));
    expect(plan?.label).toBe('3 auf morgen verschoben');
    const moved = three.map((it) => after(it, plan?.patches));
    expect(moved.every((m) => m.date === NEXT_MON && m.week === '2026-W51' && m.sortKey > 'a5')).toBe(true);
    expect(new Set(moved.map((m) => m.sortKey)).size).toBe(3);
    // board order before (a0, a1, a2) = order after
    expect([...moved].sort(compareBySortKey).map((m) => m.id)).toEqual([three[1].id, three[2].id, three[0].id]);
  });

  it('on Sunday an item of a series stays in its week and the label counts it; on other days it moves', () => {
    const series = item({ date: SUN, recurrenceId: 'r1' });
    const plain = item({ date: SUN, sortKey: 'a1' });
    const plan = tomorrowPlan([series, plain], SUN, store([series, plain]));
    expect(plan?.label).toBe('Auf morgen verschoben, 1 Routine bleibt in dieser Woche');
    expect(plan?.kept).toBe(1);
    expect(plan?.patches.map((p) => p.itemId)).toEqual([plain.id]);
    expect(staysInWeek(series, SUN)).toBe(true);
    expect(staysInWeek(item({ date: WED, recurrenceId: 'r1' }), WED)).toBe(false);
    expect(tomorrowPlan([series], SUN, store([series]))).toMatchObject({ patches: [], label: '1 Routine bleibt in dieser Woche' });
    expect(tomorrowPlan([], SUN, {})).toBeUndefined();
  });
});

describe('reorderPlan (Umordnen im Bereich)', () => {
  it('between two items of other columns in the same range: only its key changes, no other item moves in its cell', () => {
    const a = item({ date: WED, timeRangeId: 'am', columnId: 'c1', sortKey: 'a1' });
    const b = item({ date: WED, timeRangeId: 'am', columnId: 'c2', sortKey: 'a3' });
    const x = item({ date: WED, timeRangeId: 'am', columnId: 'c3', sortKey: 'a5' });
    const y = item({ columnId: 'c3', sortKey: 'a2' });
    const z = item({ date: THU, columnId: 'c3', sortKey: 'a4' });
    const board = [a, b, x, y, z];
    const parts = partsOf(board, WED, TUE);
    const plan = reorderPlan(x, parts.ranged, 1, board);
    expect(plan?.label).toBe('Umsortiert');
    expect(plan?.patches.map((p) => p.itemId)).toEqual([x.id]);
    expect(plan?.patches[0].before).toEqual({ sortKey: 'a5' });
    const moved = after(x, plan?.patches);
    expect([moved.date, moved.timeRangeId, moved.start, moved.week, moved.columnId]).toEqual([WED, 'am', undefined, x.week, 'c3']);
    // the range shows a, x, b; in its cell x stands between y and z (the nearest place the shown one allows)
    expect([a, moved, b].sort(compareBySortKey).map((i) => i.id)).toEqual([a.id, x.id, b.id]);
    expect([y, moved, z].sort(compareBySortKey).map((i) => i.id)).toEqual([y.id, x.id, z.id]);
  });

  it('tied keys of other cells get keys that keep their places; an item with a clock time or a drop on its own place = nothing', () => {
    const a = item({ date: WED, timeRangeId: 'am', columnId: 'c1', sortKey: 'a0' });
    const b = item({ date: WED, timeRangeId: 'am', columnId: 'c2', sortKey: 'a0' });
    const x = item({ date: WED, timeRangeId: 'am', columnId: 'c3', sortKey: 'a0' });
    const board = [a, b, x];
    const plan = reorderPlan(x, partsOf(board, WED, TUE).ranged, 1, board);
    const all = board.map((it) => after(it, plan?.patches));
    expect(all.sort(compareBySortKey).map((i) => i.id)).toEqual([a.id, x.id, b.id]);
    expect(reorderPlan(item({ date: WED, start: '09:00', end: '10:00', timeRangeId: undefined }), [], 0, board)).toBeUndefined();
    const c = item({ date: WED, timeRangeId: 'am', columnId: 'c1', sortKey: 'a1' });
    const d = item({ date: WED, timeRangeId: 'am', columnId: 'c2', sortKey: 'a2' });
    expect(reorderPlan(c, partsOf([c, d], WED, TUE).ranged, 0, [c, d])).toBeUndefined();
  });
});
