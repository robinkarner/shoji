// r14-tp1 (Auftrag runde14-1.1-tagesplan Paket TP1, TP-E7): what is up now – the highlighted element and its actions – with the
// prototype's bug 3 (a running appointment got „Erledigt“) and bug 6 (a begun task stood as „als Nächstes“) each shown by a test.

import { describe, expect, it } from 'vitest';

import { beginPlan } from '../../src/core/dayplan/dayActions';
import type { DayClock } from '../../src/core/dayplan/dayEntry';
import { actionsOf, nextText, nowText, runText, spotOf } from '../../src/core/dayplan/spotlight';
import { timelineRows } from '../../src/core/dayplan/timeline';
import { applyPatch } from '../../src/core/domain/moveRules';
import type { Item } from '../../src/core/domain/types';
import { clockAt, item, partsOf, RANGES, routine, TUE, WED } from './dayplanFixture';

function spotFor(items: Item[], clock: DayClock, over: Parameters<typeof partsOf>[3] = {}) {
  const parts = partsOf(items, clock.day, clock.today, over);
  return spotOf(timelineRows(parts, RANGES, clock), parts, RANGES, clock);
}

describe('spotOf', () => {
  it('bug 3: a running appointment is highlighted without „Erledigt“ (no actions); a running task wins over it', () => {
    const appt = item({ date: WED, start: '09:00', end: '11:00', kind: 'event' });
    const spot = spotFor([appt], clockAt(WED, WED, '09:30'));
    expect(spot).toMatchObject({ id: appt.id, kind: 'event', text: 'läuft · noch 1 h 30', actions: [] });
    const task = item({ date: WED, start: '09:15', end: '09:45' });
    expect(spotFor([appt, task], clockAt(WED, WED, '09:30'))).toMatchObject({ id: task.id, kind: 'run', actions: ['done', 'pause'] });
  });

  it('of two running tasks the one begun last; a running routine day offers only „Erledigt“', () => {
    const first = item({ date: WED, start: '09:00', end: '10:00' });
    const later = item({ date: WED, start: '09:20', end: '09:50' });
    expect(spotFor([first, later], clockAt(WED, WED, '09:30'))?.id).toBe(later.id);
    const r = routine({ date: WED, start: '07:00', end: '08:00' });
    expect(spotFor([], clockAt(WED, WED, '07:30'), { routineDays: [r] })).toMatchObject({ id: r.id, kind: 'run', run: { left: 30, share: 0.5 }, actions: ['done'] });
  });

  it('bug 6: a task begun at 09:02 runs at once (the prototype rounded up to 09:05 and called it „als Nächstes“)', () => {
    const task = item({ date: WED, timeRangeId: 'am', durationMin: 30 });
    const clock = clockAt(WED, WED, '09:02');
    const begun = applyPatch(task, beginPlan(task, clock)!.patches[0].after);
    expect(spotFor([begun], clock)).toMatchObject({ id: task.id, kind: 'run', text: 'läuft · noch 28 min' });
  });

  it('else the first open item without a clock time in the current range – a routine day too, no appointment, not a done one', () => {
    const done = item({ date: WED, timeRangeId: 'am', sortKey: 'a0', doneAt: 1 });
    const appt = item({ date: WED, timeRangeId: 'am', sortKey: 'a1', kind: 'event' });
    const task = item({ date: WED, timeRangeId: 'am', sortKey: 'a2', durationMin: 30 });
    expect(spotFor([done, appt, task], clockAt(WED, WED, '10:00'))).toMatchObject({ id: task.id, kind: 'now', text: 'jetzt dran · Vormittag · ~30 min', actions: ['begin', 'done'] });
    const r = routine({ date: WED, timeRangeId: 'am' });
    expect(spotFor([task], clockAt(WED, WED, '10:00'), { routineDays: [r] })).toMatchObject({ id: r.id, kind: 'now', text: 'jetzt dran · Vormittag', actions: ['done'] });
  });

  it('else the next open task with a clock time (no appointment); from 23:40 it offers only „Erledigt“', () => {
    const appt = item({ date: WED, start: '14:10', end: '15:00', kind: 'event' });
    const task = item({ date: WED, start: '14:30', end: '15:00' });
    expect(spotFor([appt, task], clockAt(WED, WED, '14:05'))).toMatchObject({ id: task.id, kind: 'next', text: 'als Nächstes · in 25 min', actions: ['begin', 'done'] });
    const late = item({ date: WED, start: '23:50', end: '23:59' });
    expect(spotFor([late], clockAt(WED, WED, '23:41'), { ranges: [] })).toMatchObject({ id: late.id, kind: 'next', actions: ['done'] });
  });

  it('nothing on another day, on a past day, or when all is done', () => {
    const task = item({ date: WED, start: '09:00', end: '10:00' });
    expect(spotFor([task], clockAt(WED, TUE, '09:30'))).toBeUndefined();
    expect(spotFor([item({ date: TUE, start: '09:00', end: '10:00' })], clockAt(TUE, WED, '09:30'))).toBeUndefined();
    expect(spotFor([item({ date: WED, start: '09:00', end: '10:00', doneAt: 1 }), item({ date: WED, timeRangeId: 'am', doneAt: 1 })], clockAt(WED, WED, '09:30'))).toBeUndefined();
  });
});

describe('spot words and actions', () => {
  it('the three lines and the actions of an appointment and a done task', () => {
    expect(runText(25)).toBe('läuft · noch 25 min');
    expect(nowText('Abend', undefined)).toBe('jetzt dran · Abend');
    expect(nextText(75)).toBe('als Nächstes · in 1 h 15');
    const clock = clockAt(WED, WED, '10:00');
    expect(actionsOf({ ...partsOf([item({ date: WED, kind: 'event' })], WED, WED).loose[0] }, 'next', clock)).toEqual([]);
    expect(actionsOf({ ...partsOf([item({ date: WED, doneAt: 1 })], WED, WED).loose[0] }, 'now', clock)).toEqual([]);
  });
});
