// Core of recurrences (r13-u5w1, W1 requirement 3): patterns of G1 with ends, sections (split, pause, resume), the week view
// (points, x/y, week done, W-E2/W-E3/W-E10/W-E14), streak, rate and goal (W-E4/W-E5) and the week plan (W-E2 mirror, W-E9
// creating and removing) – worked examples with fixed dates. Properties over random series: recurrence.property.test.ts.
// Dates: 2026-10-26 is a Monday (2026-W44), 2026-10-29 („today“) a Thursday.

import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { addDays, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { ColumnSlot, Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { dayEntryId, isRecurring, originWeekOf, sectionIdFor, type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';
import { occurrences } from '../../src/core/recurrence/pattern';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { isEmptyPlan, leadTest, planAll, weekPlan, type WeekPlan } from '../../src/core/recurrence/weekPlan';
import { weekView } from '../../src/core/recurrence/weekView';
import { clean, resumeSeries, splitSeries, withoutUndefined } from '../../src/core/recurrence/splitSeries';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const TODAY = '2026-10-29';
const W44 = '2026-W44';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-26', createdAt: T, updatedAt: T, ...over });
const day = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T, ...over });
const item = (id: string, over: Partial<SeriesItem> = {}): SeriesItem => ({ id, title: 'Laufen', columnId: 'c1', week: W44, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });
const keys = (secs: Recurrence[], from: string, to: string) => occurrences(secs, from, to).map((o) => o.key);

/** Applies a plan to a list of items (create, delete, patch) – what applyChangeSet does with its rows. */
function applyPlan(items: readonly SeriesItem[], plan: WeekPlan): SeriesItem[] {
  const gone = new Set(plan.deleteItemIds);
  const byId = new Map(items.filter((i) => !gone.has(i.id)).map((i) => [i.id, { ...i }]));
  for (const it of plan.items) byId.set(it.id, { ...it });
  for (const p of plan.itemPatches) {
    const cur = byId.get(p.itemId);
    if (!cur) continue;
    const next = { ...cur, ...p.after } as Record<string, unknown>;
    for (const [k, v] of Object.entries(p.after)) if (v === undefined) delete next[k];
    byId.set(p.itemId, next as unknown as SeriesItem);
  }
  return [...byId.values()];
}

describe('occurrences: patterns of G1 with ends', () => {
  it('daily and every n days from the start', () => {
    expect(keys([sec()], '2026-10-26', '2026-10-29')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29']);
    expect(keys([sec({ every: 3 })], '2026-10-26', '2026-11-08')).toEqual(['2026-10-26', '2026-10-29', '2026-11-01', '2026-11-04', '2026-11-07']);
  });

  it('weekly on days, every n weeks, every weekday', () => {
    expect(keys([sec({ unit: 'week', weekdays: [1, 3, 5] })], '2026-10-26', '2026-11-03')).toEqual(['2026-10-26', '2026-10-28', '2026-10-30', '2026-11-02']);
    expect(keys([sec({ unit: 'week', every: 2, weekdays: [2], from: '2026-10-27' })], '2026-10-26', '2026-11-30')).toEqual(['2026-10-27', '2026-11-10', '2026-11-24']);
    // a start in the middle of the week leaves out the days before it
    expect(keys([sec({ unit: 'week', weekdays: [1, 2, 3, 4, 5], from: '2026-10-28' })], '2026-10-26', '2026-11-03')).toEqual(['2026-10-28', '2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03']);
  });

  it('every week without a day and x times a week are weeks', () => {
    expect(keys([sec({ unit: 'week', from: '2026-10-28' })], '2026-10-26', '2026-11-15')).toEqual(['2026-W44', '2026-W45', '2026-W46']);
    expect(keys([sec({ unit: 'week', every: 2 })], '2026-10-26', '2026-11-30')).toEqual(['2026-W44', '2026-W46', '2026-W48']);
    expect(keys([sec({ unit: 'week', timesPerWeek: 3 })], '2026-10-26', '2026-11-08')).toEqual(['2026-W44', '2026-W45']);
  });

  it('monthly on the day leaves out months without it (RFC 5545), on the n-th and the last weekday', () => {
    expect(keys([sec({ unit: 'month', monthBy: 'day', from: '2026-01-31' })], '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31',
      '2026-07-31',
      '2026-08-31',
      '2026-10-31',
      '2026-12-31',
    ]);
    // 28 October 2026 is the 4th and the last Wednesday: both readings differ in December (23rd vs 30th)
    expect(keys([sec({ unit: 'month', monthBy: 'weekday', from: '2026-10-28' })], '2026-10-01', '2026-12-31')).toEqual(['2026-10-28', '2026-11-25', '2026-12-23']);
    expect(keys([sec({ unit: 'month', monthBy: 'lastWeekday', from: '2026-10-28' })], '2026-10-01', '2026-12-31')).toEqual(['2026-10-28', '2026-11-25', '2026-12-30']);
    expect(keys([sec({ unit: 'month', every: 2, monthBy: 'day', from: '2026-10-29' })], '2026-10-01', '2027-03-31')).toEqual(['2026-10-29', '2026-12-29']);
  });

  it('broken data from an import or a sync yields nothing instead of looping', () => {
    for (const bad of [{ every: 0 }, { every: Number.NaN }, { every: Infinity }, { unit: 'hour' as never }, { from: 'kein Datum' }, { unit: 'month' as const, every: Number.NaN, monthBy: 'day' as const }]) {
      expect(keys([sec(bad)], '2026-10-26', '2027-12-31'), JSON.stringify(bad)).toEqual([]);
    }
    expect(isEmptyPlan(weekPlan({ seriesId: 's1', sections: [sec({ from: 'kein Datum' })], days: [] }, [], TODAY, { now: T }))).toBe(true);
  });

  it('yearly on 29 February only in leap years', () => {
    expect(keys([sec({ unit: 'year', from: '2028-02-29' })], '2028-01-01', '2037-12-31')).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
  });

  it('ends at until (inclusive) or after count occurrences (weeks for week patterns)', () => {
    expect(keys([sec({ until: '2026-10-28' })], '2026-10-26', '2026-11-30')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28']);
    expect(keys([sec({ count: 3, every: 2 })], '2026-10-26', '2026-11-30')).toEqual(['2026-10-26', '2026-10-28', '2026-10-30']);
    expect(keys([sec({ unit: 'week', timesPerWeek: 2, count: 2 })], '2026-10-26', '2026-11-30')).toEqual(['2026-W44', '2026-W45']);
    // „Diese Woche täglich“ (N061): daily with its end on Sunday
    expect(keys([sec({ from: TODAY, until: '2026-11-01' })], '2026-10-26', '2026-11-30')).toEqual(['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  });

  it('sections: the later start governs, a pause is a gap where nothing is due', () => {
    const split = [sec({ until: '2026-10-27' }), sec({ id: 's1~2026-10-28', from: '2026-10-28', unit: 'week', weekdays: [5] })];
    expect(keys(split, '2026-10-26', '2026-11-08')).toEqual(['2026-10-26', '2026-10-27', '2026-10-30', '2026-11-06']);
    // overlapping after a sync (both open): from the later start only the later section
    const overlap = [sec(), sec({ id: 's1~2026-10-28', from: '2026-10-28', every: 2 })];
    expect(keys(overlap, '2026-10-26', '2026-11-02')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-30', '2026-11-01']);
    const paused = [sec({ until: '2026-10-27', pause: {} }), sec({ id: 's1~2026-11-02', from: '2026-11-02' })];
    expect(keys(paused, '2026-10-26', '2026-11-03')).toEqual(['2026-10-26', '2026-10-27', '2026-11-02', '2026-11-03']);
  });
});

describe('ids and the reference', () => {
  it('derived ids carry the series and the key; the item a routine came from stands for the start week', () => {
    expect(weekItemId('s1', W44)).toBe('s1~2026-W44');
    expect(dayEntryId('s1', TODAY)).toBe('s1~2026-10-29');
    expect(originWeekOf({ id: 's1~2026-W40', week: W44 }, 's1', '2026-10-26')).toBe('2026-W40');
    expect(originWeekOf({ id: 's1', week: '2026-W50' }, 's1', '2026-10-26')).toBe(W44);
    expect(originWeekOf({ id: 'other', week: '2026-W50' }, 's1', '2026-10-26')).toBe('2026-W50');
    expect(isRecurring({ recurrenceId: 's1' })).toBe(true);
    expect(isRecurring({})).toBe(false);
    expect(isRecurring({ recurrenceId: '' })).toBe(false);
    // a section id that a live section already has (its start moved later) gets a counter
    expect(sectionIdFor('s1', TODAY, (id) => id === 's1~2026-10-29')).toBe('s1~2026-10-29~2');
    expect(sectionIdFor('s1', TODAY, (id) => id.startsWith('s1~2026-10-29') && !id.endsWith('~3'))).toBe('s1~2026-10-29~3');
  });
});

describe('splitSeries and resumeSeries (W-E6 „Ab hier“, W-E8 pause)', () => {
  it('„Ab hier“ ends the section the day before and starts one with the same series id; a count goes on with the rest', () => {
    const rows = splitSeries([sec({ count: 10 })], TODAY, { now: T + 1, change: { start: '07:00', end: '07:30' } });
    expect(rows).toEqual([
      { ...sec(), until: '2026-10-28', updatedAt: T + 1 },
      { ...sec(), id: 's1~2026-10-29', from: TODAY, count: 7, start: '07:00', end: '07:30', createdAt: T + 1, updatedAt: T + 1 },
    ]);
    // two devices that split on the same day write one section
    expect(splitSeries([sec()], TODAY, { now: T + 9 })?.[1].id).toBe('s1~2026-10-29');
    // on the first day of a section: a change in place
    expect(splitSeries([sec()], '2026-10-26', { now: T + 1, change: { title: 'Gehen' } })).toEqual([{ ...sec(), title: 'Gehen', updatedAt: T + 1 }]);
    // nothing governs before the start, in a gap, after the end
    expect(splitSeries([sec()], '2026-10-25', { now: T })).toBeUndefined();
    expect(splitSeries([sec({ until: '2026-10-27' })], TODAY, { now: T })).toBeUndefined();
    expect(splitSeries([sec()], 'kein Datum', { now: T })).toBeUndefined();
  });

  it('a pause keeps the end the series had in the pause; resuming hands it to the follow-up', () => {
    const paused = splitSeries([sec({ count: 10 })], TODAY, { now: T + 1, pause: {} });
    expect(paused).toEqual([{ ...sec(), until: '2026-10-28', pause: { restCount: 7 }, updatedAt: T + 1 }]);
    const sections = paused as Recurrence[];
    expect(keys(sections, '2026-10-26', '2026-12-31')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28']);
    const resumed = resumeSeries(sections, '2026-11-03', T + 2) as Recurrence[];
    expect(resumed).toEqual([{ ...sec(), id: 's1~2026-11-03', from: '2026-11-03', count: 7, createdAt: T + 2, updatedAt: T + 2 }]);
    const all = [...sections, ...resumed];
    expect(keys(all, '2026-10-26', '2026-12-31')).toHaveLength(10);
    expect(keys(all, '2026-10-29', '2026-11-02')).toEqual([]);
    // not paused there: nothing to resume
    expect(resumeSeries(all, '2026-11-05', T)).toBeUndefined();
    expect(resumeSeries([sec()], '2026-11-05', T)).toBeUndefined();
  });

  it('a pause „bis <Datum>“ starts the follow-up at once; an end inside the pause ends the series', () => {
    const rows = splitSeries([sec({ until: '2026-12-31' })], TODAY, { now: T + 1, pause: { resumeOn: '2026-11-09' } }) as Recurrence[];
    expect(rows).toEqual([
      { ...sec(), until: '2026-10-28', pause: {}, updatedAt: T + 1 },
      { ...sec(), id: 's1~2026-11-09', from: '2026-11-09', until: '2026-12-31', createdAt: T + 1, updatedAt: T + 1 },
    ]);
    // resuming earlier moves the waiting follow-up
    expect(resumeSeries(rows, '2026-11-02', T + 2)).toEqual([{ ...rows[1], from: '2026-11-02', updatedAt: T + 2 }]);
    const ended = splitSeries([sec({ until: '2026-11-05' })], TODAY, { now: T + 1, pause: { resumeOn: '2026-11-09' } }) as Recurrence[];
    expect(ended).toEqual([{ ...sec(), until: '2026-10-28', pause: { restUntil: '2026-11-05' }, updatedAt: T + 1 }]);
    expect(weekView(ended, [], [], '2026-W46', TODAY).status).toBe('ended');
    expect(weekView(ended, [], [], '2026-W45', TODAY).status).toBe('paused');
    // a pause from the first day needs a resume day; the start moves there
    expect(splitSeries([sec({ from: TODAY })], TODAY, { now: T, pause: {} })).toBeUndefined();
    expect(splitSeries([sec({ from: TODAY })], TODAY, { now: T + 1, pause: { resumeOn: '2026-11-02' } })).toEqual([{ ...sec(), from: '2026-11-02', updatedAt: T + 1 }]);
  });
});

describe('weekView (W1 requirement 3 b)', () => {
  it('daily: seven points with done, skipped, missed, open today, upcoming; „x/y“ without skipped days', () => {
    const days = [day('2026-10-26', { doneAt: T }), day('2026-10-27', { skipped: true })];
    const v = weekView([sec()], days, [], W44, TODAY);
    expect(v.hasPoints).toBe(true);
    expect(v.dots.map((d) => d.state)).toEqual(['done', 'skipped', 'missed', 'open', 'upcoming', 'upcoming', 'upcoming']);
    expect([v.done, v.due, v.weekDone, v.nextDue, v.status]).toEqual([1, 6, false, TODAY, 'due']);
  });

  it('a day moved within its week keeps its point on its own day with its state and where it went (W-E10; r13-w5 requirement 4)', () => {
    const days = [day('2026-10-28', { movedDate: TODAY })];
    const v = weekView([sec({ unit: 'week', weekdays: [1, 3, 5] })], days, [], W44, TODAY);
    expect(v.dots[2]).toEqual({ date: '2026-10-28', state: 'open', movedTo: TODAY });
    expect(v.dots[3]).toEqual({ date: TODAY, state: 'notDue' });
    expect(v.dots[0].state).toBe('missed');
    expect(v.dots[1].state).toBe('notDue');
    expect(v.dueDates).toEqual(['2026-10-26', TODAY, '2026-10-30']);
  });

  it('x times a week: seven points, „2/3“, done from the third check (W-E14, W-E3)', () => {
    const s = sec({ unit: 'week', timesPerWeek: 3 });
    const two = [day('2026-10-26', { doneAt: T - 3 }), day('2026-10-27', { doneAt: T - 2 })];
    const v = weekView([s], two, [], W44, TODAY);
    expect(v.dots.map((d) => d.state)).toEqual(['done', 'done', 'notDue', 'open', 'upcoming', 'upcoming', 'upcoming']);
    expect([v.done, v.due, v.weekDone]).toEqual([2, 3, false]);
    const three = weekView([s], [...two, day(TODAY, { doneAt: T })], [], W44, TODAY);
    expect([three.done, three.weekDone, three.mirrorAt]).toEqual([3, true, T]);
    const skippedWeek = weekView([s], [day(W44, { skipped: true, updatedAt: T + 5 })], [], W44, TODAY);
    expect([skippedWeek.status, skippedWeek.weekDone, skippedWeek.mirrorAt]).toEqual(['skipped', true, T + 5]);
  });

  it('one day a week: no points, the week item is done (W-E2); a paused, an ended and an appointment week', () => {
    const fri = sec({ unit: 'week', weekdays: [5] });
    const open = weekView([fri], [], [item(weekItemId('s1', W44))], W44, TODAY);
    expect([open.hasPoints, open.dots, open.done, open.due, open.weekDone, open.nextDue]).toEqual([false, [], 0, 1, false, '2026-10-30']);
    const done = weekView([fri], [], [item(weekItemId('s1', W44), { doneAt: T, date: '2026-10-30' })], W44, TODAY);
    expect([done.done, done.weekDone, done.mirrorAt]).toEqual([1, true, T]);
    const paused = weekView([sec({ from: '2026-10-19', until: '2026-10-25', pause: {} })], [], [], W44, TODAY);
    expect(paused.status).toBe('paused');
    expect(new Set(paused.dots.map((d) => d.state))).toEqual(new Set(['paused']));
    expect(weekView([sec({ from: '2026-10-19', until: '2026-10-25' })], [], [], W44, TODAY).status).toBe('ended');
    const event = weekView([sec({ kind: 'event', unit: 'week', weekdays: [2, 4], start: '18:00', end: '19:00' })], [day('2026-10-27', { doneAt: T })], [], W44, TODAY);
    expect([event.event, event.hasPoints, event.weekDone, event.done, event.dueDates]).toEqual([true, false, false, 0, ['2026-10-27', TODAY]]);
  });
});

describe('seriesStats (W-E4 „bricht, aber nachsichtig“, W-E5 goal)', () => {
  const doneDays = (from: string, n: number, at = T) => Array.from({ length: n }, (_, i) => day(addDays(from, i), { doneAt: at }));

  it('today while open never breaks; a missed day does; a skipped day and a pause never do', () => {
    const s = sec({ from: '2026-10-19' });
    expect(seriesStats([s], doneDays('2026-10-19', 10), [], TODAY)).toMatchObject({ unit: 'day', streak: 10, best: 10 });
    const missed = doneDays('2026-10-19', 10).filter((d) => d.key !== '2026-10-28');
    expect(seriesStats([s], missed, [], TODAY)).toMatchObject({ streak: 0, best: 9 });
    expect(seriesStats([s], [...missed, day(TODAY, { doneAt: T })], [], TODAY).streak).toBe(1);
    const skipped = [...missed, day('2026-10-28', { skipped: true })];
    expect(seriesStats([s], skipped, [], TODAY).streak).toBe(9);
    const paused = [sec({ from: '2026-10-19', until: '2026-10-22', pause: {} }), sec({ id: 's1~2026-10-26', from: '2026-10-26' })];
    expect(seriesStats(paused, [...doneDays('2026-10-19', 4), ...doneDays('2026-10-26', 3)], [], TODAY).streak).toBe(7);
  });

  it('a check added later (Nachtragen) counts like one on time', () => {
    const s = sec({ from: '2026-10-19' });
    const late = doneDays('2026-10-19', 10).map((d) => (d.key === '2026-10-21' ? { ...d, doneAt: T + 86_400_000 * 5 } : d));
    expect(seriesStats([s], late, [], TODAY).streak).toBe(10);
  });

  it('weeks in a row: the running week while open never breaks, a missed week does, a partly skipped week counts when the rest is done', () => {
    const s = sec({ unit: 'week', weekdays: [1, 3, 5], from: '2026-10-12' });
    const w42 = ['2026-10-12', '2026-10-14', '2026-10-16'].map((k) => day(k, { doneAt: T }));
    const w43 = ['2026-10-19', '2026-10-21', '2026-10-23'].map((k) => day(k, { doneAt: T }));
    expect(seriesStats([s], [...w42, ...w43], [], TODAY)).toMatchObject({ unit: 'week', streak: 2, best: 2 });
    const w43missed = w43.slice(0, 2);
    expect(seriesStats([s], [...w42, ...w43missed], [], TODAY).streak).toBe(0);
    const w43skip = [...w43missed, day('2026-10-23', { skipped: true })];
    expect(seriesStats([s], [...w42, ...w43skip], [], TODAY).streak).toBe(2);
    // partly skipped and the rest not done: never breaks, never counts
    const partly = [w43[0], day('2026-10-23', { skipped: true })];
    expect(seriesStats([s], [...w42, ...partly], [], TODAY).streak).toBe(1);
  });

  it('rate over the last 30 days without skipped and open; goal from its day with the day it was reached', () => {
    const s = sec({ from: '2026-10-19', counts: true, goal: { target: 5, since: '2026-10-20', atGoal: 'continue' } });
    const days = [...doneDays('2026-10-19', 7), day('2026-10-26', { skipped: true }), day('2026-10-27', { doneAt: T })];
    const st = seriesStats([s], days, [], TODAY);
    expect(st.rate).toEqual({ done: 8, due: 9 });
    expect(st.goal).toEqual({ done: 7, target: 5, reached: true, reachedOn: '2026-10-24', expired: false });
    const late = seriesStats([{ ...s, goal: { target: 30, since: '2026-10-20', by: '2026-10-25', atGoal: 'end' } }], days, [], TODAY);
    expect(late.goal).toMatchObject({ done: 6, reached: false, expired: true });
    expect(seriesStats([{ ...s, counts: undefined }], days, [], TODAY).goal).toBeUndefined();
    expect(seriesStats([sec({ kind: 'event' })], doneDays('2026-10-26', 3), [], TODAY)).toMatchObject({ streak: 0, best: 0, rate: { done: 0, due: 0 } });
  });

  it('a single day a week counts by its week item, also after a move to another day', () => {
    const s = sec({ unit: 'week', weekdays: [1], from: '2026-10-12' });
    const items = [item(weekItemId('s1', '2026-W42'), { week: '2026-W42', doneAt: T }), item(weekItemId('s1', '2026-W43'), { week: '2026-W43', date: '2026-10-21', doneAt: T })];
    expect(seriesStats([s], [], items, TODAY).streak).toBe(2);
  });
});

describe('weekPlan (W-E2, W-E9)', () => {
  const slots: ColumnSlot[] = [{ id: 'mo', label: 'Mo', weekday: 1 }, { id: 'fr', label: 'Freitag', weekday: 5 }, { id: 'abend', label: 'Abend' }];
  const opts = { now: T + 100, slotsOf: () => slots };

  it('creates week items from the start week to 8 weeks ahead with the template and a sortKey at the end of the cell', () => {
    const s = sec({ unit: 'week', weekdays: [5], slotId: 'abend', labelId: 'l1', start: '18:00', end: '19:00' });
    const other: SeriesItem = { id: 'x', title: 'Anderes', columnId: 'c1', week: W44, sortKey: 'a5', createdAt: T, updatedAt: T };
    const plan = weekPlan({ seriesId: 's1', sections: [s], days: [] }, [other], TODAY, opts);
    expect(plan.items.map((i) => i.id)).toEqual(Array.from({ length: 9 }, (_, k) => weekItemId('s1', isoWeekOf(addDays('2026-10-26', 7 * k)))));
    expect(plan.items[0]).toEqual({ id: 's1~2026-W44', title: 'Laufen', columnId: 'c1', week: W44, date: '2026-10-30', start: '18:00', end: '19:00', slotId: 'abend', labelId: 'l1', recurrenceId: 's1', sortKey: 'a6', createdAt: T + 100, updatedAt: T + 100 });
    expect(plan.deleteItemIds).toEqual([]);
    // run again on its own result: nothing (idempotent)
    expect(isEmptyPlan(weekPlan({ seriesId: 's1', sections: [s], days: [] }, applyPlan([other], plan), TODAY, opts))).toBe(true);
  });

  it('starts at most 12 weeks back; the item a routine came from is the item of its week', () => {
    const old = sec({ from: '2026-06-01', unit: 'week', weekdays: [1], slotId: 'mo' });
    const plan = weekPlan({ seriesId: 's1', sections: [old], days: [] }, [], TODAY, opts);
    expect(plan.items[0].week).toBe('2026-W32');
    expect(plan.items).toHaveLength(21);
    // a weekday compartment that the date says already is not stored (canonical)
    expect(plan.items[0].slotId).toBeUndefined();
    const fromItem = sec({ unit: 'week', weekdays: [4] });
    const source = item('s1', { date: TODAY, sortKey: 'a1' });
    const plan2 = weekPlan({ seriesId: 's1', sections: [fromItem], days: [] }, [source], TODAY, opts);
    expect(plan2.items.map((i) => i.week)).not.toContain(W44);
    expect(plan2.items).toHaveLength(8);
  });

  it('mirrors „week done“ of a routine with points into doneAt and back; never for appointments', () => {
    const s = sec({ unit: 'week', weekdays: [1, 2] });
    const it44 = item(weekItemId('s1', W44));
    const days = [day('2026-10-26', { doneAt: T - 9 }), day('2026-10-27', { doneAt: T - 4 })];
    const plan = weekPlan({ seriesId: 's1', sections: [s], days }, [it44], TODAY, opts);
    expect(plan.itemPatches).toEqual([{ itemId: it44.id, before: { doneAt: undefined, updatedAt: T }, after: { doneAt: T - 4, updatedAt: T + 100 } }]);
    const back = weekPlan({ seriesId: 's1', sections: [s], days: [days[0]] }, [{ ...it44, doneAt: T - 4 }], TODAY, opts);
    expect(back.itemPatches.find((p) => p.itemId === it44.id)?.after).toEqual({ doneAt: undefined, updatedAt: T + 100 });
    const ev = weekPlan({ seriesId: 's1', sections: [{ ...s, kind: 'event' }], days }, [it44], TODAY, opts);
    expect(ev.itemPatches).toEqual([]);
    expect(ev.items.every((i) => i.kind === 'event' && i.doneAt === undefined)).toBe(true);
  });

  it('the title follows the series; a week without a due day loses an untouched item and keeps a touched one', () => {
    const s = sec({ unit: 'week', weekdays: [5], title: 'Schwimmen', until: '2026-10-31' });
    const w45 = item(weekItemId('s1', '2026-W45'), { week: '2026-W45', date: '2026-11-06', title: 'Laufen' });
    const w46 = item(weekItemId('s1', '2026-W46'), { week: '2026-W46', date: '2026-11-13', note: 'Badehose' });
    const w47 = item(weekItemId('s1', '2026-W47'), { week: '2026-W47', date: '2026-11-19' });
    const w48 = item(weekItemId('s1', '2026-W48'), { week: '2026-W48', date: '2026-11-27' });
    const plan = weekPlan({ seriesId: 's1', sections: [s], days: [] }, [w45, w46, w47, w48], TODAY, { ...opts, isLinked: (id) => id === w48.id });
    expect(plan.deleteItemIds).toEqual([w45.id]);
    // w47 moved to another day: touched, stays
    expect(plan.itemPatches.map((p) => [p.itemId, p.after.title])).toEqual([
      [w46.id, 'Schwimmen'],
      [w47.id, 'Schwimmen'],
      [w48.id, 'Schwimmen'],
    ]);
  });

  it('without a rule the items lose the reference; untouched future ones go; a duplicate of a week goes', () => {
    const past = item(weekItemId('s1', '2026-W43'), { week: '2026-W43' });
    const future = item(weekItemId('s1', '2026-W46'), { week: '2026-W46' });
    const futureDone = item(weekItemId('s1', '2026-W47'), { week: '2026-W47', doneAt: T });
    const plan = weekPlan({ seriesId: 's1', sections: [], days: [] }, [past, future, futureDone], TODAY, opts);
    expect(plan.deleteItemIds).toEqual([future.id]);
    expect(plan.itemPatches.map((p) => [p.itemId, p.after.recurrenceId])).toEqual([
      [past.id, undefined],
      [futureDone.id, undefined],
    ]);
    const s = sec({ unit: 'week', weekdays: [4] });
    const source = item('s1', { date: TODAY });
    const dup = item(weekItemId('s1', W44), { date: TODAY });
    const plan2 = weekPlan({ seriesId: 's1', sections: [s], days: [] }, [source, dup], TODAY, opts);
    expect(plan2.deleteItemIds).toEqual([dup.id]);
  });

  it('planAll keeps sortKeys unique per cell over several series', () => {
    const a = sec({ unit: 'week', weekdays: [5] });
    const b = { ...a, id: 's2', seriesId: 's2' };
    const plan = planAll(
      [
        { seriesId: 's1', sections: [a], days: [] },
        { seriesId: 's2', sections: [b], days: [] },
      ],
      [],
      TODAY,
      opts,
    );
    const w44 = plan.items.filter((i) => i.week === W44);
    expect(w44).toHaveLength(2);
    expect(w44[0].sortKey).not.toBe(w44[1].sortKey);
  });

  it('R13-W2-B7: a week item with points leads its cell, after the routines there, in the same order every week', () => {
    // two daily routines and a weekly one on Friday (no points) in one column; every week the cell holds other cards already
    const a = sec({ title: 'Meditieren' });
    const b = { ...sec({ title: 'Zahnseide' }), id: 's2', seriesId: 's2' };
    const fri = { ...sec({ unit: 'week', weekdays: [5], title: 'Rückblick' }), id: 's3', seriesId: 's3' };
    const weeks = Array.from({ length: 9 }, (_, k) => isoWeekOf(addDays('2026-10-26', 7 * k)));
    const others: SeriesItem[] = weeks.flatMap((week, k) => ['a1', 'a3', 'a7'].slice(0, 1 + (k % 3)).map((key, j) => ({ id: `x${k}-${j}`, title: 'Anderes', columnId: 'c1', week, sortKey: key, createdAt: T, updatedAt: T })));
    const plan = planAll(
      [
        { seriesId: 's1', sections: [a], days: [] },
        { seriesId: 's3', sections: [fri], days: [] },
        { seriesId: 's2', sections: [b], days: [] },
      ],
      others,
      TODAY,
      opts,
    );
    const all = [...others, ...plan.items];
    for (const week of weeks) {
      const cell = all.filter((i) => i.week === week).sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0));
      // the routines with points first, in the order they came; the one without points at the end (W1 requirement 3 d)
      expect(cell.map((i) => i.recurrenceId ?? '-'), week).toEqual(['s1', 's2', ...cell.slice(2, -1).map(() => '-'), 's3']);
      expect(new Set(cell.map((i) => i.sortKey)).size).toBe(cell.length);
    }
    // idempotent: a second run on its own result creates nothing and moves nothing
    expect(isEmptyPlan(planAll([{ seriesId: 's1', sections: [a], days: [] }, { seriesId: 's3', sections: [fri], days: [] }, { seriesId: 's2', sections: [b], days: [] }], all, TODAY, opts))).toBe(true);
  });

  it('R13-W2-B7: in a mixed column a routine with points leads empty weeks too, in either order of the series', () => {
    // „Meditieren“ (daily, points), „Rückblick“ (weekly Fr, no points), an appointment series with points (no lead); other cards
    // only in the first three weeks, the weeks after them are empty
    const daily = sec({ title: 'Meditieren' });
    const fri = { ...sec({ unit: 'week', weekdays: [5], title: 'Rückblick' }), id: 's3', seriesId: 's3' };
    const event = { ...sec({ title: 'Kurs', kind: 'event' }), id: 's4', seriesId: 's4' };
    const bySeries = { s1: daily, s3: fri, s4: event } as const;
    const weeks = Array.from({ length: 9 }, (_, k) => isoWeekOf(addDays('2026-10-26', 7 * k)));
    const others: SeriesItem[] = weeks.slice(0, 3).map((week, k) => ({ id: `x${k}`, title: 'Anderes', columnId: 'c1', week, sortKey: 'a1', createdAt: T, updatedAt: T }));
    for (const order of [
      ['s3', 's4', 's1'],
      ['s4', 's1', 's3'],
      ['s1', 's3', 's4'],
    ] as const) {
      const list = order.map((id) => ({ seriesId: id, sections: [bySeries[id]], days: [] }));
      const plan = planAll(list, others, TODAY, opts);
      const all = [...others, ...plan.items];
      for (const week of weeks) {
        const cell = all.filter((i) => i.week === week).sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0));
        // the routine with points first in every week; the others appended in the order they came
        expect(cell[0]?.recurrenceId, `${order.join(',')} ${week}`).toBe('s1');
        expect(cell.filter((i) => i.recurrenceId && i.recurrenceId !== 's1').map((i) => i.recurrenceId)).toEqual(order.filter((id) => id !== 's1'));
      }
      expect(isEmptyPlan(planAll(list, all, TODAY, opts))).toBe(true);
    }
  });

  it('R13-W2-B7: leadTest – only week items of a series with points in their week lead (a split series by its section)', () => {
    const split = [sec({ until: '2026-11-01' }), { ...sec({ unit: 'week', weekdays: [5] }), id: 's1~2026-11-02', from: '2026-11-02' }];
    const leads = leadTest([{ seriesId: 's1', sections: split }]);
    expect(leads(item('a', { week: W44 }))).toBe(true);
    expect(leads(item('b', { week: '2026-W45' }))).toBe(false);
    expect(leads(item('c', { recurrenceId: undefined }))).toBe(false);
    expect(leads(item('d', { recurrenceId: 'unknown' }))).toBe(false);
  });
});

describe('src/core/recurrence is pure (criterion d)', () => {
  const dir = new URL('../../src/core/recurrence/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

  it('imports only the core and reads no clock, no randomness, no platform', () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const f of files) {
      const text = readFileSync(new URL(f, dir), 'utf8');
      const specs = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const spec of specs) expect(spec.startsWith('./') || spec.startsWith('../domain/'), `${f}: ${spec}`).toBe(true);
      expect(text, f).not.toMatch(/new Date|Date\.now|Math\.random|performance\.now|globalThis|window\.|require\(/);
    }
  });
});

// r13-h6: the one withoutUndefined of sections (clean, templates), day entries (calendar days, week times, skipping) and week items
describe('withoutUndefined: a row without its undefined fields', () => {
  it('a cleared move leaves no key behind; null, false, 0 and an empty text stay; the input is not changed', () => {
    const entry: RecurrenceDay = { ...day('2026-10-27'), movedDate: undefined, movedStart: undefined, movedEnd: undefined, skipped: undefined };
    const out = withoutUndefined<RecurrenceDay>(entry);
    expect(out).toEqual(day('2026-10-27'));
    expect(Object.keys(out).sort()).toEqual(['id', 'key', 'seriesId', 'updatedAt']);
    expect(Object.keys(entry)).toContain('movedDate');
    expect(withoutUndefined({ a: null, b: false, c: 0, d: '', e: undefined })).toEqual({ a: null, b: false, c: 0, d: '' });
    expect(Object.keys(withoutUndefined({ a: null, e: undefined }))).toEqual(['a']);
  });

  it('a section (clean, a new series from a template) and a week item keep their keys in order, minus the undefined ones', () => {
    const s = { ...sec(), counts: undefined, pause: undefined, until: undefined };
    expect(clean(s)).toEqual(sec());
    expect(Object.keys(clean(s))).toEqual(Object.keys(sec()));
    const item = { id: 'w', title: 'Laufen', columnId: 'c1', week: W44, sortKey: 'a0', recurrenceId: 's1', doneAt: undefined, createdAt: T, updatedAt: T };
    expect(Object.keys(withoutUndefined(item))).toEqual(['id', 'title', 'columnId', 'week', 'sortKey', 'recurrenceId', 'createdAt', 'updatedAt']);
  });
});
