// r14-tp1 (Auftrag runde14-1.1-tagesplan Paket TP1, TP-E5): the parts of a day – timeline, „Heute ohne Uhrzeit“, „Aus dieser
// Woche“, week strip, progress – from one pass over all items (requirement 6, counted, never timed).

import { describe, expect, it } from 'vitest';

import { entryOfItem, entryOfRoutine } from '../../src/core/dayplan/dayEntry';
import { progressOf, weekDots } from '../../src/core/dayplan/dayParts';
import type { Item } from '../../src/core/domain/types';
import { COLUMNS, item, MON, partsOf, routine, SUN, THU, TUE, WED, WEEK } from './dayplanFixture';

/** An iterable that counts how often it is walked and how many steps are taken. */
function counting(list: readonly Item[]) {
  const stats = { passes: 0, steps: 0 };
  const iterable: Iterable<Item> = {
    [Symbol.iterator]() {
      stats.passes += 1;
      const it = list[Symbol.iterator]();
      return {
        next() {
          stats.steps += 1;
          return it.next();
        },
      };
    },
  };
  return { iterable, stats };
}

const ids = (list: readonly { id: string }[]) => list.map((e) => e.id);

describe('dayParts', () => {
  it('a day with 60 of 1 000 items walks the items once (counted)', () => {
    const list: Item[] = [];
    for (let i = 0; i < 1000; i++) {
      const date = i % 50 < 3 ? WED : i % 3 === 0 ? MON : undefined;
      list.push(item({ date, start: date === WED && i % 2 === 0 ? `${String(8 + (i % 12)).padStart(2, '0')}:00` : undefined, end: date === WED && i % 2 === 0 ? `${String(8 + (i % 12)).padStart(2, '0')}:30` : undefined, columnId: COLUMNS[i % 3].id }));
    }
    const { iterable, stats } = counting(list);
    const parts = partsOf(iterable, WED, TUE);
    expect(stats).toEqual({ passes: 1, steps: 1001 });
    expect(parts.counted).toHaveLength(60);
    expect(parts.timed.length + parts.ranged.length + parts.loose.length).toBe(60);
  });

  it('only visible columns; a week item whose days stand one by one is left out (its routine days stand instead)', () => {
    const shown = item({ date: WED });
    const hidden = item({ date: WED, columnId: 'gone' });
    const inDays = item({ recurrenceId: 'r1' });
    const parts = partsOf([shown, hidden, inDays], WED, TUE, { inDays: (it) => it.id === inDays.id, routineDays: [routine({ date: WED }), routine({ date: WED, columnId: 'gone' })] });
    expect(parts.counted.map((e) => e.columnId)).toEqual(['c1', 'c2']);
    expect(parts.poolCount).toBe(0);
  });

  it('„seit …“: on today open tasks of earlier days of this week join „Heute ohne Uhrzeit“, by todaySince alone', () => {
    const open = item({ date: MON, timeRangeId: 'am' });
    const done = item({ date: MON, doneAt: 1 });
    const appt = item({ date: MON, kind: 'event' });
    const series = item({ date: TUE, recurrenceId: 'r9' });
    const lastWeek = item({ date: '2026-12-04', week: '2026-W49' });
    const parts = partsOf([open, done, appt, series, lastWeek], WED, WED);
    expect(parts.loose.map((e) => [e.id, e.since])).toEqual([
      [open.id, 1],
      [series.id, 2],
    ]);
    expect(partsOf([open], WED, TUE).counted).toEqual([]);
  });

  it('a range that is gone counts as none; all-day appointments lead „ohne Uhrzeit“, then column, key, id', () => {
    const a = item({ date: WED, columnId: 'c2', sortKey: 'a1' });
    const b = item({ date: WED, columnId: 'c1', sortKey: 'a2', timeRangeId: 'gone' });
    const appt = item({ date: WED, columnId: 'c3', kind: 'event' });
    const c = item({ date: WED, columnId: 'c1', sortKey: 'a1' });
    expect(ids(partsOf([a, b, appt, c], WED, TUE).loose)).toEqual([appt.id, c.id, b.id, a.id]);
  });

  it('„Erledigte anzeigen“ off: done tasks leave the lists, progress still counts them; an appointment never reads as done', () => {
    const done = item({ date: WED, start: '09:00', end: '10:00', doneAt: 1 });
    const open = item({ date: WED, timeRangeId: 'am', durationMin: 30 });
    const appt = item({ date: WED, start: '11:00', end: '12:00', kind: 'event', doneAt: 1 });
    const parts = partsOf([done, open, appt], WED, TUE, { showDone: false });
    expect(ids(parts.timed)).toEqual([appt.id]);
    expect(ids(parts.ranged)).toEqual([open.id]);
    expect(progressOf(parts)).toEqual({ done: 1, total: 2, plannedMin: 90, doneMin: 60, events: 1 });
  });

  it('„Aus dieser Woche“: open items of the week without a day, by column, key and id; „x times a week“ routines stay', () => {
    const p1 = item({ columnId: 'c2', sortKey: 'a2' });
    const p2 = item({ columnId: 'c1', sortKey: 'a1' });
    const p3 = item({ columnId: 'c2', sortKey: 'a1' });
    const thrice = item({ columnId: 'c3', recurrenceId: 'r3' });
    const done = item({ columnId: 'c1', doneAt: 1 });
    const fixedDays = item({ columnId: 'c1', recurrenceId: 'r4' });
    const otherWeek = item({ week: '2026-W51' });
    const parts = partsOf([p1, p2, p3, thrice, done, fixedDays, otherWeek], WED, TUE, { inDays: (it) => it.recurrenceId === 'r4' });
    expect(parts.pool.map((g) => [g.column.id, ids(g.items)])).toEqual([
      ['c1', [p2.id]],
      ['c2', [p3.id, p1.id]],
      ['c3', [thrice.id]],
    ]);
    expect(parts.poolCount).toBe(4);
  });

  it('the week strip: one point per dated item and routine day, in column order; too many = points and „+“', () => {
    const list = [item({ date: MON, columnId: 'c3' }), item({ date: MON, columnId: 'c1' }), item({ date: MON, columnId: 'c1', doneAt: 1 }), item({ date: SUN, kind: 'event', columnId: 'c2' })];
    const parts = partsOf(list, WED, TUE, { routineDays: [routine({ date: MON, columnId: 'c2' }), routine({ date: THU, columnId: 'c3' })] });
    const dots = weekDots(parts, COLUMNS, 3);
    expect(dots.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(dots[0]).toEqual({ date: MON, colors: ['blue', 'blue'], more: true });
    expect(weekDots(parts, COLUMNS, 4)[0]).toEqual({ date: MON, colors: ['blue', 'blue', 'green', 'red'], more: false });
    expect(dots[3].colors).toEqual(['red']);
    expect(dots[6].colors).toEqual(['green']);
  });

  it('progress: tasks and routine days of the day (today with „seit …“), no appointments; planned = their durations', () => {
    const list = [
      item({ date: WED, start: '09:00', end: '10:30', doneAt: 1 }),
      item({ date: WED, durationMin: 45 }),
      item({ date: WED, kind: 'event', start: '11:00', end: '12:00' }),
      item({ date: MON, durationMin: 20 }),
    ];
    const r = routine({ date: WED, start: '07:00', end: '07:30', done: true });
    const today = progressOf(partsOf(list, WED, WED, { routineDays: [r] }));
    expect(today).toEqual({ done: 2, total: 4, plannedMin: 90 + 45 + 20 + 30, doneMin: 120, events: 1 });
    const allDone = progressOf(partsOf([item({ date: WED, doneAt: 1 })], WED, TUE));
    expect(allDone.done).toBe(allDone.total);
  });
});

describe('dayEntry', () => {
  it('a routine day is a plain type: it leads its list, an appointment never reads as done', () => {
    const e = entryOfRoutine(routine({ date: WED, timeRangeId: 'am', order: 'a3', done: true, event: true }));
    expect(e).toMatchObject({ week: WEEK, timeRangeId: 'am', done: false, event: true });
    expect(e.sortKey < 'a0').toBe(true);
    expect(entryOfItem(item({ doneAt: 3 }), 2)).toMatchObject({ done: true, since: 2 });
  });
});
