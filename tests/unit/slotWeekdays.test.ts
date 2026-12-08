// The kind „Wochentage“ and „Eigene“ (r13-u7, U7 requirements 1–4 and 6; FT §2.1, §2.2): old columns need no rebuild
// (slotModeOf), the compartments of „Wochentage“ (daySlot, weekdaySlotsFor, the frame's name „Mi 28.“), a name in „Eigene“ binds
// no day (plainSlot), the drop patches (a day = its date in the row's week, „Allgemein“ takes date and time, another week keeps the
// weekday, a calendar move or a column change follows the date), switching a day off, changing the kind (dates and times stay,
// one undo entry), and routines (a daily one without a date stands in „Allgemein“, one with a fixed day in its day's compartment).
// Dates: 2026-10-26 is a Monday (2026-W44), 2026-10-28 a Wednesday.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch, beforeOf, moveToCell } from '../../src/core/domain/moveRules';
import {
  ALL_WEEKDAYS,
  cellSections,
  daySlot,
  droppedItem,
  effectiveSlotId,
  makeSlot,
  planSlotKind,
  plainSlot,
  renamedSlots,
  slotChangePatches,
  slotDateIn,
  slotDropLabel,
  slotDropPatch,
  slotFrameLabel,
  slotKindPatches,
  slotModeOf,
  slotShownLabel,
  slotsForKind,
  slotWeekdays,
  storedSlotMode,
  templateDays,
  weekdaySlotsFor,
  withCanonicalSlots,
} from '../../src/core/domain/slots';
import type { Column, ColumnSlot, Item, Recurrence } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { type SeriesItem, weekItemId } from '../../src/core/recurrence/ids';
import { planAll } from '../../src/core/recurrence/weekPlan';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const T = Date.UTC(2026, 9, 28, 8, 0, 0);
const W44 = '2026-W44';
const W45 = '2026-W45';
const D44 = weekDays(W44); // Mo 2026-10-26 … So 2026-11-01
const MON = D44[0];
const WED = D44[2];
const SAT = D44[5];

const MO = daySlot('mo', 1);
const MI = daySlot('mi', 3);
const FR = daySlot('fr', 5);
/** A column of the kind „Wochentage“ with Mo, Mi, Fr. */
const WEEKDAYS: Pick<Column, 'id' | 'slots' | 'slotMode'> = { id: 'c1', slots: [MO, MI, FR], slotMode: 'weekdays' };

const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: W44, sortKey: 'a0', createdAt: T, updatedAt: T, ...over });

describe('old columns (Altbestand) need no rebuild', () => {
  it('compartments all on days read as „Wochentage“, mixed ones stay „Eigene“ with their bindings', () => {
    const old: Pick<Column, 'slots'> = { slots: [makeSlot('a', 'Montag'), makeSlot('b', 'Mi')] };
    expect(slotModeOf(old)).toBe('weekdays');
    // the kind names them anew without touching the stored names
    expect(old.slots?.map((s) => slotShownLabel(s, 'weekdays'))).toEqual(['Mo', 'Mi']);
    expect(old.slots?.map((s) => s.label)).toEqual(['Montag', 'Mi']);
    expect(slotFrameLabel(old.slots![0], 'weekdays', W44)).toBe('Mo 26.');
    const mixed = { slots: [makeSlot('a', 'Mo'), makeSlot('n', 'Notizen')] };
    expect(slotModeOf(mixed)).toBe('free');
    // the old binding still works in „Eigene“: a Monday card stands in „Mo“ by its date
    expect(effectiveSlotId(item('x', { date: MON }), mixed)).toBe('a');
    expect(slotFrameLabel(mixed.slots[0], 'free', W44)).toBe('Mo');
  });
});

describe('„Eigene“: a name binds no day (U7 requirement 4)', () => {
  it('a new compartment „Mo“ binds nothing; a dated Monday card does not move in by itself', () => {
    const plain = plainSlot('p', ' Mo ');
    expect(plain).toEqual({ id: 'p', label: 'Mo' });
    const col = { slots: [plain] };
    expect(slotModeOf(col)).toBe('free');
    expect(effectiveSlotId(item('x', { date: MON }), col)).toBeUndefined();
    // dropped into it the date stays as it is (no day to set)
    expect(slotDropPatch(item('x', { date: WED }), col, 'p')).toEqual({ slotId: 'p' });
  });

  it('renaming an old bound compartment unbinds it; its cards stay in it with their dates', () => {
    const old: Pick<Column, 'id' | 'slots' | 'slotMode'> = { id: 'c1', slots: [makeSlot('a', 'Mo'), plainSlot('n', 'Notizen')] };
    const mon = item('m', { date: MON });
    const next = renamedSlots(old.slots!, 'a', 'Dienstag', false);
    expect(next[0]).toEqual({ id: 'a', label: 'Dienstag' });
    const patches = slotChangePatches([mon], old, next);
    expect(patches).toEqual([{ itemId: 'm', before: { slotId: undefined }, after: { slotId: 'a' } }]);
    expect(effectiveSlotId(applyPatch(mon, patches[0].after), { slots: next })).toBe('a');
  });
});

describe('the compartments of „Wochentage“ (U7 requirement 2)', () => {
  it('one per day in fixed order Mo–So, named by the day; a day keeps its id, a new one takes a new id', () => {
    let k = 0;
    const ids = () => `n${k++}`;
    const next = weekdaySlotsFor([FR, MO], [5, 2, 1], ids);
    expect(next).toEqual([{ id: 'mo', label: 'Mo', weekday: 1 }, { id: 'n0', label: 'Di', weekday: 2 }, { id: 'fr', label: 'Fr', weekday: 5 }]);
    expect(slotWeekdays(next)).toEqual([1, 2, 5]);
    expect(weekdaySlotsFor(next, templateDays('week'), ids).map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
    expect(templateDays('workweek')).toEqual([1, 2, 3, 4, 5]);
    expect(ALL_WEEKDAYS).toHaveLength(7);
    // an old name „Montag“ becomes „Mo“ when the column is edited
    expect(weekdaySlotsFor([makeSlot('a', 'Montag')], [1], ids)).toEqual([{ id: 'a', label: 'Mo', weekday: 1 }]);
  });

  it('the frame shows the row\'s date („Mi 28.“), the widest form without a week; the day\'s date marks today', () => {
    expect(slotFrameLabel(MI, 'weekdays', W44)).toBe('Mi 28.');
    expect(slotFrameLabel(MO, 'weekdays', W45)).toBe('Mo 2.');
    expect(slotFrameLabel(MI, 'weekdays')).toBe('Mi 00.');
    expect(slotDateIn(MI, 'weekdays', W44)).toBe(WED);
    expect(slotDateIn(MI, 'free', W44)).toBeUndefined();
    expect(slotDateIn(plainSlot('p', 'Notizen'), 'weekdays', W44)).toBeUndefined();
  });

  it('a column without compartments carries no kind; „Eigene“ is the absent field', () => {
    expect(storedSlotMode('weekdays', [])).toBeUndefined();
    expect(storedSlotMode('weekdays', [MO])).toBe('weekdays');
    expect(storedSlotMode('free', [plainSlot('p', 'A')])).toBeUndefined();
    expect(storedSlotMode(undefined, [MO])).toBeUndefined();
  });
});

describe('dragging and the date in „Wochentage“ (U7 requirement 3)', () => {
  it('into a day = that day of the row\'s week; time range and clock time stay', () => {
    const card = item('x', { date: MON, start: '09:00', end: '10:00' });
    const patch = slotDropPatch(card, WEEKDAYS, 'mi');
    expect(patch).toEqual({ date: WED });
    expect(effectiveSlotId(applyPatch(card, patch), WEEKDAYS)).toBe('mi');
    const undated = item('u');
    expect(slotDropPatch(undated, WEEKDAYS, 'fr')).toEqual({ date: D44[4] });
  });

  it('into „Allgemein“ = date, time range and clock time go, with the toast', () => {
    const card = item('x', { date: WED, timeRangeId: 'tr1' });
    const patch = slotDropPatch(card, WEEKDAYS, null);
    expect(patch).toEqual({ date: undefined, timeRangeId: undefined });
    expect(slotDropLabel(card, WEEKDAYS, patch)).toBe('Aus Fach „Mi“ genommen · Datum entfernt');
    // R13-U7-B2: an old long name („Mittwoch“) is named as the board shows it
    const old = { slots: [{ id: 'mi', label: 'Mittwoch', weekday: 3 as const }], slotMode: 'weekdays' as const };
    expect(slotDropLabel(card, old, patch)).toBe('Aus Fach „Mi“ genommen · Datum entfernt');
    expect(effectiveSlotId(applyPatch(card, patch), WEEKDAYS)).toBeUndefined();
    // a day without a compartment (Sa) stands in „Allgemein“ already and keeps its date there
    const sat = item('s', { date: SAT });
    expect(effectiveSlotId(sat, WEEKDAYS)).toBeUndefined();
    expect(slotDropPatch(sat, WEEKDAYS, null)).toEqual({});
  });

  it('into another week = the same weekday, the same compartment', () => {
    const card = item('x', { date: WED });
    const moved = droppedItem(card, W45, 'c1', WEEKDAYS, 'mi');
    expect(moved.week).toBe(W45);
    expect(moved.date).toBe(addDays(WED, 7));
    expect(effectiveSlotId(moved, WEEKDAYS)).toBe('mi');
  });

  it('in the calendar to another day = that day\'s compartment; without one „Allgemein“ with the day', () => {
    const card = item('x', { date: MON });
    const items = { x: card };
    const toWed = withCanonicalSlots(items, [{ itemId: 'x', before: { date: MON }, after: { date: WED } }], () => WEEKDAYS);
    expect(effectiveSlotId(applyPatch(card, toWed[0].after), WEEKDAYS)).toBe('mi');
    const toSat = withCanonicalSlots(items, [{ itemId: 'x', before: { date: MON }, after: { date: SAT } }], () => WEEKDAYS);
    const atSat = applyPatch(card, toSat[0].after);
    expect(effectiveSlotId(atSat, WEEKDAYS)).toBeUndefined();
    expect(atSat.date).toBe(SAT);
  });

  it('another column = the compartment from the date (Alt+1…7 sets the day and with it the compartment)', () => {
    const other = item('x', { columnId: 'c2', date: D44[4], slotId: 'elsewhere' });
    const move = moveToCell(other, W44, 'c1', 'a5');
    const patches = withCanonicalSlots({ x: other }, [{ itemId: 'x', before: beforeOf(other, move), after: move }], (cid) => (cid === 'c1' ? WEEKDAYS : undefined));
    const after = applyPatch(other, patches[0].after);
    expect(after.slotId).toBeUndefined();
    expect(effectiveSlotId(after, WEEKDAYS)).toBe('fr');
    // the weekday key: a day set on a card is its compartment, nothing else stored
    const day = withCanonicalSlots({ x: item('x') }, [{ itemId: 'x', before: { date: undefined }, after: { date: WED } }], () => WEEKDAYS);
    expect(day[0].after).toEqual({ date: WED });
    expect(effectiveSlotId(applyPatch(item('x'), day[0].after), WEEKDAYS)).toBe('mi');
  });

  it('a section follows the date in the cell, nothing is stored twice', () => {
    const cards = [item('a', { date: WED, sortKey: 'a1' }), item('b', { sortKey: 'a2' }), item('c', { date: MON, sortKey: 'a3' }), item('d', { date: SAT, sortKey: 'a4' })];
    const { ordered, counts } = cellSections(cards, WEEKDAYS);
    expect(counts).toEqual([1, 1, 0, 2]);
    expect(ordered.map((i) => i.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(cards.every((c) => c.slotId === undefined)).toBe(true);
  });
});

describe('switching a day off (U7 requirement 3)', () => {
  it('its cards come to the top of „Allgemein“ in their order; the date stays', () => {
    const cards = [item('w1', { date: WED, sortKey: 'a1' }), item('w2', { date: WED, sortKey: 'a2' }), item('g', { sortKey: 'a0' })];
    const next = weekdaySlotsFor(WEEKDAYS.slots!, [1, 5], () => 'x');
    const patches = slotChangePatches(cards, WEEKDAYS, next, 'weekdays');
    const after = cards.map((c) => applyPatch(c, patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => c.date)).toEqual([WED, WED, undefined]);
    const source = { slots: next, slotMode: 'weekdays' as const };
    expect(after.map((c) => effectiveSlotId(c, source))).toEqual([undefined, undefined, undefined]);
    // at the top of „Allgemein“, in their order, before the card that was there
    expect(cellSections(after, source).ordered.map((c) => c.id)).toEqual(['w1', 'w2', 'g']);
  });
});

describe('changing the kind (U7 requirement 1): dates and times stay', () => {
  it('„Wochentage“ → „Eigene“: the compartments keep their names, bind no day; every card stays where it is', () => {
    const cards = [item('w', { date: WED, start: '08:00', end: '09:00' }), item('s', { date: SAT }), item('u')];
    const plan = planSlotKind(cards, WEEKDAYS, 'free');
    expect(plan.slots).toEqual([plainSlot('mo', 'Mo'), plainSlot('mi', 'Mi'), plainSlot('fr', 'Fr')]);
    expect(plan.slotMode).toBeUndefined();
    expect(plan).toMatchObject({ toGeneral: 0, toOther: 0, dropped: [] });
    const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => c.date)).toEqual([WED, SAT, undefined]);
    expect(after[0].start).toBe('08:00');
    const source = { slots: plan.slots };
    expect(after.map((c) => effectiveSlotId(c, source))).toEqual(['mi', undefined, undefined]);
  });

  it('„Eigene“ → „Wochentage“: compartments that name a day stay, the others go; cards stand by their date', () => {
    const own: Pick<Column, 'id' | 'slots' | 'slotMode'> = { id: 'c1', slots: [plainSlot('hoch', 'Hoch'), plainSlot('mo', 'Mo'), plainSlot('mi', 'Mittwoch')] };
    const cards = [
      item('h1', { slotId: 'hoch', date: WED, sortKey: 'a1' }), // in „Hoch“, dated Wednesday → into „Mi“
      item('h2', { slotId: 'hoch', sortKey: 'a2' }), // in „Hoch“ without date → „Allgemein“
      item('m1', { slotId: 'mo', date: MON, sortKey: 'a3' }), // in „Mo“ on Monday → stays
      item('m2', { slotId: 'mo', date: SAT, sortKey: 'a4' }), // in „Mo“, but dated Saturday → „Allgemein“, the date stays
    ];
    const plan = planSlotKind(cards, own, 'weekdays');
    expect(plan.slots).toEqual([daySlot('mo', 1), daySlot('mi', 3)]);
    expect(plan.slotMode).toBe('weekdays');
    expect(plan.dropped.map((s) => s.label)).toEqual(['Hoch']);
    expect(plan).toMatchObject({ toGeneral: 2, toOther: 1 });
    const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => c.date)).toEqual([WED, undefined, MON, SAT]);
    const source = { slots: plan.slots, slotMode: plan.slotMode };
    expect(after.map((c) => effectiveSlotId(c, source))).toEqual(['mi', undefined, 'mo', undefined]);
    // nothing stored twice: the day compartments come from the date
    expect(after.map((c) => c.slotId)).toEqual([undefined, undefined, undefined, undefined]);
    // the cards that leave stand at the top of „Allgemein“ in their board order
    expect(cellSections(after, source).ordered.map((c) => c.id)).toEqual(['m1', 'h1', 'h2', 'm2']);
    expect(slotKindPatches(cards, own, source)).toEqual(plan.patches);
  });

  it('a kind without a day named keeps no compartment („Eigene“ → „Wochentage“ with „Hoch“, „Tief“)', () => {
    expect(slotsForKind([plainSlot('a', 'Hoch'), plainSlot('b', 'Tief')], 'weekdays')).toEqual([]);
    // two names of the same day: the first keeps it
    expect(slotsForKind([plainSlot('a', 'Mo'), plainSlot('b', 'Montag')], 'weekdays')).toEqual([daySlot('a', 1)]);
  });

  it('r13-g2 (G2-E2): no day comes along → „Wochentage“ begin with Mo–Fr (new ids); the counts say where every card goes', () => {
    const own: Pick<Column, 'id' | 'slots' | 'slotMode'> = { id: 'c1', slots: [plainSlot('uni', 'Uni'), plainSlot('arbeit', 'Arbeit')] };
    const cards = [
      item('u', { slotId: 'uni', sortKey: 'a1' }), // „Uni“, undated → „Allgemein“
      item('w', { slotId: 'arbeit', date: WED, start: '09:00', end: '10:00', sortKey: 'a2' }), // „Arbeit“ on Wednesday → „Mi“
      item('t', { date: D44[3], sortKey: 'a3' }), // „Allgemein“ on Thursday → „Do“
      item('s', { date: SAT, sortKey: 'a4' }), // „Allgemein“ on Saturday → stays (no „Sa“)
      item('g', { sortKey: 'a5' }), // „Allgemein“ → stays
    ];
    let n = 0;
    const plan = planSlotKind(cards, own, 'weekdays', undefined, () => `day-${++n}`);
    expect(plan.slots).toEqual([daySlot('day-1', 1), daySlot('day-2', 2), daySlot('day-3', 3), daySlot('day-4', 4), daySlot('day-5', 5)]);
    expect(plan.slots).toEqual(weekdaySlotsFor([], templateDays('workweek'), (() => { let k = 0; return () => `day-${++k}`; })()));
    expect(plan).toMatchObject({ slotMode: 'weekdays', fresh: true, cards: 5, toGeneral: 1, toOther: 2 });
    expect(plan.dropped.map((s) => s.label)).toEqual(['Uni', 'Arbeit']);
    const source = { slots: plan.slots, slotMode: plan.slotMode };
    const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => effectiveSlotId(c, source))).toEqual([undefined, 'day-3', 'day-4', undefined, undefined]);
    // dates and times stay
    expect(after.map((c) => [c.date, c.start, c.end])).toEqual(cards.map((c) => [c.date, c.start, c.end]));
    // without an id source the core numbers its own (one per day, distinct)
    const own2 = planSlotKind([], own, 'weekdays');
    expect(new Set(own2.slots.map((s) => s.id)).size).toBe(5);
    // a day that comes along: no fresh days
    const withMo = planSlotKind([], { id: 'c1', slots: [plainSlot('uni', 'Uni'), plainSlot('mo', 'Mo')] }, 'weekdays');
    expect(withMo).toMatchObject({ fresh: false, slots: [daySlot('mo', 1)] });
    // to „Eigene“: never fresh, nothing dropped
    expect(planSlotKind(cards, WEEKDAYS, 'free')).toMatchObject({ fresh: false, dropped: [], cards: 5 });
  });
});

describe('routines in „Wochentage“ (U7 requirement 6; G3)', () => {
  const TODAY = WED;
  const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: MON, createdAt: T, updatedAt: T, ...over });
  const plan = (s: Recurrence) => planAll([{ seriesId: 's1', sections: [s], days: [] }], [], TODAY, { now: T, slotsOf: () => WEEKDAYS });
  const weekItem = (s: Recurrence): SeriesItem => plan(s).items.find((i) => i.id === weekItemId('s1', W44))!;

  it('the week item of a daily routine has no date and stands with the cards without a compartment', () => {
    const daily = weekItem(sec());
    expect(daily.date).toBeUndefined();
    expect(effectiveSlotId(daily, WEEKDAYS)).toBeUndefined();
    // also when the routine came from a card in „Mi“
    const fromMi = weekItem(sec({ slotId: 'mi' }));
    expect(fromMi.slotId).toBeUndefined();
    expect(effectiveSlotId(fromMi, WEEKDAYS)).toBeUndefined();
  });

  it('a routine on a fixed day stands in its day\'s compartment, in every week', () => {
    const s = sec({ unit: 'week', weekdays: [3] });
    const items = plan(s).items;
    expect(items.length).toBeGreaterThan(1);
    for (const it of items) expect(effectiveSlotId(it, WEEKDAYS)).toBe('mi');
    expect(items.every((it) => it.slotId === undefined)).toBe(true);
    // on a day without a compartment (Sa): „Allgemein“, with its day
    const sat = weekItem(sec({ unit: 'week', weekdays: [6] }));
    expect(sat.date).toBe(SAT);
    expect(effectiveSlotId(sat, WEEKDAYS)).toBeUndefined();
  });
});

describe('appStore.setColumnSlots with the kind (U7 requirement 1)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  const column = (id: string) => state().columns.find((c) => c.id === id)!;
  const storedColumn = async (id: string) => (await getRepository().loadMeta()).columns.find((c: Column) => c.id === id)!;

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 9, 28, 12, 0, 0));
    setRepositoryForTests(createRepository(createDb(`slot-weekdays-${n++}`)));
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the first day stores the kind; the last day off takes it away; undo brings both back', async () => {
    const col = state().columns[0];
    const wed = await state().createItem({ title: 'Termin', columnId: col.id, week: W44, date: WED });
    expect(await state().setColumnSlots(col.id, [daySlot('mi', 3)], 'Mi dazu', 'weekdays')).toBe(true);
    expect(column(col.id).slotMode).toBe('weekdays');
    expect((await storedColumn(col.id)).slotMode).toBe('weekdays');
    // the dated card moved in by itself, nothing written to it
    expect(state().items[wed.id].slotId).toBeUndefined();
    expect(effectiveSlotId(state().items[wed.id], column(col.id))).toBe('mi');
    expect(await state().setColumnSlots(col.id, [], 'Mi entfernt', 'weekdays')).toBe(true);
    expect('slotMode' in column(col.id)).toBe(false);
    expect('slots' in column(col.id)).toBe(false);
    expect(state().items[wed.id].date).toBe(WED);
    await state().undo();
    expect(column(col.id)).toMatchObject({ slots: [daySlot('mi', 3)], slotMode: 'weekdays' });
    expect((await storedColumn(col.id)).slotMode).toBe('weekdays');
  });

  it('a change of the kind is one undo entry with its cards; dates stay', async () => {
    const col = state().columns[0];
    await state().setColumnSlots(col.id, [plainSlot('hoch', 'Hoch'), plainSlot('mo', 'Mo')], 'Fächer', 'free');
    expect(column(col.id).slotMode).toBeUndefined();
    const hi = await state().createItem({ title: 'Wichtig', columnId: col.id, week: W44, date: MON });
    // into „Hoch“ by hand (an explicit reference: „Mo“ binds no day in „Eigene“)
    await state().applyAction('Verschoben', [{ itemId: hi.id, before: { slotId: undefined }, after: { slotId: 'hoch' } }], false);
    expect(effectiveSlotId(state().items[hi.id], column(col.id))).toBe('hoch');
    const plan = planSlotKind(Object.values(state().items), column(col.id), 'weekdays');
    expect(plan).toMatchObject({ toGeneral: 0, toOther: 1 });
    expect(await state().setColumnSlots(col.id, plan.slots, 'Fächer: Wochentage', 'weekdays')).toBe(true);
    expect(column(col.id)).toMatchObject({ slots: [daySlot('mo', 1)], slotMode: 'weekdays' });
    expect(state().items[hi.id]).toMatchObject({ date: MON });
    expect(state().items[hi.id].slotId).toBeUndefined();
    expect(effectiveSlotId(state().items[hi.id], column(col.id))).toBe('mo');
    expect(state().toast).toMatchObject({ text: 'Fächer: Wochentage', canUndo: true });
    await state().undo();
    expect(column(col.id).slots).toEqual([plainSlot('hoch', 'Hoch'), plainSlot('mo', 'Mo')]);
    expect('slotMode' in column(col.id)).toBe(false);
    expect(state().items[hi.id]).toMatchObject({ slotId: 'hoch', date: MON });
    await state().redo();
    expect(column(col.id).slotMode).toBe('weekdays');
    expect(effectiveSlotId(state().items[hi.id], column(col.id))).toBe('mo');
  });

  it('r13-g2 (G2-E1): the start of a kind on a column without compartments is one undo entry; undo leaves neither compartments nor kind', async () => {
    const col = state().columns[0];
    const wed = await state().createItem({ title: 'Termin', columnId: col.id, week: W44, date: WED, start: '09:00', end: '10:00' });
    const plain = await state().createItem({ title: 'Ohne Tag', columnId: col.id, week: W44 });
    let k = 0;
    const days = weekdaySlotsFor([], templateDays('workweek'), () => `d${++k}`);
    expect(await state().setColumnSlots(col.id, days, 'Fächer: Wochentage', 'weekdays')).toBe(true);
    expect(column(col.id)).toMatchObject({ slots: days, slotMode: 'weekdays' });
    expect(effectiveSlotId(state().items[wed.id], column(col.id))).toBe('d3');
    expect(effectiveSlotId(state().items[plain.id], column(col.id))).toBeUndefined();
    expect(state().items[wed.id]).toMatchObject({ date: WED, start: '09:00', end: '10:00' });
    expect(state().toast).toMatchObject({ text: 'Fächer: Wochentage', canUndo: true });
    await state().undo();
    expect('slots' in column(col.id)).toBe(false);
    expect('slotMode' in column(col.id)).toBe(false);
    expect(state().items[wed.id]).toMatchObject({ date: WED, start: '09:00', end: '10:00' });
  });

  it('r13-g2 (G2-E2): own names → „Wochentage“ with Mo–Fr: the cards stand where the question said; undo restores compartments, kind and places', async () => {
    const col = state().columns[0];
    await state().setColumnSlots(col.id, [plainSlot('uni', 'Uni'), plainSlot('arbeit', 'Arbeit')], 'Fächer', 'free');
    const u = await state().createItem({ title: 'Uni-Kram', columnId: col.id, week: W44 });
    const w = await state().createItem({ title: 'Mittwoch', columnId: col.id, week: W44, date: WED, start: '08:00', end: '09:00' });
    await state().applyAction('In Fächer', [
      { itemId: u.id, before: { slotId: undefined }, after: { slotId: 'uni' } },
      { itemId: w.id, before: { slotId: undefined }, after: { slotId: 'arbeit' } },
    ], false);
    const before = column(col.id);
    let k = 0;
    const plan = planSlotKind(Object.values(state().items), before, 'weekdays', undefined, () => `g2-${++k}`);
    expect(plan).toMatchObject({ fresh: true, toGeneral: 1, toOther: 1 });
    expect(await state().setColumnSlots(col.id, plan.slots, 'Fächer: Wochentage', 'weekdays')).toBe(true);
    const now = column(col.id);
    expect(now).toMatchObject({ slots: plan.slots, slotMode: 'weekdays' });
    // where the question said: „Uni-Kram“ in „Allgemein“, the Wednesday card in „Mi“ – date and time stay
    expect(effectiveSlotId(state().items[u.id], now)).toBeUndefined();
    expect(effectiveSlotId(state().items[w.id], now)).toBe('g2-3');
    expect(state().items[w.id]).toMatchObject({ date: WED, start: '08:00', end: '09:00' });
    await state().undo();
    expect(column(col.id).slots).toEqual([plainSlot('uni', 'Uni'), plainSlot('arbeit', 'Arbeit')]);
    expect('slotMode' in column(col.id)).toBe(false);
    expect(effectiveSlotId(state().items[u.id], column(col.id))).toBe('uni');
    expect(effectiveSlotId(state().items[w.id], column(col.id))).toBe('arbeit');
  });

  it('refuses two compartments of one day in „Wochentage“', async () => {
    const col = state().columns[0];
    const twice: ColumnSlot[] = [daySlot('a', 1), daySlot('b', 1)];
    expect(await state().setColumnSlots(col.id, twice, 'x', 'weekdays')).toBe(false);
    expect(state().toast?.text).toContain('jedes Fach trägt einen eigenen Wochentag');
    expect('slots' in column(col.id)).toBe(false);
  });
});
