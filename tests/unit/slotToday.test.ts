// The kind „Heute“ in the core (r13-g18, G18-E1 to E3; Robin N083 V390 „hat ein fach dass heute hat aber als echten tag“, N085
// „ergibt nur in akuteller woche sinn“, N096 V414 „Nur in der aktuellen Woche sichtbar“, V415 „Bleibt in „Heute“ mit Hinweis“):
// the seven fixed cases over one week with today a Wednesday and the Monday (requirement 3), the drop, the creation, the names and
// the change of the kind with fixed cards (requirement 4 in numbers: slotRules.test.ts). Deterministic, no clock: `today` is data.

import { describe, expect, it } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import {
  canonicalSlotId,
  cardsInSlot,
  cellSections,
  cellSlotSource,
  droppedItem,
  effectiveSlotId,
  normalizeSlotPatch,
  planSlotKind,
  sectionOf,
  slotChangePatches,
  slotCreateFields,
  slotDropLabel,
  slotDropPatch,
  slotFrameLabel,
  type SlotColumn,
  slotListOf,
  slotShownLabel,
  slotsForKind,
  todayFrameLabel,
  todaySince,
  todaySlot,
  withCanonicalSlots,
} from '../../src/core/domain/slots';
import type { IsoDate, Item } from '../../src/core/domain/types';

const W45 = '2026-W45'; // Mo 2026-11-02 … So 2026-11-08
const W44 = '2026-W44'; // Mo 2026-10-26 … So 2026-11-01
const [MO, DI, MI, DO, FR] = weekDays(W45);
const FR44 = weekDays(W44)[4];
const T = 1_760_000_000_000;

const HEUTE = todaySlot('s-heute');
const column = (today?: IsoDate): SlotColumn & { id: string } => ({ id: 'c1', slots: [HEUTE], slotMode: 'today', ...(today === undefined ? {} : { today }) });
const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: W45, sortKey: 'a0', createdAt: T, updatedAt: T, ...extra });

describe('G18-E1: which cards stand in „Heute“ (today a Wednesday)', () => {
  const src = column(MI);

  it('1 · an open task of Monday stands in „Heute“, „seit Mo“', () => {
    const a = item('a', { date: MO });
    expect(effectiveSlotId(a, src)).toBe(HEUTE.id);
    expect(todaySince(a, MI)).toBe(1);
  });

  it('2 · a done task of Monday stands in „Allgemein“', () => {
    const a = item('a', { date: MO, doneAt: T });
    expect(effectiveSlotId(a, src)).toBeUndefined();
    expect(todaySince(a, MI)).toBeUndefined();
  });

  it('3 · an appointment of Monday stands in „Allgemein“', () => {
    const a = item('a', { date: MO, kind: 'event', start: '09:00', end: '10:00' });
    expect(effectiveSlotId(a, src)).toBeUndefined();
    expect(todaySince(a, MI)).toBeUndefined();
  });

  it('4 · today’s cards stand in „Heute“ – open, done or an appointment – without „seit“', () => {
    for (const extra of [{}, { doneAt: T }, { kind: 'event' as const, start: '14:00', end: '15:00' }]) {
      const a = item('a', { date: MI, ...extra });
      expect(effectiveSlotId(a, src)).toBe(HEUTE.id);
      expect(todaySince(a, MI)).toBeUndefined();
    }
  });

  it('5 · a task of Thursday stands in „Allgemein“ (and an undated one too)', () => {
    expect(effectiveSlotId(item('a', { date: DO }), src)).toBeUndefined();
    expect(effectiveSlotId(item('b', { date: FR }), src)).toBeUndefined();
    expect(effectiveSlotId(item('c'), src)).toBeUndefined();
  });

  it('6 · another week has no compartment: its cell has none, its cards stand in none', () => {
    expect(slotListOf(cellSlotSource(src, W44))).toEqual([]);
    expect(slotListOf(cellSlotSource(src, W45))).toEqual([HEUTE]);
    const old = item('a', { week: W44, date: weekDays(W44)[2] });
    expect(effectiveSlotId(old, src)).toBeUndefined();
    expect(todaySince(old, MI)).toBeUndefined();
    // a card whose week is not today's never counts, even with today's date (data out of step)
    expect(effectiveSlotId(item('b', { week: W44, date: MI }), src)).toBeUndefined();
    // the sections of the other week's cell: one, „Allgemein“
    expect(cellSections([old], cellSlotSource(src, W44)).counts).toEqual([1]);
  });

  it('7 · Monday (G18-E1a): an open task of last Friday stays in its week; „Heute“ holds only Monday', () => {
    const monday = column(MO);
    const friday = item('a', { week: W44, date: FR44 });
    expect(effectiveSlotId(friday, monday)).toBeUndefined();
    expect(slotListOf(cellSlotSource(monday, W44))).toEqual([]);
    expect(todaySince(friday, MO)).toBeUndefined();
    // the same card without its week (a caller that hands only the date): by the date alone, last week
    expect(effectiveSlotId({ date: FR44 }, monday)).toBeUndefined();
    expect(effectiveSlotId(item('b', { date: MO }), monday)).toBe(HEUTE.id);
    expect(effectiveSlotId(item('c', { date: DI }), monday)).toBeUndefined();
  });
});

describe('G18-E1: without today a „Heute“ column has no compartment anywhere', () => {
  const src = column();

  it('no list, no cell, no card, no creation, no date change', () => {
    expect(slotListOf(src)).toEqual([]);
    expect(slotListOf(cellSlotSource(src, W45))).toEqual([]);
    const a = item('a', { date: MI });
    expect(effectiveSlotId(a, src)).toBeUndefined();
    expect(sectionOf(a, src)).toBe(0);
    expect(slotCreateFields(src, W45, HEUTE.id)).toStrictEqual({});
    expect(slotDropPatch(a, src, HEUTE.id)).toStrictEqual({});
    expect(slotDropPatch(a, src, null)).toStrictEqual({});
    expect(cardsInSlot([a], src, HEUTE.id)).toEqual([]);
  });

  it('cellSlotSource leaves every other kind as it is, in every week', () => {
    const days = { slots: [{ id: 'd', label: 'Mo', weekday: 1 as const }], slotMode: 'weekdays' as const };
    expect(cellSlotSource(days, W44)).toBe(days);
    expect(cellSlotSource([HEUTE], W44)).toEqual([HEUTE]);
    expect(cellSlotSource(undefined, W44)).toBeUndefined();
  });
});

describe('G18-E1: never a stored reference, a new day writes nothing', () => {
  it('canonicalSlotId stores none, normalizeSlotPatch takes any away, withCanonicalSlots too', () => {
    expect(canonicalSlotId(MI, column(MI), HEUTE.id)).toBeUndefined();
    const stale = item('a', { date: MO, slotId: HEUTE.id });
    expect(normalizeSlotPatch(stale, column(MI))).toStrictEqual({ slotId: undefined });
    expect(normalizeSlotPatch(stale, column())).toStrictEqual({ slotId: undefined });
    const out = withCanonicalSlots({ a: stale }, [{ itemId: 'a', before: { title: 'a' }, after: { title: 'x' } }], () => column(MI));
    expect(out[0].after).toStrictEqual({ title: 'x', slotId: undefined });
    expect(out[0].before).toStrictEqual({ title: 'a', slotId: HEUTE.id });
  });

  it('the next day only reads anew: Monday’s open task is in „Heute“ until Sunday, Tuesday’s card leaves it on Wednesday', () => {
    const open = item('a', { date: MO });
    const tue = item('b', { date: DI, doneAt: T });
    for (const day of weekDays(W45)) {
      expect(effectiveSlotId(open, column(day)), day).toBe(HEUTE.id);
      expect(normalizeSlotPatch(open, column(day))).toStrictEqual({});
    }
    expect(effectiveSlotId(tue, column(DI))).toBe(HEUTE.id);
    expect(effectiveSlotId(tue, column(MI))).toBeUndefined();
    // the next Monday: the open task stays in its week, outside „Heute“
    expect(effectiveSlotId(open, column(weekDays('2026-W46')[0]))).toBeUndefined();
  });
});

describe('G18-E2: dropping into and out of „Heute“, creating in it', () => {
  const src = column(MI);

  it('into „Heute“: today’s date, time range and clock time stay, no reference', () => {
    const a = item('a', { date: MO, start: '09:00', end: '10:00', slotId: 'gone' });
    expect(slotDropPatch(a, src, HEUTE.id)).toStrictEqual({ date: MI, slotId: undefined });
    const ranged = item('b', { date: DO, timeRangeId: 'tr-morning' });
    expect(slotDropPatch(ranged, src, HEUTE.id)).toStrictEqual({ date: MI });
    const undated = item('c');
    const done = applyPatch(undated, slotDropPatch(undated, src, HEUTE.id));
    expect(done.date).toBe(MI);
    expect(effectiveSlotId(done, src)).toBe(HEUTE.id);
  });

  it('from another week: first the week moves, then the date becomes today (droppedItem, G21-E3)', () => {
    const old = item('a', { week: W44, date: weekDays(W44)[0], start: '08:00', end: '08:30' });
    const landed = droppedItem(old, W45, 'c1', src, HEUTE.id, T);
    expect(landed).toMatchObject({ week: W45, date: MI, start: '08:00', end: '08:30' });
    expect(landed.slotId).toBeUndefined();
  });

  it('out of „Heute“ into „Allgemein“ of the same cell: date, time range and clock time go, the toast says so', () => {
    const a = item('a', { date: MO, start: '09:00', end: '10:00', timeRangeId: 'tr' });
    const patch = slotDropPatch(a, src, null);
    // r13-kd7: the clock time's duration stays as the estimate (keptDuration)
    expect(patch).toStrictEqual({ date: undefined, start: undefined, end: undefined, timeRangeId: undefined, durationMin: 60 });
    expect(slotDropLabel(a, src, patch)).toBe('Aus Fach „Heute“ genommen · Datum entfernt');
    expect(effectiveSlotId(applyPatch(a, patch), src)).toBeUndefined();
  });

  it('a card of „Allgemein“ dropped in „Allgemein“, or a drop into a cell of another week: no date change, no toast', () => {
    const thu = item('a', { date: DO });
    expect(slotDropPatch(thu, src, null)).toStrictEqual({});
    expect(slotDropLabel(thu, src, {})).toBeUndefined();
    const old = item('b', { week: W44, date: weekDays(W44)[2] });
    expect(slotDropPatch(old, src, HEUTE.id)).toStrictEqual({});
    expect(slotDropPatch(old, src, null)).toStrictEqual({});
  });

  it('creating in „Heute“: today’s date in today’s cell, nothing in another week (slotCreateFields, also KD4-E4)', () => {
    expect(slotCreateFields(src, W45, HEUTE.id)).toStrictEqual({ date: MI });
    expect(slotCreateFields(src, W44, HEUTE.id)).toStrictEqual({});
    expect(slotCreateFields(src, W45, 'unknown')).toStrictEqual({});
    expect(effectiveSlotId(item('n', slotCreateFields(src, W45, HEUTE.id)), src)).toBe(HEUTE.id);
  });
});

describe('names of „Heute“', () => {
  it('shown and on its frame „Heute“ – also when an older app renamed it; the frame of the board „Heute · Mi 4.“', () => {
    expect(slotShownLabel(HEUTE, 'today')).toBe('Heute');
    expect(slotShownLabel({ id: 'h', label: 'Morgen' }, 'today')).toBe('Heute');
    expect(slotFrameLabel(HEUTE, 'today', W45)).toBe('Heute');
    expect(todayFrameLabel(MI)).toBe('Heute · Mi 4.');
    expect(todayFrameLabel(weekDays('2026-W46')[6])).toBe('Heute · So 15.');
    expect(todayFrameLabel()).toBe('Heute · Mi 00.');
  });
});

describe('G18-E3: the change of the kind to and from „Heute“ with fixed cards', () => {
  const MO_SLOT = { id: 's-mo', label: 'Mo', weekday: 1 as const };
  const NOTES = { id: 's-notes', label: 'Notizen' };

  it('to „Heute“: every compartment goes, „Heute“ comes; every reference goes, dates and times stay; the counts with today', () => {
    const from = { id: 'c1', slots: [MO_SLOT, NOTES], today: MI };
    const cards = [item('a', { date: MO, start: '09:00', end: '10:00' }), item('b', { slotId: NOTES.id }), item('c', { date: MI, slotId: NOTES.id }), item('d', { date: DO })];
    const plan = planSlotKind(cards, from, 'today', undefined, () => 'h1');
    expect(plan).toMatchObject({ slots: [{ id: 'h1', label: 'Heute' }], slotMode: 'today', fresh: true, cards: 4 });
    expect(plan.dropped).toEqual([MO_SLOT, NOTES]);
    const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => [c.date, c.start, c.end])).toEqual(cards.map((c) => [c.date, c.start, c.end]));
    expect(after.map((c) => c.slotId)).toEqual([undefined, undefined, undefined, undefined]);
    const next = { slots: plan.slots, slotMode: plan.slotMode, today: MI };
    // a (Mo, open) and c (today) stand in „Heute“ afterwards; b came out of „Notizen“ into „Allgemein“
    expect(after.map((c) => effectiveSlotId(c, next))).toEqual(['h1', undefined, 'h1', undefined]);
    expect([plan.toGeneral, plan.toOther]).toEqual([1, 2]);
  });

  it('from „Heute“: its compartment goes, the new kind begins with its start; dates and times stay', () => {
    const from = { ...column(MI), id: 'c1' };
    const cards = [item('a', { date: MO, start: '09:00', end: '10:00' }), item('b', { date: MI, slotId: 'stale' })];
    let k = 0;
    const id = () => `n${++k}`;
    const free = planSlotKind(cards, from, 'free', undefined, id);
    expect(free.slots.map((s) => s.label)).toEqual(['Neues Fach']);
    expect(free).toMatchObject({ slotMode: undefined, fresh: true, dropped: [HEUTE] });
    expect(planSlotKind(cards, from, 'weekdays', undefined, id).slots.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect(planSlotKind(cards, from, 'stages', () => [{ id: 'p1', label: 'Plan' }, { id: 'p2', label: 'Do' }, { id: 'p3', label: 'Done' }], id).slotMode).toBe('stages');
    for (const to of ['free', 'weekdays'] as const) {
      const plan = planSlotKind(cards, from, to, undefined, id);
      const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
      expect(after.map((c) => [c.date, c.start, c.end])).toEqual(cards.map((c) => [c.date, c.start, c.end]));
    }
    // slotsForKind: nothing comes along from „Heute“
    expect(slotsForKind([HEUTE], 'free', 'today')).toEqual([]);
    expect(slotsForKind([HEUTE], 'weekdays', 'today')).toEqual([]);
  });

  it('an edit of the list never sets a date: removing „Heute“ keeps every date (slotChangePatches)', () => {
    const src = { ...column(MI), id: 'c1' };
    const cards = [item('a', { date: MO }), item('b', { date: MI })];
    expect(cardsInSlot(cards, src, HEUTE.id).map((c) => c.id)).toEqual(['a', 'b']);
    for (const next of [[], [{ ...HEUTE, label: 'Heute' }]]) {
      const patches = slotChangePatches(cards, src, next, next.length ? 'today' : undefined);
      for (const p of patches) expect(Object.keys(p.after).every((key) => key === 'slotId' || key === 'sortKey')).toBe(true);
    }
  });
});
