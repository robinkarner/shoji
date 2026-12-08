// r14-tp1 (Auftrag runde14-1.1-tagesplan Paket TP1, TP-E8, V1093): the day close – when it opens, its lists, „Rest auf morgen“ –
// and the day plan's words (free span, range, progress).

import { describe, expect, it } from 'vitest';

import { closeOpensAt, dayCloseLists, dayCloseState, restCount, restPlan } from '../../src/core/dayplan/dayClose';
import { progressOf } from '../../src/core/dayplan/dayParts';
import { dayNumber, gapText, progressCount, progressTime, rangeText, restLabel } from '../../src/core/dayplan/dayText';
import type { Id, Item } from '../../src/core/domain/types';
import { loadOf, loadSentence } from '../../src/core/layout/rangeLoad';
import { clockAt, item, MON, NEXT_MON, partsOf, RANGES, routine, SUN, THU, TUE, WED } from './dayplanFixture';

const store = (list: Item[]): Record<Id, Item> => Object.fromEntries(list.map((i) => [i.id, i]));
const ids = (list: readonly { id: string }[]) => list.map((e) => e.id);

describe('day close', () => {
  it('opens when the last range begins (V1093), without ranges at 18:00; not on a past day', () => {
    expect(closeOpensAt(RANGES)).toBe(18 * 60);
    expect(closeOpensAt([{ from: '08:00' }, { from: '19:30' }, { from: '13:00' }])).toBe(19 * 60 + 30);
    expect(closeOpensAt([])).toBe(18 * 60);
    expect(dayCloseState(clockAt(WED, WED, '17:59'), RANGES)).toEqual({ visible: true, open: false });
    expect(dayCloseState(clockAt(WED, WED, '18:00'), RANGES)).toEqual({ visible: true, open: true });
    expect(dayCloseState(clockAt(THU, WED, '20:00'), RANGES)).toEqual({ visible: true, open: false });
    expect(dayCloseState(clockAt(TUE, WED, '20:00'), RANGES)).toEqual({ visible: false, open: false });
  });

  it('lists done tasks and routine days; open: tasks of the day and „seit …“, not appointments, routine days or what begins later', () => {
    const done = item({ date: WED, start: '08:00', end: '09:00', doneAt: 1 });
    const open = item({ date: WED, timeRangeId: 'am' });
    const since = item({ date: MON });
    const later = item({ date: WED, start: '20:00', end: '21:00' });
    const begun = item({ date: WED, start: '18:30', end: '19:30' });
    const appt = item({ date: WED, kind: 'event' });
    const rDone = routine({ date: WED, done: true, start: '07:00', end: '07:30' });
    const rOpen = routine({ date: WED });
    const parts = partsOf([done, open, since, later, begun, appt], WED, WED, { routineDays: [rDone, rOpen] });
    const lists = dayCloseLists(parts, clockAt(WED, WED, '19:00'));
    expect(ids(lists.done)).toEqual([done.id, rDone.id]);
    expect(lists.doneMin).toBe(90);
    expect(ids(lists.open)).toEqual([open.id, since.id, begun.id]);
    // another day has no „now“: every open task counts
    expect(ids(dayCloseLists(partsOf([later], WED, TUE), clockAt(WED, TUE)).open)).toEqual([later.id]);
  });

  it('„Rest auf morgen“ is one plan; on Sunday an item of a series stays and the count leaves it out; all done = nothing', () => {
    const a = item({ date: SUN, sortKey: 'a1' });
    const series = item({ date: SUN, recurrenceId: 'r1', sortKey: 'a2' });
    const parts = partsOf([a, series], SUN, SUN);
    const lists = dayCloseLists(parts, clockAt(SUN, SUN, '20:00'));
    expect(restCount(lists, clockAt(SUN, SUN, '20:00'))).toBe(1);
    const plan = restPlan(lists, clockAt(SUN, SUN, '20:00'), store([a, series]));
    expect(plan?.patches.map((p) => [p.itemId, p.after.date])).toEqual([[a.id, NEXT_MON]]);
    expect(plan?.kept).toBe(1);
    const allDone = partsOf([item({ date: WED, doneAt: 1 })], WED, WED);
    expect(restPlan(dayCloseLists(allDone, clockAt(WED, WED, '20:00')), clockAt(WED, WED, '20:00'), {})).toBeUndefined();
  });
});

describe('day plan words', () => {
  it('a free span: „frei · 2 h“, with estimates „…, dazu ~…“, little left „für Aufgaben ohne Uhrzeit · ~…“, past nothing', () => {
    expect(gapText({ past: false, taken: 0, free: 120 })).toBe('frei · 2 h');
    expect(gapText({ past: false, taken: 120, free: 120 })).toBe('frei · 2 h, dazu ~2 h für Aufgaben ohne Uhrzeit');
    expect(gapText({ past: false, taken: 75, free: 10 })).toBe('für Aufgaben ohne Uhrzeit · ~1 h 15');
    expect(gapText({ past: true, taken: 0, free: 0 })).toBe('');
  });

  it('a range: too full „zu viel: 5 h in 4 h“, else the calendar’s sentence, nothing planned nothing', () => {
    expect(rangeText(loadOf(300, 240))).toBe('zu viel: 5 h in 4 h');
    expect(rangeText(loadOf(300, 240, 2), true)).toBe('zu viel: 5 h in 4 h, 2 ohne Dauer');
    expect(rangeText(loadOf(150, 240, 1))).toBe(loadSentence(loadOf(150, 240, 1)));
    expect(rangeText(loadOf(150, 240, 1), true)).toBe('2 h 30 von 4 h geplant, 1 ohne Dauer');
    expect(rangeText(loadOf(0, 240, 3))).toBe('');
  });

  it('progress, the rest button and the day’s number', () => {
    const p = progressOf(partsOf([item({ date: WED, durationMin: 90, doneAt: 1 }), item({ date: WED, durationMin: 150 })], WED, TUE));
    expect(progressCount(p)).toBe('1 von 2 geschafft');
    expect(progressTime(p)).toBe('1 h 30 von 4 h geschafft');
    expect(progressTime({ doneMin: 0, plannedMin: 240 })).toBe('4 h geplant');
    expect(progressTime({ doneMin: 0, plannedMin: 0 })).toBe('');
    expect(restLabel(3)).toBe('Rest auf morgen (3)');
    expect(dayNumber('2026-12-09')).toBe(9);
  });
});
