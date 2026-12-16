// r12s/p07: what "Erledigte ausblenden" takes away from the board – the number the toggle names (E-07 default A).

import { describe, expect, it } from 'vitest';

import { doneInCalendar, doneInWeeks, hiddenAsDone, shownDone } from '../../src/core/domain/doneFilter';
import type { Item } from '../../src/core/domain/types';

const item = (id: string, week: string, columnId: string, done: boolean): Item => ({
  id,
  title: id,
  columnId,
  week,
  sortKey: 'a0',
  createdAt: 0,
  updatedAt: 0,
  ...(done ? { doneAt: 1 } : {}),
});

const ITEMS: Record<string, Item> = Object.fromEntries(
  [
    item('a', '2026-W39', 'c1', true),
    item('b', '2026-W39', 'c2', true),
    item('c', '2026-W41', 'c1', false),
    item('d', '2026-W41', 'c1', true),
    item('e', '2026-W38', 'c1', true), // before the board's first row
    item('f', '2026-W45', 'c1', true), // after its last row
    item('g', '2026-W44', 'c3', true),
  ].map((i) => [i.id, i]),
);

describe('doneInWeeks', () => {
  it('counts done items within the weeks, both ends included', () => {
    expect(doneInWeeks(ITEMS, '2026-W39', '2026-W44', [])).toBe(4);
    expect(doneInWeeks(ITEMS, '2026-W38', '2026-W45', [])).toBe(6);
  });

  it('leaves out open items and hidden columns', () => {
    expect(doneInWeeks(ITEMS, '2026-W39', '2026-W44', ['c2'])).toBe(3);
    expect(doneInWeeks(ITEMS, '2026-W39', '2026-W44', ['c1', 'c2', 'c3'])).toBe(0);
  });

  it('runs over the turn of the year', () => {
    const items = { x: item('x', '2026-W53', 'c1', true), y: item('y', '2027-W01', 'c1', true), z: item('z', '2027-W02', 'c1', true) };
    expect(doneInWeeks(items, '2026-W52', '2027-W01', [])).toBe(2);
  });

  it('nothing loaded: 0', () => {
    expect(doneInWeeks({}, '2026-W39', '2026-W44', [])).toBe(0);
  });
});

// r14-kr3 (E58, SA-K10): the number beside „Erledigte anzeigen“ in the calendar's menu
describe('doneInCalendar', () => {
  const on = (id: string, date: string, columnId = 'c1', done = true): Item => ({ ...item(id, '2026-W41', columnId, done), date });
  const DAYS = ['2026-10-05', '2026-10-06', '2026-10-07'];
  const PERIOD = { days: DAYS, trayWeek: '2026-W41' };
  const none = () => false;
  const CAL: Item[] = [
    on('mo', '2026-10-05'),
    on('we', '2026-10-07', 'c2'),
    on('th', '2026-10-08'), // after the last day shown
    on('su', '2026-10-04'), // before the first
    on('open', '2026-10-06', 'c1', false),
    item('tray', '2026-W41', 'c1', true),
    item('tray-next', '2026-W42', 'c1', true),
    item('tray-open', '2026-W41', 'c1', false),
  ];

  it('counts the done items of the days shown and, without a day, of the tray`s week – not the board`s weeks', () => {
    expect(doneInCalendar(CAL, PERIOD, [], none)).toBe(3);
    // the board's number over the same items: every loaded week
    expect(doneInWeeks(Object.fromEntries(CAL.map((i) => [i.id, i])), '2026-W40', '2026-W43', [])).toBe(6);
  });

  it('follows the period: one day, another tray week', () => {
    expect(doneInCalendar(CAL, { days: ['2026-10-08'], trayWeek: '2026-W42' }, [], none)).toBe(2);
    expect(doneInCalendar(CAL, { days: ['2026-10-06'], trayWeek: '2026-W40' }, [], none)).toBe(0);
  });

  it('leaves out the columns the calendar does not show (none while „trotzdem zeigen“ is on), appointments, and week items whose days stand one by one', () => {
    expect(doneInCalendar(CAL, PERIOD, ['c2'], none)).toBe(2);
    expect(doneInCalendar(CAL, PERIOD, ['c1', 'c2'], none)).toBe(0);
    expect(doneInCalendar([{ ...on('ev', '2026-10-05'), kind: 'event' }], PERIOD, [], none)).toBe(0);
    expect(doneInCalendar(CAL, PERIOD, [], (it) => it.id === 'tray')).toBe(2);
  });
});

describe('shownDone (R13-U6-B2)', () => {
  it('a done task reads as done; an open one, and an appointment with an old done mark, read open', () => {
    expect(shownDone({ doneAt: 1 })).toBe(true);
    expect(shownDone({})).toBe(false);
    expect(shownDone({ doneAt: 1, kind: 'event' })).toBe(false);
    expect(hiddenAsDone({ doneAt: 1, kind: 'event' })).toBe(false);
  });
});
