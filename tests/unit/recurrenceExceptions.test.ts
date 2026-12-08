// r13-w4 (W4 requirement 7, Vitest; Abnahme in Zahlen „0 Serienbrüche durch Ausnahme, Pause oder „Nur <Tag>“, 0 wiederaufgetauchte
// Vorkommen“): the planners for skipping and taking back, pausing and resuming, the three ways of deleting, the goal reached once;
// the grid of the last 12 weeks and the numbers in words. Dates: 2026-10-26 is a Monday (2026-W44), 2026-10-29 („today“) a
// Thursday.

import { describe, expect, it } from 'vitest';

import { addDays, addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import {
  canEndFrom,
  deleteOnlyEntry,
  endAtGoalRows,
  endFromRows,
  exceptionAt,
  futureExceptions,
  goalReachedBy,
  pauseRows,
  pauseStateOf,
  resumeRows,
  skipEntry,
  skipTargetAt,
  skipTargetOfItem,
  weekStillDue,
  wholeDeleteCounts,
} from '../../src/core/recurrence/exceptions';
import { ROUTINE_NOTE_TEXT, routineFace } from '../../src/core/recurrence/face';
import { goalText, rateText, routineGrid, statsRows, streakText } from '../../src/core/recurrence/history';
import { dayEntryId, type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { weekPlan } from '../../src/core/recurrence/weekPlan';
import { weekView } from '../../src/core/recurrence/weekView';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const TODAY = '2026-10-29';
const W44 = '2026-W44';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-19', createdAt: T, updatedAt: T, ...over });
const day = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, updatedAt: T, ...over });
const item = (id: string, over: Partial<SeriesItem> = {}): SeriesItem => ({ id, title: 'Laufen', columnId: 'c1', week: W44, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });
/** Checks on every day from `from` to `to` (inclusive). */
function checks(from: string, to: string, but: string[] = []): RecurrenceDay[] {
  const out: RecurrenceDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!but.includes(d)) out.push(day(d, { doneAt: T }));
  return out;
}
const withRow = (days: RecurrenceDay[], row: RecurrenceDay) => [...days.filter((d) => d.id !== row.id), row];

describe('skipping a day and taking it back (W4 requirement 3)', () => {
  it('the target of a day, a week of x times a week and a week without a day; nothing where nothing is due', () => {
    expect(skipTargetAt({ seriesId: 's1', sections: [sec()], days: [] }, [], TODAY)).toMatchObject({ key: TODAY, scope: 'day', done: false, week: W44, date: TODAY });
    expect(skipTargetAt({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, timesPerWeek: 3 })], days: [] }, [], TODAY)).toMatchObject({ key: W44, scope: 'week' });
    expect(skipTargetAt({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1 })], days: [] }, [], TODAY)).toMatchObject({ key: W44, scope: 'week' });
    // Mondays only: Thursday is not due
    expect(skipTargetAt({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [1] })], days: [] }, [], TODAY)).toBeUndefined();
    // a checked day is history
    expect(skipTargetAt({ seriesId: 's1', sections: [sec()], days: [day('2026-10-27', { doneAt: T })] }, [], '2026-10-27')).toMatchObject({ done: true });
  });

  it('skipping sets the field, taking back clears it and keeps the entry (G2 no. 2); the same twice writes nothing', () => {
    const series = { seriesId: 's1', sections: [sec()], days: [] as RecurrenceDay[] };
    const on = skipEntry(series, TODAY, true, T)!;
    expect(on).toMatchObject({ id: dayEntryId('s1', TODAY), before: null, after: { key: TODAY, skipped: true } });
    expect(skipEntry({ ...series, days: [on.after] }, TODAY, true, T)).toBeUndefined();
    const off = skipEntry({ ...series, days: [on.after] }, TODAY, false, T + 1)!;
    expect(off.after).toEqual({ id: dayEntryId('s1', TODAY), seriesId: 's1', key: TODAY, updatedAt: T + 1 });
    expect(skipTargetAt({ ...series, days: [on.after] }, [], TODAY)).toMatchObject({ skippedBy: TODAY });
  });

  it('0 streak breaks by an exception: a skipped missed day keeps the streak, without it the streak breaks', () => {
    const sections = [sec()];
    const days = checks('2026-10-19', '2026-10-28', ['2026-10-23']);
    const broken = seriesStats(sections, days, [], TODAY);
    expect(broken.streak).toBe(5);
    const skipped = seriesStats(sections, [...days, day('2026-10-23', { skipped: true })], [], TODAY);
    expect(skipped.streak).toBe(9);
    expect(skipped.best).toBe(9);
    // skipping a future day changes nothing now
    expect(seriesStats(sections, [...days, day('2026-10-23', { skipped: true }), day('2026-12-24', { skipped: true })], [], TODAY).streak).toBe(9);
  });

  it('an exception in eight weeks: weekly on one day – the week has no item; daily – the point shows „skipped“; the streak stays', () => {
    const far = addDays(TODAY, 56); // Thursday 2026-12-24, KW 52
    const farWeek = isoWeekOf(far);
    const weekly = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [4] })], days: [] as RecurrenceDay[] };
    const plain = weekPlan(weekly, [], TODAY, { now: T });
    expect(plain.items.map((i) => i.week)).toContain(farWeek);
    const target = exceptionAt(weekly, [], far, TODAY);
    expect('target' in target && target.target.key).toBe(far);
    const edit = skipEntry(weekly, far, true, T)!;
    const after = weekPlan({ ...weekly, days: [edit.after] }, [], TODAY, { now: T });
    expect(after.items.map((i) => i.week)).not.toContain(farWeek);
    expect(after.items).toHaveLength(plain.items.length - 1);
    // an untouched item that exists already goes (W-E9), and it stays gone on every run
    const removed = weekPlan({ ...weekly, days: [edit.after] }, plain.items, TODAY, { now: T });
    expect(removed.deleteItemIds).toEqual([weekItemId('s1', farWeek)]);
    const daily = { seriesId: 's1', sections: [sec()], days: checks('2026-10-19', '2026-10-28') };
    const before = seriesStats(daily.sections, daily.days, [], TODAY).streak;
    const skipFar = skipEntry(daily, far, true, T)!;
    const days = withRow(daily.days, skipFar.after);
    expect(weekView(daily.sections, days, [], farWeek, TODAY).dots.find((d) => d.date === far)?.state).toBe('skipped');
    expect(seriesStats(daily.sections, days, [], TODAY).streak).toBe(before);
    expect(futureExceptions({ ...daily, days }, [], TODAY)).toEqual([{ key: far, date: far, scope: 'day' }]);
  });

  it('„+ Datum“ says why not: past, not due, done, skipped already', () => {
    const series = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [1] })], days: [day('2026-11-09', { skipped: true })] };
    expect(exceptionAt(series, [], '2026-10-26', TODAY)).toEqual({ error: 'Vergangene Tage lässt du im Raster aus.' });
    expect(exceptionAt(series, [], '2026-11-03', TODAY)).toEqual({ error: 'Am 3.11.2026 ist nichts fällig.' });
    expect(exceptionAt(series, [], '2026-11-09', TODAY)).toEqual({ error: '9.11.2026 ist schon ausgelassen.' });
    expect(exceptionAt(series, [], '2026-11-16', TODAY)).toMatchObject({ target: { key: '2026-11-16' } });
  });

  it('the menu of a week item: points – today in the current week only; one day – its occurrence; x times – its week', () => {
    const daily = { seriesId: 's1', sections: [sec()], days: [] as RecurrenceDay[] };
    expect(skipTargetOfItem(daily, [], item(weekItemId('s1', W44)), TODAY)).toMatchObject({ key: TODAY, scope: 'day' });
    expect(skipTargetOfItem(daily, [], item(weekItemId('s1', '2026-W45'), { week: '2026-W45' }), TODAY)).toBeUndefined();
    const fridays = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [5] })], days: [] as RecurrenceDay[] };
    expect(skipTargetOfItem(fridays, [], item(weekItemId('s1', '2026-W46'), { week: '2026-W46', date: '2026-11-13' }), TODAY)).toMatchObject({ key: '2026-11-13', scope: 'day' });
    const times = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, timesPerWeek: 3 })], days: [] as RecurrenceDay[] };
    expect(skipTargetOfItem(times, [], item(weekItemId('s1', '2026-W46'), { week: '2026-W46' }), TODAY)).toMatchObject({ key: '2026-W46', scope: 'week' });
  });
});

describe('pausing and resuming (W-E8, W4 requirement 4)', () => {
  it('0 streak breaks by a pause: checks before and after a paused week give one streak', () => {
    const sections = [sec()];
    const paused = pauseRows(sections, TODAY, '2026-11-04', T);
    if (!('put' in paused)) throw new Error(paused.error);
    const next = paused.put;
    expect(next.map((s) => [s.from, s.until, s.pause])).toEqual([
      ['2026-10-19', '2026-10-28', {}],
      ['2026-11-05', undefined, undefined],
    ]);
    const days = [...checks('2026-10-19', '2026-10-28'), ...checks('2026-11-05', '2026-11-07')];
    expect(seriesStats(next, days, [], '2026-11-07').streak).toBe(13);
    // without the pause the open week breaks it
    expect(seriesStats(sections, days, [], '2026-11-07').streak).toBe(3);
    expect(pauseStateOf(next, '2026-10-31')).toEqual({ paused: true, until: '2026-11-04', running: false });
    expect(pauseStateOf(next, '2026-11-05')).toEqual({ paused: false, running: true });
    // the streak today is the one before the pause
    expect(seriesStats(next, checks('2026-10-19', '2026-10-28'), [], TODAY).streak).toBe(seriesStats(sections, checks('2026-10-19', '2026-10-28'), [], TODAY).streak);
  });

  it('an open pause, then „Fortsetzen“ a week later: the streak goes on', () => {
    const paused = pauseRows([sec()], TODAY, undefined, T);
    if (!('put' in paused)) throw new Error(paused.error);
    expect(paused.put).toHaveLength(1);
    expect(pauseStateOf(paused.put, '2026-11-10')).toEqual({ paused: true, running: false });
    const resumed = resumeRows(paused.put, '2026-11-05', T)!;
    const next = [...paused.put, ...resumed];
    expect(resumed.map((s) => [s.from, s.until])).toEqual([['2026-11-05', undefined]]);
    const days = [...checks('2026-10-19', '2026-10-28'), ...checks('2026-11-05', '2026-11-06')];
    expect(seriesStats(next, days, [], '2026-11-06').streak).toBe(12);
    expect(pauseRows(paused.put, '2026-10-30', undefined, T)).toEqual({ error: 'Die Routine ist schon pausiert.' });
    expect(pauseRows([sec()], TODAY, '2026-10-20', T)).toEqual({ error: '„bis“ muss heute oder später sein.' });
  });

  it('the card of the running week shows „pausiert“ instead of the today row', () => {
    const paused = pauseRows([sec()], TODAY, '2026-11-04', T);
    if (!('put' in paused)) throw new Error(paused.error);
    expect(routineFace(paused.put, [], W44, TODAY).today).toEqual({ kind: 'note', label: 'pausiert bis 4.11.', head: 'pausiert bis 4.11.' });
  });
});

describe('the three ways of deleting (W-E6, W-E7, W4 requirement 5)', () => {
  it('„Nur diese Woche“ with points: the open days skipped, the check stays, no new item for the week, 0 streak breaks', () => {
    const series = { seriesId: 's1', sections: [sec()], days: checks('2026-10-19', '2026-10-27') };
    const it44 = item(weekItemId('s1', W44));
    const edit = deleteOnlyEntry(series, it44, T)!;
    expect(edit.after).toMatchObject({ key: W44, skipped: true });
    const days = withRow(series.days, edit.after);
    const view = weekView(series.sections, days, [], W44, TODAY);
    expect(view.dots.map((d) => d.state)).toEqual(['done', 'done', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
    // the item went: weekPlan brings none back for a week skipped as a whole, though a check of it stays
    const plan = weekPlan({ ...series, days }, [], TODAY, { now: T });
    expect(plan.items.map((i) => i.week)).not.toContain(W44);
    expect(seriesStats(series.sections, days, [], TODAY).streak).toBe(seriesStats(series.sections, series.days, [], '2026-10-27').streak);
    // a touched item that stays in a week skipped wholly says so (W-E9)
    expect(routineFace([sec({ from: '2026-10-26' })], [day(W44, { skipped: true })], W44, TODAY).today?.label).toBe('diese Woche ausgelassen');
    // R13-W4-B3: without points (one day a week, a week without a day) the face carries the note for the meta line – in any week
    const friday = sec({ unit: 'week', weekdays: [5], from: '2026-10-02' });
    expect(routineFace([friday], [day('2026-10-30', { skipped: true })], W44, TODAY)).toMatchObject({ points: false, note: 'ausgelassen' });
    expect(routineFace([friday], [day('2026-10-23', { skipped: true })], '2026-W43', TODAY).note).toBe('ausgelassen');
    const anyDay = sec({ unit: 'week', from: '2026-10-05' });
    expect(routineFace([anyDay], [day(W44, { skipped: true })], W44, TODAY).note).toBe('ausgelassen');
    expect(routineFace([{ ...friday, until: '2026-10-20' }], [], W44, TODAY).note).toBe('beendet');
    const plain = routineFace([friday], [], W44, TODAY);
    expect(plain.note).toBeUndefined();
    expect(plain.key).not.toBe(routineFace([friday], [day('2026-10-30', { skipped: true })], W44, TODAY).key);
    // taking the week back brings it again
    const back = skipEntry({ ...series, days }, W44, false, T)!;
    expect(weekPlan({ ...series, days: withRow(days, back.after) }, [], TODAY, { now: T }).items.map((i) => i.week)).toContain(W44);
  });

  it('KB2-E2: the week’s state for the details and the spoken name – with points as well, in the words of the today row', () => {
    expect(ROUTINE_NOTE_TEXT).toEqual({ ausgelassen: 'diese Woche ausgelassen', beendet: 'beendet' });
    // without points as before (R13-W4-B3): a week without a day skipped wholly, after the end
    const anyDay = sec({ unit: 'week', from: '2026-10-05' });
    expect(routineFace([anyDay], [day(W44, { skipped: true })], W44, TODAY)).toMatchObject({ points: false, note: 'ausgelassen' });
    expect(routineFace([{ ...anyDay, until: '2026-10-25' }], [], W44, TODAY)).toMatchObject({ points: false, note: 'beendet' });
    // with points: the current week skipped wholly – the note beside the today row, which says the same words
    const daily = sec({ from: '2026-10-26' });
    const skipped = routineFace([daily], [day(W44, { skipped: true })], W44, TODAY);
    expect(skipped).toMatchObject({ points: true, note: 'ausgelassen' });
    expect(skipped.today?.label).toBe(ROUTINE_NOTE_TEXT.ausgelassen);
    // with points after the end: in the current week and in another one (no today row there, the note all the same)
    const ended = routineFace([sec({ until: '2026-10-20' })], [], W44, TODAY);
    expect(ended).toMatchObject({ points: true, note: 'beendet' });
    expect(ended.today?.label).toBe(ROUTINE_NOTE_TEXT.beendet);
    const later = routineFace([sec({ until: '2026-10-20' })], [], '2026-W45', TODAY);
    expect(later.today).toBeUndefined();
    expect(later.note).toBe('beendet');
    // a due week says nothing; the note belongs to the key (a cache never keeps the face of another state)
    const due = routineFace([daily], [], W44, TODAY);
    expect(due.note).toBeUndefined();
    expect(due.key).not.toBe(skipped.key);
  });

  it('„Nur Mi 4.11.“ at a weekly item: its week skipped – also after the rule names another day', () => {
    const series = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [3] })], days: [] as RecurrenceDay[] };
    const w45 = '2026-W45';
    const edit = deleteOnlyEntry(series, item(weekItemId('s1', w45), { week: w45, date: '2026-11-04' }), T)!;
    expect(edit.after).toMatchObject({ key: w45, skipped: true });
    const thursdays = { ...series, sections: [sec({ unit: 'week', every: 1, weekdays: [4] })], days: [edit.after] };
    expect(weekPlan(thursdays, [], TODAY, { now: T }).items.map((i) => i.week)).not.toContain(w45);
    expect(futureExceptions(thursdays, [], TODAY)).toEqual([{ key: w45, date: '2026-11-05', scope: 'day' }]);
    // a second device (Abgleich): the day entry arrived before the item's removal – its weekPlan removes the untouched item too,
    // and after the removal it creates none (0 wiederaufgetauchte Vorkommen)
    const onB = item(weekItemId('s1', w45), { week: w45, date: '2026-11-04' });
    expect(weekPlan({ ...series, days: [edit.after] }, [onB], TODAY, { now: T }).deleteItemIds).toEqual([onB.id]);
    expect(weekPlan({ ...series, days: [edit.after] }, [], TODAY, { now: T }).items.map((i) => i.week)).not.toContain(w45);
  });

  it('„Ab hier beenden“: the end the day before, later sections go, the history stays; nothing at the start', () => {
    const split = [sec({ until: '2026-11-01' }), sec({ id: 's1~2026-11-02', from: '2026-11-02', every: 2 })];
    const rows = endFromRows(split, TODAY, T)!;
    expect(rows.remove).toEqual(['s1~2026-11-02']);
    expect(rows.put.map((s) => [s.id, s.until, s.count])).toEqual([['s1', '2026-10-28', undefined]]);
    expect(endFromRows([sec()], '2026-10-19', T)).toBeUndefined();
    expect(canEndFrom([sec()], '2026-10-19')).toBe(false);
    expect(canEndFrom([sec()], TODAY)).toBe(true);
    // a paused series ends where its pause began
    const paused = pauseRows([sec()], TODAY, undefined, T);
    if (!('put' in paused)) throw new Error(paused.error);
    expect(endFromRows(paused.put, '2026-11-02', T)!.put.map((s) => [s.until, s.pause])).toEqual([['2026-10-28', undefined]]);
    // the week item of this week keeps its history, a later one does not
    const ended = [...rows.put];
    expect(weekStillDue({ seriesId: 's1', sections: ended, days: [] }, [], item(weekItemId('s1', W44)))).toBe(true);
    expect(weekStillDue({ seriesId: 's1', sections: ended, days: [] }, [], item(weekItemId('s1', '2026-W45'), { week: '2026-W45' }))).toBe(false);
    expect(seriesStats(ended, checks('2026-10-19', '2026-10-28'), [], TODAY).streak).toBe(10);
  });

  it('„Ganze Routine“ names the weeks and the checks (the mirror of a week with points is no check of its own)', () => {
    const series = { seriesId: 's1', sections: [sec()], days: checks('2026-10-19', '2026-10-27') };
    const items = [item(weekItemId('s1', '2026-W43'), { week: '2026-W43', doneAt: T }), item(weekItemId('s1', W44)), item(weekItemId('s1', '2026-W45'), { week: '2026-W45' })];
    expect(wholeDeleteCounts(series, items)).toEqual({ weeks: 3, checks: 9 });
    const weekly = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [4] })], days: [] as RecurrenceDay[] };
    expect(wholeDeleteCounts(weekly, [item('a', { week: '2026-W43', doneAt: T }), item('b')])).toEqual({ weeks: 2, checks: 1 });
  });
});

describe('the goal reached once (W-E5, W4 requirement 6)', () => {
  it('only the check that reaches it; later checks, a check taken back and given again count anew', () => {
    const sections = [sec({ counts: true, goal: { target: 3, since: '2026-10-27', atGoal: 'continue' } })];
    let days: RecurrenceDay[] = [day('2026-10-27', { doneAt: T }), day('2026-10-28', { doneAt: T })];
    const goal = (d: RecurrenceDay[]) => seriesStats(sections, d, [], TODAY).goal;
    const step = (d: RecurrenceDay[]) => {
      const reached = goalReachedBy(goal(days), goal(d));
      days = d;
      return reached;
    };
    expect(step([...days, day(TODAY, { doneAt: T })])).toBe(true);
    // a past day added afterwards: reached already
    expect(step([...days, day('2026-10-26', { doneAt: T })])).toBe(false);
    expect(goalReachedBy(undefined, undefined)).toBe(false);
  });

  it('„danach beenden“: the series ends today', () => {
    const rows = endAtGoalRows([sec()], TODAY, T)!;
    expect(rows.put.map((s) => s.until)).toEqual([TODAY]);
  });
});

describe('the grid of the last 12 weeks (W4 requirement 2)', () => {
  it('daily: 12 rows, newest first, Monday to Sunday; past due days switch, future ones only skip', () => {
    const series = { seriesId: 's1', sections: [sec({ from: '2026-08-01' })], days: [...checks('2026-10-26', '2026-10-27'), day('2026-10-24', { skipped: true })] };
    const grid = routineGrid(series, [], TODAY)!;
    expect(grid.columns).toBe(7);
    expect(grid.rows).toHaveLength(12);
    expect(grid.rows[0]).toMatchObject({ week: W44, label: 'KW 44' });
    expect(grid.rows[11].week).toBe(addWeeks(W44, -11));
    expect(grid.rows[0].cells.map((c) => c.state)).toEqual(['done', 'done', 'missed', 'open', 'upcoming', 'upcoming', 'upcoming']);
    expect(grid.rows[0].cells.map((c) => !!c.toggle)).toEqual([true, true, true, true, false, false, false]);
    expect(grid.rows[0].cells.every((c) => c.menu)).toBe(true);
    expect(grid.rows[1].cells[5]).toMatchObject({ state: 'skipped', menu: true });
    expect(grid.rows[1].cells[5].toggle).toBeUndefined();
  });

  it('a week without a day: one cell per week (the week item switches); x times a week: every day of its week; monthly: none', () => {
    const items = [item(weekItemId('s1', W44)), item(weekItemId('s1', '2026-W43'), { week: '2026-W43', doneAt: T })];
    const noDay = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1 })], days: [] }, items, TODAY)!;
    expect(noDay.columns).toBe(1);
    expect(noDay.rows.map((r) => r.cells[0].state)).toEqual(['open', 'done']);
    expect(noDay.rows[0].cells[0].toggle).toEqual({ kind: 'item', itemId: weekItemId('s1', W44) });
    const times = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, timesPerWeek: 3, from: '2026-10-26' })], days: [day('2026-10-27', { doneAt: T })] }, [], TODAY)!;
    expect(times.rows[0].cells.map((c) => c.state)).toEqual(['free', 'done', 'free', 'open', 'upcoming', 'upcoming', 'upcoming']);
    expect(times.rows[0].cells[0].toggle).toEqual({ kind: 'day' });
    expect(routineGrid({ seriesId: 's1', sections: [sec({ unit: 'month', every: 1, monthBy: 'day' })], days: [] }, [], TODAY)).toBeUndefined();
    expect(routineGrid({ seriesId: 's1', sections: [sec({ kind: 'event' })], days: [] }, [], TODAY)).toBeUndefined();
  });

  it('weekly on one day: the due cell switches the week item; a pause shows as paused', () => {
    const items = [item(weekItemId('s1', W44), { date: '2026-10-29' })];
    const grid = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [4], until: '2026-10-21' }), sec({ id: 's1~x', from: '2026-10-29', unit: 'week', every: 1, weekdays: [4] })], days: [] }, items, TODAY)!;
    expect(grid.rows[0].cells[3]).toMatchObject({ state: 'open', toggle: { kind: 'item', itemId: weekItemId('s1', W44) } });
    expect(grid.rows[0].cells[0].state).toBe('none');
  });
});

describe('the numbers in words (W4 requirement 1)', () => {
  it('streak with its unit, rate, goal', () => {
    expect(streakText(16, 'day')).toBe('16 Tage in Folge');
    expect(streakText(1, 'day')).toBe('1 Tag in Folge');
    expect(streakText(4, 'week')).toBe('4 Wochen in Folge');
    expect(streakText(3, 'occurrence')).toBe('3 Mal in Folge');
    expect(rateText({ done: 26, due: 30 }, 'day')).toBe('26 von 30 Tagen');
    expect(rateText({ done: 9, due: 12 }, 'week')).toBe('9 von 12 Wochen');
    expect(goalText({ done: 12, target: 30, reached: false, expired: false }, '2026-12-31', TODAY)).toBe('12/30 bis 31.12.');
    expect(goalText({ done: 30, target: 30, reached: true, expired: false }, undefined, TODAY)).toBe('30/30 · erreicht');
    expect(goalText({ done: 18, target: 30, reached: false, expired: true }, '2026-10-01', TODAY)).toBe('18/30 · vorbei');
    const sections = [sec({ counts: true, goal: { target: 30, since: '2026-10-19', atGoal: 'continue', by: '2026-12-31' } })];
    const rows = statsRows(seriesStats(sections, checks('2026-10-19', '2026-10-28'), [], TODAY), sections[0], TODAY);
    expect(rows).toEqual([
      { label: 'Serie', value: '10 Tage in Folge' },
      { label: 'Rekord', value: '10 Tage in Folge' },
      { label: 'Quote', value: '10 von 10 Tagen' },
      { label: 'Ziel', value: '10/30 bis 31.12.' },
    ]);
  });
});

describe('edges of the planners (broken input, the reasons why not)', () => {
  it('skip targets: a week skipped as a whole, before the start, no due day today, a broken date', () => {
    const daily = { seriesId: 's1', sections: [sec({ from: '2026-10-26' })], days: [day(W44, { skipped: true })] };
    expect(skipTargetAt(daily, [], TODAY)).toMatchObject({ key: TODAY, skippedBy: W44 });
    expect(skipTargetAt(daily, [], 'kein Datum')).toBeUndefined();
    const times = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, timesPerWeek: 2, from: '2026-10-26' })], days: [day(W44, { skipped: true })] };
    expect(skipTargetAt(times, [], TODAY)).toMatchObject({ key: W44, scope: 'week', skippedBy: W44 });
    expect(skipTargetAt(times, [], '2026-10-19')).toBeUndefined();
    expect(skipTargetOfItem(times, [], item(weekItemId('s1', '2026-W40'), { week: '2026-W40' }), TODAY)).toBeUndefined();
    // every 2 days from Monday: Thursday is not due – the menu of the week item offers nothing
    expect(skipTargetOfItem({ seriesId: 's1', sections: [sec({ every: 2, from: '2026-10-26' })], days: [] }, [], item(weekItemId('s1', W44)), TODAY)).toBeUndefined();
    // monthly on the 29th, a week without its day: nothing
    expect(skipTargetOfItem({ seriesId: 's1', sections: [sec({ unit: 'month', every: 1, monthBy: 'day', from: '2026-09-29' })], days: [] }, [], item(weekItemId('s1', '2026-W46'), { week: '2026-W46' }), TODAY)).toBeUndefined();
  });

  it('the exceptions list: past, done, broken keys and weeks are left out; a skipped week of x times and of points; sorted', () => {
    const times = { seriesId: 's1', sections: [sec({ unit: 'week', every: 1, timesPerWeek: 2, from: '2026-10-26' })], days: [day('2026-W47', { skipped: true }), day('2026-W43', { skipped: true }), day('broken', { skipped: true }), day('2026-W46', { skipped: true })] };
    expect(futureExceptions(times, [], TODAY)).toEqual([
      { key: '2026-W46', date: '2026-11-09', scope: 'week' },
      { key: '2026-W47', date: '2026-11-16', scope: 'week' },
    ]);
    const daily = { seriesId: 's1', sections: [sec()], days: [day('2026-10-20', { skipped: true }), day('2026-11-03', { skipped: true, doneAt: T }), day('2026-W46', { skipped: true }), day('2026-11-02', { skipped: true })] };
    expect(futureExceptions(daily, [], TODAY)).toEqual([
      { key: '2026-11-02', date: '2026-11-02', scope: 'day' },
      { key: '2026-W46', date: '2026-11-09', scope: 'week' },
    ]);
    expect(futureExceptions(daily, [], 'kein Datum')).toEqual([]);
  });

  it('„+ Datum“: a broken date, a done day', () => {
    const series = { seriesId: 's1', sections: [sec()], days: [day('2026-11-02', { doneAt: T })] };
    expect(exceptionAt(series, [], 'x', TODAY)).toEqual({ error: 'Datum als TT.MM.JJJJ eingeben, z. B. 24.12.2026.' });
    expect(exceptionAt(series, [], '2026-11-02', TODAY)).toEqual({ error: '2.11.2026 ist schon geschafft.' });
  });

  it('pausing: nothing runs today, the first day without „bis“, „bis“ beyond a later section; no state for a broken day', () => {
    expect(pauseRows([sec({ from: '2026-11-02' })], TODAY, undefined, T)).toEqual({ error: 'Heute ist nichts zu pausieren.' });
    expect(pauseRows([sec({ from: TODAY })], TODAY, undefined, T)).toEqual({ error: 'Die Routine beginnt heute – pausiere sie mit „bis“.' });
    const split = [sec({ until: '2026-10-31' }), sec({ id: 's1~2026-11-01', from: '2026-11-01', every: 2 })];
    expect(pauseRows(split, TODAY, '2026-11-05', T)).toEqual({ error: '„bis“ reicht über eine spätere Änderung der Regel – ein früheres Datum wählen.' });
    expect(pauseStateOf([sec()], 'x')).toEqual({ paused: false, running: false });
    expect(pauseStateOf([], TODAY)).toEqual({ paused: false, running: false });
  });

  it('„Ab hier beenden“: a broken day, a series that ended before; the original week without a first section', () => {
    expect(endFromRows([sec()], 'x', T)).toBeUndefined();
    expect(endFromRows([sec({ until: '2026-10-20' })], TODAY, T)).toBeUndefined();
    const other = { seriesId: 's1', sections: [sec({ id: 's1~2026-10-19' })], days: [] as RecurrenceDay[] };
    expect(weekStillDue(other, [], item('s1', { week: W44 }))).toBe(true);
  });

  it('the grid: none without sections; the start mid-week, a paused week without a day, an ended series', () => {
    expect(routineGrid({ seriesId: 's1', sections: [], days: [] }, [], TODAY)).toBeUndefined();
    const fromWed = routineGrid({ seriesId: 's1', sections: [sec({ from: '2026-10-28' })], days: [] }, [], TODAY)!;
    expect(fromWed.rows).toHaveLength(1);
    expect(fromWed.rows[0].cells.map((c) => c.state)).toEqual(['none', 'none', 'missed', 'open', 'upcoming', 'upcoming', 'upcoming']);
    const noDay = [sec({ unit: 'week', every: 1, from: '2026-10-12', until: '2026-10-18', pause: {} }), sec({ id: 's1~2026-10-26', unit: 'week', every: 1, from: '2026-10-26' })];
    const items = [item(weekItemId('s1', '2026-W42'), { week: '2026-W42' })];
    const grid = routineGrid({ seriesId: 's1', sections: noDay, days: [day('2026-W44', { skipped: true })] }, items, TODAY)!;
    expect(grid.rows.map((r) => r.cells[0].state)).toEqual(['skipped', 'paused', 'missed']);
    expect(grid.rows[2].cells[0].toggle).toEqual({ kind: 'item', itemId: weekItemId('s1', '2026-W42') });
    const ended = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [1], until: '2026-10-25' })], days: [] }, [], TODAY)!;
    expect(ended.rows[0].cells.every((c) => c.state === 'none')).toBe(true);
    const pausedWeekly = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [1, 4], until: '2026-10-21', pause: {} }), sec({ id: 's1~2026-10-29', unit: 'week', every: 1, weekdays: [1, 4], from: '2026-10-29' })], days: [] }, [], TODAY)!;
    expect(pausedWeekly.rows[0].cells[0].state).toBe('paused');
    const weeklyPaused = routineGrid({ seriesId: 's1', sections: [sec({ unit: 'week', every: 1, weekdays: [1], until: '2026-10-21', pause: {} }), sec({ id: 's1~2026-11-02', unit: 'week', every: 1, weekdays: [1], from: '2026-11-02' })], days: [] }, [], TODAY)!;
    expect(weeklyPaused.rows[0].cells[0].state).toBe('paused');
  });

  it('words: one week, a goal without a date, nothing due yet', () => {
    expect(streakText(1, 'week')).toBe('1 Woche in Folge');
    expect(goalText({ done: 3, target: 30, reached: false, expired: false }, undefined, TODAY)).toBe('3/30');
    const sections = [sec({ from: TODAY, counts: true })];
    expect(statsRows(seriesStats(sections, [], [], TODAY), sections[0], TODAY).find((r) => r.label === 'Quote')?.value).toBe('noch nichts fällig');
  });
});
