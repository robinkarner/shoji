// r13-w2 (W2 requirements 1, 2, 3, 5, 9): the core of a routine's week item on the board – the face (points, today row, signs),
// a day's check with the week item's mirror (toggleDay), the card's shape and height (one source for the board's layout, the
// card and its ghost) and the seed's routines. Dates: 2026-10-26 is a Monday (2026-W44), 2026-10-30 („today“) a Friday.

import { describe, expect, it } from 'vitest';

import { addDays } from '../../src/core/domain/isoWeek';
import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { computeBoardLayout } from '../../src/core/layout/boardLayout';
import { cardTextWidth } from '../../src/core/layout/cardCheckbox';
import { cardHeight, DENSITY } from '../../src/core/layout/density';
import {
  flameWidth,
  goalWidth,
  ROUTINE_DOTS_H,
  ROUTINE_ROW_GAP,
  ROUTINE_SIGN_GAP,
  ROUTINE_SIGN_SIZE,
  ROUTINE_TODAY_H,
  repeatPlace,
  repeatReserves,
  routineExtraHeight,
  routineMetaLine,
  routineRowTextRight,
  routineShape,
  routineShapeOf,
  routineSignsRight,
  routineTitleExtra,
  routineTitleWidth,
  sameRoutineShape,
} from '../../src/core/layout/routineCard';
import { dotToggles, patternLabel, routineFace, routineSigns, weekHasPoints } from '../../src/core/recurrence/face';
import { dayEntryId, type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { toggleDay } from '../../src/core/recurrence/toggleDay';
import { planAll } from '../../src/core/recurrence/weekPlan';
import { weekView } from '../../src/core/recurrence/weekView';
import { buildSeed, DEFAULT_SEED, routineLoad } from '../../src/core/store/seed';

const T = Date.UTC(2026, 9, 30, 8, 0, 0);
const TODAY = '2026-10-30';
const W44 = '2026-W44';
const W43 = '2026-W43';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-19', createdAt: T, updatedAt: T, ...over });
const done = (key: string, at = T): RecurrenceDay => ({ id: dayEntryId('s1', key), seriesId: 's1', key, doneAt: at, updatedAt: at });
const weekItem = (week: string, over: Partial<SeriesItem> = {}): SeriesItem => ({ id: weekItemId('s1', week), title: 'Laufen', columnId: 'c1', week, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });

describe('routineFace (W2 requirement 2): points, today row', () => {
  it('a daily routine in the current week: seven points, „heute · täglich“ with the circle open', () => {
    const face = routineFace([sec()], [done('2026-10-26'), done('2026-10-27')], W44, TODAY);
    expect(face.points).toBe(true);
    expect(face.dots.map((d) => d.state)).toEqual(['done', 'done', 'missed', 'missed', 'open', 'upcoming', 'upcoming']);
    // r14-gf9 (N220, K17): „heute“ as in the card's meta line – no weekday after it (before: „heute Fr“)
    expect(face.today).toEqual({ kind: 'check', date: TODAY, done: false, label: 'heute · täglich', head: 'heute', tail: 'täglich' });
  });

  it('today checked: the circle is done, the same week another time keeps its key until a point changes', () => {
    const a = routineFace([sec()], [done(TODAY)], W44, TODAY);
    expect(a.today).toMatchObject({ kind: 'check', done: true });
    const b = routineFace([sec()], [done(TODAY)], W44, TODAY);
    expect(b.key).toBe(a.key);
    expect(routineFace([sec()], [done(TODAY), done('2026-10-26')], W44, TODAY).key).not.toBe(a.key);
  });

  it('today not due: „nächster: morgen“ without a circle (Mo, Mi, Sa; Saturday is tomorrow)', () => {
    const face = routineFace([sec({ unit: 'week', weekdays: [1, 3, 6] })], [], W44, TODAY);
    // r14-gf9 (N220): the next day tomorrow reads „morgen“ (before: „nächster: Sa“); a later one keeps its weekday
    expect(face.today).toEqual({ kind: 'note', label: 'nächster: morgen', head: 'nächster: morgen' });
    expect(routineFace([sec({ unit: 'week', weekdays: [1, 3, 7] })], [], W44, TODAY).today).toMatchObject({ label: 'nächster: So' });
    expect(face.dots.map((d) => d.state)).toEqual(['missed', 'notDue', 'missed', 'notDue', 'notDue', 'upcoming', 'notDue']);
  });

  it('another week has no today row; a done week says so (the filled circle as a display)', () => {
    const days = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'].map((d) => done(d));
    const face = routineFace([sec()], days, W43, TODAY);
    expect(face.today).toBeUndefined();
    expect(face.weekDone).toBe(true);
    expect(routineFace([sec()], days.slice(1), W43, TODAY).weekDone).toBe(false);
  });

  it('x times a week (W-E14): the count in the today row, in its head (the pattern gives way on a narrow card, the count not)', () => {
    const face = routineFace([sec({ unit: 'week', timesPerWeek: 3 })], [done('2026-10-27')], W44, TODAY);
    expect(face.today).toMatchObject({ kind: 'check', label: 'heute · 1/3 · 3× pro Woche', head: 'heute · 1/3', tail: '3× pro Woche' });
  });

  it('weekly on one day has no points (an ordinary card)', () => {
    expect(routineFace([sec({ unit: 'week', weekdays: [5] })], [], W44, TODAY).points).toBe(false);
    expect(weekHasPoints([sec({ unit: 'week', weekdays: [5] })], W44)).toBe(false);
    expect(weekHasPoints([sec()], W44)).toBe(true);
    expect(weekHasPoints([sec({ kind: 'event' })], W44)).toBe(false);
  });

  it('only due days up to today react to a click (W2 requirement 3)', () => {
    const face = routineFace([sec()], [done('2026-10-26')], W44, TODAY);
    expect(face.dots.map((d) => dotToggles(d, TODAY))).toEqual([true, true, true, true, true, false, false]);
  });

  it('patternLabel: the wording of the pattern', () => {
    expect(patternLabel({ unit: 'day', every: 1 })).toBe('täglich');
    expect(patternLabel({ unit: 'day', every: 3 })).toBe('alle 3 Tage');
    expect(patternLabel({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] })).toBe('jeden Werktag');
    expect(patternLabel({ unit: 'week', every: 2, weekdays: [1, 3] })).toBe('alle 2 Wochen · Mo, Mi');
    expect(patternLabel({ unit: 'week', every: 1, timesPerWeek: 2 })).toBe('2× pro Woche');
    expect(patternLabel({ unit: 'week', every: 1 })).toBe('jede Woche');
    expect(patternLabel({ unit: 'month', every: 1 })).toBe('monatlich');
  });
});

describe('routineSigns (W-E4, W-E5): flame from 2, goal', () => {
  const stats = (days: RecurrenceDay[], s = sec({ counts: true })) => seriesStats([s], days, [], TODAY);
  it('no flame below 2, a flame with the streak from 2, nothing without „Als Routine zählen“', () => {
    const s = sec({ counts: true });
    expect(routineSigns(stats([done('2026-10-29')]), s).streak).toBeUndefined();
    expect(routineSigns(stats([done('2026-10-28'), done('2026-10-29')]), s).streak).toBe(2);
    expect(routineSigns(stats([done('2026-10-28'), done('2026-10-29')]), sec()).streak).toBeUndefined();
  });
  it('the goal „done/target“', () => {
    const s = sec({ counts: true, goal: { target: 30, since: '2026-10-19', atGoal: 'continue' } });
    expect(routineSigns(stats([done('2026-10-28'), done('2026-10-29')], s), s).goal).toEqual({ done: 2, target: 30, reached: false, expired: false });
  });
});

describe('toggleDay (W2 requirement 1): one day entry, the mirror in the same action', () => {
  const series = (days: RecurrenceDay[] = [], sections = [sec()]) => ({ seriesId: 's1', sections, days });

  it('checks today: a new entry `<seriesId>~<date>`, no mirror while the week is open', () => {
    const t = toggleDay(series(), [weekItem(W44)], TODAY, TODAY, T);
    expect(t?.entry).toEqual({ id: 's1~2026-10-30', before: null, after: { id: 's1~2026-10-30', seriesId: 's1', key: TODAY, doneAt: T, updatedAt: T } });
    expect(t?.done).toBe(true);
    expect(t?.mirror).toBeUndefined();
  });

  it('unchecks: the entry stays, its doneAt goes (G2 no. 2)', () => {
    const t = toggleDay(series([done(TODAY, T - 5)]), [], TODAY, TODAY, T);
    expect(t?.done).toBe(false);
    expect(t?.entry.after).toEqual({ id: 's1~2026-10-30', seriesId: 's1', key: TODAY, updatedAt: T });
    expect(t?.entry.before?.doneAt).toBe(T - 5);
  });

  it('backfills a past day; future days and days not due take no check', () => {
    expect(toggleDay(series(), [], '2026-10-27', TODAY, T)?.key).toBe('2026-10-27');
    expect(toggleDay(series(), [], '2026-10-31', TODAY, T)).toBeUndefined();
    expect(toggleDay(series([], [sec({ unit: 'week', weekdays: [1, 3] })]), [], '2026-10-27', TODAY, T)).toBeUndefined();
    expect(toggleDay(series([], [sec({ unit: 'week', weekdays: [5] })]), [], TODAY, TODAY, T)).toBeUndefined();
    expect(toggleDay(series([], [sec({ kind: 'event' })]), [], TODAY, TODAY, T)).toBeUndefined();
  });

  it('the last open day of a week sets the mirror (W-E2), taking one back clears it', () => {
    const six = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24'].map((d) => done(d, T - 10));
    const t = toggleDay(series(six), [weekItem(W43)], '2026-10-25', TODAY, T);
    expect(t?.mirror).toEqual({ itemId: 's1~2026-W43', before: { doneAt: undefined, updatedAt: T }, after: { doneAt: T, updatedAt: T } });
    const all = [...six, done('2026-10-25', T)];
    const back = toggleDay(series(all), [weekItem(W43, { doneAt: T })], '2026-10-21', TODAY, T + 1);
    expect(back?.mirror).toEqual({ itemId: 's1~2026-W43', before: { doneAt: T, updatedAt: T }, after: { doneAt: undefined, updatedAt: T + 1 } });
  });

  it('a toggle and its mirror agree with weekPlan: nothing left to mirror afterwards', () => {
    const six = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24'].map((d) => done(d, T - 10));
    const t = toggleDay(series(six), [weekItem(W43)], '2026-10-25', TODAY, T)!;
    const item = { ...weekItem(W43), doneAt: t.mirror?.after.doneAt, updatedAt: T };
    const plan = planAll([series([...six, t.entry.after])], [item, weekItem(W44)], TODAY, { now: T });
    expect(plan.itemPatches.filter((p) => 'doneAt' in p.after)).toEqual([]);
    expect(weekView([sec()], [...six, t.entry.after], [item], W43, TODAY).weekDone).toBe(true);
  });
});

describe('routineCard (W2 requirement 5): one height for layout, card and ghost', () => {
  it('rows: points in every week, the today row only in the current one; no points – none', () => {
    expect(routineShapeOf([sec()], W44, W44)?.rows).toBe(2);
    expect(routineShapeOf([sec()], W43, W44)?.rows).toBe(1);
    expect(routineShapeOf([sec({ unit: 'week', weekdays: [5] })], W44, W44)?.rows).toBe(0);
    expect(routineShapeOf(undefined, W44, W44)).toBeUndefined();
  });

  it('extra height: points row and today row with their gaps, per density', () => {
    for (const density of ['compact', 'comfortable'] as const) {
      const g = ROUTINE_ROW_GAP[density];
      expect(routineExtraHeight(1, density)).toBe(g.dots + ROUTINE_DOTS_H);
      expect(routineExtraHeight(2, density)).toBe(g.dots + ROUTINE_DOTS_H + g.today + ROUTINE_TODAY_H);
      expect(routineExtraHeight(0, density)).toBe(0);
      // a one-line routine card: title, padding and the rows – never under the least height
      const m = DENSITY[density];
      expect(cardHeight(1, false, density, routineExtraHeight(2, density))).toBe(m.titleLineHeight + 2 * m.cardPaddingVertical + routineExtraHeight(2, density));
    }
    expect(cardHeight(1, false, 'compact', 0)).toBe(cardHeight(1, false, 'compact'));
  });

  it('the signs take a fixed reserve from the rule, never from the numbers shown – with points in the today row, not the title', () => {
    const plain = routineShape({ points: true, current: true, counts: false });
    expect(plain.signsExtra).toBe(0);
    expect(plain.rowSigns).toBe(0);
    expect(routineTitleWidth(240, plain)).toBe(cardTextWidth(240));
    // R13-W2-B4: flame and goal of a routine with points stand in the today row – its title wraps like every card's
    const live = routineShape({ points: true, current: true, counts: true, goalTarget: 30 });
    expect(live.signsExtra).toBe(0);
    expect(routineTitleWidth(150, live)).toBe(cardTextWidth(150));
    expect(live.rowSigns).toBe(flameWidth() + ROUTINE_SIGN_GAP + goalWidth(5) + ROUTINE_SIGN_GAP);
    // another week: Repeat only (the streak is live in the current week)
    expect(routineShape({ points: true, current: false, counts: true, goalTarget: 30 })).toMatchObject({ signsExtra: 0, rowSigns: 0, live: false });
    // without points the circle keeps its place: Repeat gets a place of its own left of it – and nothing else (R13-W2-B6)
    expect(routineShape({ points: false, current: false, counts: false }).signsExtra).toBe(ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP);
  });

  it('R13-W2-B6: without points flame and goal stand in the meta line – the title keeps only the reserve of Repeat', () => {
    const repeatOnly = ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP;
    const plain = routineShape({ points: false, current: true, counts: false, pattern: 'jede Woche' });
    const counted = routineShape({ points: false, current: true, counts: true, pattern: 'jede Woche' });
    const goal = routineShape({ points: false, current: true, counts: true, goalTarget: 100, pattern: 'jede Woche' });
    // the title wraps alike with and without counting and goal: never the flame's or the goal's reserve beside it
    for (const s of [plain, counted, goal]) expect(s.signsExtra).toBe(repeatOnly);
    expect(routineTitleWidth(226, goal)).toBe(routineTitleWidth(226, plain));
    expect(routineTitleWidth(162, goal)).toBe(cardTextWidth(162) - repeatOnly);
    // the meta line carries them (the card has one by the rule; the pattern stands in it without a date); no extra rows
    expect(plain).toMatchObject({ metaSigns: false, rows: 0, rowSigns: 0 });
    expect(plain.pattern).toBeUndefined();
    expect(counted).toMatchObject({ metaSigns: true, rows: 0, pattern: 'jede Woche', rowSigns: flameWidth() + ROUTINE_SIGN_GAP });
    expect(goal.rowSigns).toBe(flameWidth() + ROUTINE_SIGN_GAP + goalWidth(7) + ROUTINE_SIGN_GAP);
    expect(routineMetaLine(goal)).toBe(true);
    // another week: Repeat only, no meta line of its own
    expect(routineShape({ points: false, current: false, counts: true, goalTarget: 12, pattern: 'jede Woche' })).toMatchObject({ metaSigns: false, rowSigns: 0, live: false });
    // with points never (the today row carries them)
    expect(routineShape({ points: true, current: true, counts: true, goalTarget: 12 }).metaSigns).toBe(false);
    // from the rule: weekly on Friday with counts and a goal, and without a day
    const friday = routineShapeOf([sec({ unit: 'week', weekdays: [5], counts: true, goal: { target: 12, since: '2026-10-19', atGoal: 'continue' } })], W44, W44);
    expect(friday).toMatchObject({ points: false, metaSigns: true, pattern: 'Fr', signsExtra: repeatOnly, goalChars: 5 });
    const anyDay = routineShapeOf([sec({ unit: 'week', counts: true })], W44, W44);
    expect(anyDay).toMatchObject({ points: false, metaSigns: true, pattern: 'jede Woche' });
    expect(routineShapeOf([sec({ unit: 'week', counts: true })], W43, W44)).toMatchObject({ metaSigns: false });
    expect(routineShapeOf([sec({ counts: true })], W44, W44)).toMatchObject({ points: true, metaSigns: false });
  });

  it('the board layout gives a counting card without points its meta line by the rule (no date, no documents)', () => {
    const base = { viewportWidth: 1440, viewportHeight: 900, inspectorWidth: 0, density: 'compact' as const, settings: { stdColumnWidth: 260, maxSubColumns: 2 as const, columnFill: 1 }, columns: [{ id: 'c1' }] };
    const shape = routineShape({ points: false, current: true, counts: true, pattern: 'jede Woche' });
    const layout = computeBoardLayout({ ...base, weeks: [{ week: W44, cells: { c1: [{ id: 'a', titleLines: 1, hasMeta: routineMetaLine(shape), extra: routineExtraHeight(shape.rows, 'compact') }] } }] });
    expect(layout.rows[0].cells[0].slots[0].height).toBe(cardHeight(1, true, 'compact'));
  });

  it('two shapes are the same only when they draw the same card (the selector keeps the old object)', () => {
    const a = routineShape({ points: true, current: false, counts: false });
    expect(sameRoutineShape(a, routineShape({ points: true, current: false, counts: false }))).toBe(true);
    // points and an appointment's days line have one row each – yet another card
    expect(sameRoutineShape(a, routineShape({ points: false, days: true, current: false, counts: false }))).toBe(false);
    const m = routineShape({ points: false, current: true, counts: true, pattern: 'jede Woche' });
    expect(sameRoutineShape(m, routineShape({ points: false, current: true, counts: true, pattern: 'alle 2 Wochen' }))).toBe(false);
    expect(sameRoutineShape(m, routineShape({ points: false, current: true, counts: true, pattern: 'jede Woche' }))).toBe(true);
  });

  it('an appointment series (W-E12): several days a week are one quiet line (one row), one day an ordinary appointment', () => {
    const twice = [sec({ kind: 'event', unit: 'week', weekdays: [2, 4], start: '18:00', end: '19:00' })];
    expect(routineShapeOf(twice, W44, W44)).toMatchObject({ points: false, days: true, rows: 1, live: false, flame: false });
    const face = routineFace(twice, [], W44, TODAY);
    expect(face).toMatchObject({ points: false, dots: [], days: 'Di 18:00 · Do 18:00' });
    expect(face.today).toBeUndefined();
    // moved within its week (W-E10, calendar): the line names where it lies now
    const moved: RecurrenceDay = { id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', movedDate: '2026-10-28', updatedAt: T };
    expect(routineFace(twice, [moved], W44, TODAY).days).toBe('Mi 18:00 · Do 18:00');
    // without a time only the days; one day a week: an ordinary appointment (no rows); r14-gf9 (N220): Friday is today – „heute“
    // as on the board (before: „Mo · Fr“), with a time „heute 18:00“ (in this list a day and its time stand together)
    expect(routineFace([sec({ kind: 'event', unit: 'week', weekdays: [1, 5] })], [], W44, TODAY).days).toBe('Mo · heute');
    expect(routineFace([sec({ kind: 'event', unit: 'week', weekdays: [4, 5], start: '18:00', end: '19:00' })], [], W44, '2026-10-29').days).toBe('heute 18:00 · morgen 18:00');
    expect(routineShapeOf([sec({ kind: 'event', unit: 'week', weekdays: [5] })], W44, W44)).toMatchObject({ rows: 0, days: false, points: false });
    expect(routineFace([sec({ kind: 'event', unit: 'week', weekdays: [5] })], [], W44, TODAY).days).toBeUndefined();
  });

  it('the board layout gives a routine card its rows: the landing places below it move by them', () => {
    // G-E4: one column of the standard width (columnFill 1 – it fills the board since 1.1-WN, two cards would stand side by side)
    const base = { viewportWidth: 1440, viewportHeight: 900, inspectorWidth: 0, density: 'comfortable' as const, settings: { stdColumnWidth: 260, maxSubColumns: 2 as const, columnFill: 1 }, columns: [{ id: 'c1' }] };
    const extra = routineExtraHeight(2, 'comfortable');
    const plain = computeBoardLayout({ ...base, weeks: [{ week: W44, cells: { c1: [{ id: 'a', titleLines: 2, hasMeta: false }, { id: 'b', titleLines: 1, hasMeta: false }] } }] });
    const routine = computeBoardLayout({ ...base, weeks: [{ week: W44, cells: { c1: [{ id: 'a', titleLines: 2, hasMeta: false, extra }, { id: 'b', titleLines: 1, hasMeta: false }] } }] });
    const [a0, b0] = plain.rows[0].cells[0].slots;
    const [a1, b1] = routine.rows[0].cells[0].slots;
    expect(a1.height - a0.height).toBe(extra);
    expect(b1.y - b0.y).toBe(extra);
    expect(routine.models[0].cells[0].heights[0]).toBe(a1.height);
  });
});

describe('seed: routines (W2 requirement 9)', () => {
  const columns = [{ id: 'col-1', name: 'A', colorKey: 'blue' as const, order: 0, createdAt: T, updatedAt: T }];
  it('deterministic daily routines with checks before today, none today or later', () => {
    const a = routineLoad(3, { seed: 42, now: T, columns, currentWeek: W44, today: TODAY });
    const b = routineLoad(3, { seed: 42, now: T, columns, currentWeek: W44, today: TODAY });
    expect(a).toEqual(b);
    expect(a.recurrences.map((r) => r.id)).toEqual(['rt-1', 'rt-2', 'rt-3']);
    expect(a.recurrences.every((r) => r.unit === 'day' && r.every === 1 && r.counts && r.from === '2026-10-05')).toBe(true);
    expect(a.recurrences[2].goal).toEqual({ target: 30, since: '2026-10-05', atGoal: 'continue' });
    expect(a.recurrenceDays.length).toBeGreaterThan(0);
    expect(a.recurrenceDays.every((d) => d.key < TODAY && d.id === `${d.seriesId}~${d.key}`)).toBe(true);
    expect(addDays('2026-10-05', 21)).toBe('2026-10-26');
  });
  it('buildSeed adds them only when asked; the item stream stays the same', () => {
    const plain = buildSeed({ ...DEFAULT_SEED, currentWeek: W44, now: T });
    const withRoutines = buildSeed({ ...DEFAULT_SEED, routines: 20, currentWeek: W44, now: T, today: TODAY });
    expect(plain.recurrences).toEqual([]);
    expect(withRoutines.recurrences).toHaveLength(20);
    expect(withRoutines.items).toEqual(plain.items);
  });
});

describe('edges (r13-w2): other patterns, x times a week, moved days, the signs’ places', () => {
  const series = (days: RecurrenceDay[] = [], sections = [sec()]) => ({ seriesId: 's1', sections, days });

  it('patternLabel for the rarer patterns; weekSection of a week without occurrences follows the governing section', () => {
    expect(patternLabel({ unit: 'week', every: 3 })).toBe('alle 3 Wochen');
    expect(patternLabel({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] })).toBe('täglich');
    expect(patternLabel({ unit: 'month', every: 2 })).toBe('alle 2 Monate');
    expect(patternLabel({ unit: 'year', every: 1 })).toBe('jährlich');
    expect(patternLabel({ unit: 'year', every: 2 })).toBe('alle 2 Jahre');
    // ended before W44: no occurrence there, the shape still follows the rule (an untouched week item would be removed by weekPlan)
    expect(routineShapeOf([sec({ until: '2026-10-21' })], W44, W44)?.points).toBe(true);
    expect(routineShapeOf([], W44, W44)).toBeUndefined();
  });

  it('a face without points, and the week of an ended routine: „diese Woche nichts mehr“', () => {
    expect(routineFace([sec({ unit: 'month', every: 1 })], [], W44, TODAY)).toMatchObject({ points: false, dots: [] });
    const ended = routineFace([sec({ until: '2026-10-28' })], [done('2026-10-26'), done('2026-10-27'), done('2026-10-28')], W44, TODAY);
    expect(ended.today).toEqual({ kind: 'note', label: 'Woche geschafft', head: 'Woche geschafft' });
    expect(routineFace([sec({ until: '2026-10-28' })], [], W44, TODAY).today).toEqual({ kind: 'note', label: 'diese Woche nichts mehr', head: 'diese Woche nichts mehr' });
  });

  it('x times a week: a check on any day of the week, the mirror from x checks', () => {
    const three = [sec({ unit: 'week', every: 1, timesPerWeek: 2 })];
    const first = toggleDay(series([], three), [weekItem(W44)], '2026-10-27', TODAY, T)!;
    expect(first.key).toBe('2026-10-27');
    expect(first.mirror).toBeUndefined();
    const second = toggleDay(series([first.entry.after], three), [weekItem(W44)], TODAY, TODAY, T + 1)!;
    expect(second.mirror?.after.doneAt).toBe(T + 1);
  });

  it('a day moved within its week is checked where it lies now; its old day takes no check', () => {
    const moved: RecurrenceDay = { id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', movedDate: '2026-10-29', updatedAt: T };
    const t = toggleDay(series([moved], [sec({ unit: 'week', weekdays: [2, 5] })]), [], '2026-10-29', TODAY, T)!;
    expect(t.key).toBe('2026-10-27');
    expect(t.entry.after).toMatchObject({ movedDate: '2026-10-29', doneAt: T });
    expect(toggleDay(series([moved], [sec({ unit: 'week', weekdays: [2, 5] })]), [], '2026-10-27', TODAY, T)).toBeUndefined();
  });

  it('signs: none for an appointment series; a reached goal and a passed one', () => {
    const stats = seriesStats([sec({ counts: true })], [done('2026-10-29')], [], TODAY);
    expect(routineSigns(stats, { counts: true, kind: 'event' })).toEqual({ key: '' });
    expect(routineSigns(undefined, { counts: true })).toEqual({ key: '' });
    const reached = { ...stats, goal: { done: 31, target: 30, reached: true, expired: false } };
    expect(routineSigns(reached, { counts: true }).goal).toEqual({ done: 30, target: 30, reached: true, expired: false });
    const passed = { ...stats, goal: { done: 18, target: 30, reached: false, expired: true } };
    expect(routineSigns(passed, { counts: true }).key).toContain('18/30x');
  });

  // r14-ks (E22, N236; L-78): the mobile web's 44-px grip is gone – one place in every input mode (before 46 there)
  it('the places of the signs and the today row’s text: one place in every input mode (no grip)', () => {
    expect(routineSignsRight()).toBe(17);
    expect(routineRowTextRight()).toBe(17 + 20 + 6);
    expect(routineTitleExtra(undefined)).toBe(0);
    expect(routineMetaLine(undefined)).toBe(false);
    expect(goalWidth(0)).toBe(0);
    expect(routineTitleWidth(240, undefined)).toBe(cardTextWidth(240));
  });
});

describe('r13-kh1 (KH1-E1): `Repeat` on the axis of its sign', () => {
  const noPoints = routineShape({ points: false, current: true, counts: false });
  const counted = routineShape({ points: false, current: true, counts: true, goalTarget: 12, pattern: 'jede Woche' });
  const points = routineShape({ points: true, current: true, counts: true });
  const other = routineShape({ points: true, current: false, counts: false });
  const series = routineShape({ points: false, days: true, current: true, counts: false });

  it('without points and in an appointment series: left of the circle (gap of a title), over the card’s full height (its middle)', () => {
    for (const s of [noPoints, counted, series]) {
      const p = repeatPlace(s, 'compact');
      expect(p.axis).toBe('mark');
      expect(p.top).toBe(0);
      expect(p.bottom).toBe(0);
      expect(p.right).toBe(routineSignsRight() + 20 + 6);
      expect(p.width).toBe(ROUTINE_SIGN_SIZE);
    }
  });

  it('with points: in the circle’s column (above the today row’s circle), on the head without the rows of the points', () => {
    for (const density of ['compact', 'comfortable'] as const) {
      const c = repeatPlace(points, density);
      expect(c).toEqual({ axis: 'head', top: 0, bottom: routineExtraHeight(2, density), right: 17, width: 20 });
      // the today row's circle stands in the same column (RoutineRows: right = circleRight)
      expect(c.right).toBe(routineSignsRight());
      // r14-ks (L-78): another week's card in the same column – in the mobile web too (before 46, beside the grip)
      const d = repeatPlace(other, density);
      expect(d).toEqual({ axis: 'head', top: 0, bottom: routineExtraHeight(1, density), right: 17, width: 20 });
      // the head's middle of a one-line card is the title line's middle (padding + half a line)
      const h = cardHeight(1, false, density, routineExtraHeight(2, density));
      expect((h - c.bottom) / 2).toBe(DENSITY[density].cardPaddingVertical + DENSITY[density].titleLineHeight / 2);
    }
  });

  it('the meta line keeps the reserve only beside exactly one title line, in both densities; the title’s width never changes', () => {
    for (const density of ['compact', 'comfortable'] as const) {
      expect(repeatReserves({ shape: noPoints, density, titleLines: 1, meta: true, noteLine: false }).meta).toBe(true);
      expect(repeatReserves({ shape: noPoints, density, titleLines: 2, meta: true, noteLine: false }).meta).toBe(false);
      expect(repeatReserves({ shape: noPoints, density, titleLines: 4, meta: true, noteLine: false }).meta).toBe(false);
      expect(repeatReserves({ shape: noPoints, density, titleLines: 1, meta: false, noteLine: false }).meta).toBe(false);
      // with the note's line: that one touches, the meta line below it does not
      expect(repeatReserves({ shape: noPoints, density, titleLines: 1, meta: true, noteLine: true })).toEqual({ note: true, meta: false, days: false });
      // two title lines with both lines: the middle sinks to the note's line; three: on the title
      expect(repeatReserves({ shape: noPoints, density, titleLines: 2, meta: true, noteLine: true })).toEqual({ note: true, meta: false, days: false });
      expect(repeatReserves({ shape: noPoints, density, titleLines: 3, meta: true, noteLine: true })).toEqual({ note: false, meta: false, days: false });
      // with points no line keeps it (the circle's column is the body's reserve already)
      expect(repeatReserves({ shape: points, density, titleLines: 1, meta: true, noteLine: false })).toEqual({ note: false, meta: false, days: false });
      expect(repeatReserves({ shape: undefined, density, titleLines: 1, meta: true, noteLine: false }).meta).toBe(false);
      // an appointment series: the days' line always
      expect(repeatReserves({ shape: series, density, titleLines: 1, meta: false, noteLine: false }).days).toBe(true);
    }
    expect(routineTitleExtra(noPoints)).toBe(ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP);
  });
});
