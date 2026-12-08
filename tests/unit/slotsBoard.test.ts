// r12s/p13 in the store, main build: the drop commit with the compartment (boardPlacement – requirement 2 „moveItemToSlot als
// Teil des Drop-Commits (ein Undo-Eintrag je Drop)“, requirement 9a „nie still“), the keyboard drag through the compartments
// (requirement 5: keyboardLiftStep and the store's preview and drop), the one rule for every other change (withCanonicalSlots in
// applyAction – requirement 7: a calendar drop to another day) and a card created in a compartment („+“ in an empty frame).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { beforeOf, placeAllDay, placeAtTime } from '../../src/core/domain/moveRules';
import { effectiveSlotId, makeSlot, slotsOf } from '../../src/core/domain/slots';
import type { ColumnSlot, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { boardCellSections, boardPlacement, boardSpotOf, type CellSpot, getRepository, keyboardLiftStep, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const W40 = '2026-W40';
const W41 = '2026-W41';
const W42 = '2026-W42';
const DAYS = weekDays(W41);

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();

async function freshStore() {
  const repo = createRepository(createDb(`slots-board-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await useAppStore.getState().init();
  return repo;
}

const MO = makeSlot('s-mo', 'Mo');
const DI = makeSlot('s-di', 'Di');
const NOTES = makeSlot('s-no', 'Notizen');

/** The first column with Mo, Di, Notizen; the second without compartments. Cards: a (Mo by date), b (Notizen), c (free), d (c2). */
async function board() {
  await freshStore();
  const [c1, c2] = state().columns;
  await state().setColumnSlots(c1.id, [MO, DI, NOTES], 'Fächer');
  const a = await state().createItem({ title: 'a', columnId: c1.id, week: W41, date: DAYS[0], start: '09:00', end: '10:00' });
  const b = await state().createItem({ title: 'b', columnId: c1.id, week: W41, slotId: NOTES.id });
  const c = await state().createItem({ title: 'c', columnId: c1.id, week: W41 });
  const d = await state().createItem({ title: 'd', columnId: c2.id, week: W41, date: DAYS[1] });
  return { c1: c1.id, c2: c2.id, a: a.id, b: b.id, c: c.id, d: d.id };
}

const cur = (id: string) => state().items[id];
const slotsIn = (columnId: string) => slotsOf(state().columns.find((c) => c.id === columnId));
const at = (id: string) => effectiveSlotId(cur(id), slotsIn(cur(id).columnId));

describe('boardPlacement (the drop commit with the compartment)', () => {
  it('into „Di“ from another column: date = Tuesday, one undo entry, the label says where; undo restores column and date', async () => {
    const ids = await board();
    const placed = boardPlacement(state().items, state().settings, state().columns, ids.d, { week: W41, columnId: ids.c1, section: 1, index: 0 })!;
    expect(placed.label).toBe('Umkategorisiert');
    expect(await state().applyAction(placed.label, placed.patches)).toBe(true);
    expect(cur(ids.d)).toMatchObject({ columnId: ids.c1, date: DAYS[1] });
    expect(at(ids.d)).toBe(DI.id);
    expect((await getRepository().undo.all()).length).toBeGreaterThan(0);
    await state().undo();
    expect(cur(ids.d)).toMatchObject({ columnId: ids.c2, date: DAYS[1] });
  });

  it('between compartments of one cell: „In Fach „Di“ gelegt“ (date to Tuesday, time stays); into a plain one keeps the date', async () => {
    const ids = await board();
    const toDi = boardPlacement(state().items, state().settings, state().columns, ids.a, { week: W41, columnId: ids.c1, section: 1, index: 0 })!;
    expect(toDi.label).toBe('In Fach „Di“ gelegt');
    await state().applyAction(toDi.label, toDi.patches);
    expect(cur(ids.a)).toMatchObject({ date: DAYS[1], start: '09:00', end: '10:00' });
    const toNotes = boardPlacement(state().items, state().settings, state().columns, ids.a, { week: W41, columnId: ids.c1, section: 2, index: 1 })!;
    expect(toNotes.label).toBe('In Fach „Notizen“ gelegt');
    await state().applyAction(toNotes.label, toNotes.patches);
    expect(cur(ids.a)).toMatchObject({ date: DAYS[1], slotId: NOTES.id });
    expect(at(ids.a)).toBe(NOTES.id);
    // the order in the compartment: after b
    expect(boardCellSections(state().items, state().settings, state().columns, W41, ids.c1).lists[2].map((i) => i.title)).toEqual(['b', 'a']);
  });

  it('below the compartments: a dated card loses date and time with „Aus Fach „Mo“ genommen · Datum entfernt“ (9a); undo gives all back', async () => {
    const ids = await board();
    const before = cur(ids.a);
    const placed = boardPlacement(state().items, state().settings, state().columns, ids.a, { week: W41, columnId: ids.c1, section: 3, index: 1 })!;
    expect(placed.label).toBe('Aus Fach „Mo“ genommen · Datum entfernt');
    await state().applyAction(placed.label, placed.patches);
    expect(state().toast).toMatchObject({ text: 'Aus Fach „Mo“ genommen · Datum entfernt', canUndo: true });
    expect(cur(ids.a).date).toBeUndefined();
    expect(cur(ids.a).start).toBeUndefined();
    expect(at(ids.a)).toBeUndefined();
    await state().undo();
    expect(cur(ids.a)).toMatchObject({ date: before.date, start: '09:00', end: '10:00' });
    expect(at(ids.a)).toBe(MO.id);
    // an undated card out of „Notizen“: „Aus dem Fach genommen“, nothing else changes
    const out = boardPlacement(state().items, state().settings, state().columns, ids.b, { week: W41, columnId: ids.c1, section: 3, index: 0 })!;
    expect(out.label).toBe('Aus dem Fach genommen');
  });

  it('where it stands already: no patch (no undo entry, no toast); a column without compartments works as before', async () => {
    const ids = await board();
    const spot = boardSpotOf(state().items, state().settings, state().columns, ids.b)!;
    expect(spot).toEqual({ week: W41, columnId: ids.c1, section: 2, index: 0 });
    expect(boardPlacement(state().items, state().settings, state().columns, ids.b, spot)).toBeUndefined();
    expect(boardSpotOf(state().items, state().settings, state().columns, ids.d)).toEqual({ week: W41, columnId: ids.c2, index: 0 });
    const plain = boardPlacement(state().items, state().settings, state().columns, ids.c, { week: W42, columnId: ids.c2, index: 0 })!;
    expect(plain.label).toBe('In KW 42 verschoben');
    expect(plain.patches.at(-1)!.after).toMatchObject({ week: W42, columnId: ids.c2 });
  });
});

describe('keyboard drag through the compartments (requirement 5)', () => {
  const visible = ['c1', 'c2', 'c3'];
  const slots: Record<string, ColumnSlot[]> = { c1: [MO, DI, NOTES], c3: [{ id: 'x-di', label: 'Dienstag', weekday: 2 }] };
  const lengths: Record<string, number> = { 'W41|c1|0': 2, 'W41|c1|1': 0, 'W41|c1|2': 1, 'W41|c1|3': 1, 'W40|c1|3': 2, 'W42|c1|0': 1, 'W41|c2|-': 3, 'W41|c3|1': 2 };
  const len = (week: string, columnId: string, section?: number) => lengths[`${week.slice(5)}|${columnId}|${section ?? '-'}`] ?? 0;
  const bounds = { from: W40, to: W42 };
  const step = (from: CellSpot, dir: Parameters<typeof keyboardLiftStep>[1]) => keyboardLiftStep(from, dir, visible, len, bounds, (c) => slots[c] ?? []);
  const sp = (week: string, columnId: string, section: number | undefined, index: number): CellSpot => (section === undefined ? { week, columnId, index } : { week, columnId, section, index });

  it('↑/↓ go through the compartments like through cells, at the cell’s edge into the next week', () => {
    expect(step(sp(W41, 'c1', 0, 1), 'down')).toEqual(sp(W41, 'c1', 0, 2));
    expect(step(sp(W41, 'c1', 0, 2), 'down')).toEqual(sp(W41, 'c1', 1, 0)); // into the empty „Di“
    expect(step(sp(W41, 'c1', 1, 0), 'down')).toEqual(sp(W41, 'c1', 2, 0));
    expect(step(sp(W41, 'c1', 2, 1), 'down')).toEqual(sp(W41, 'c1', 3, 0)); // below the compartments
    expect(step(sp(W41, 'c1', 3, 1), 'down')).toEqual(sp(W42, 'c1', 0, 0)); // next week, first compartment
    expect(step(sp(W41, 'c1', 2, 0), 'up')).toEqual(sp(W41, 'c1', 1, 0));
    expect(step(sp(W41, 'c1', 1, 0), 'up')).toEqual(sp(W41, 'c1', 0, 2)); // to the end of „Mo“
    expect(step(sp(W41, 'c1', 0, 0), 'up')).toEqual(sp(W40, 'c1', 3, 2)); // previous week, end of the cards without one
  });

  it('week ±1 keeps the section (index clamped); ←/→ to the same weekday’s compartment, else below the compartments', () => {
    expect(step(sp(W41, 'c1', 3, 1), 'weekUp')).toEqual(sp(W40, 'c1', 3, 1));
    expect(step(sp(W41, 'c1', 0, 2), 'weekDown')).toEqual(sp(W42, 'c1', 0, 1));
    expect(step(sp(W41, 'c1', 1, 0), 'right')).toEqual(sp(W41, 'c2', undefined, 0)); // a plain column: the whole cell
    expect(step(sp(W41, 'c2', undefined, 2), 'right')).toEqual(sp(W41, 'c3', 1, 2)); // below the compartments
    expect(step(sp(W41, 'c3', 0, 0), 'left')).toEqual(sp(W41, 'c2', undefined, 0));
    // „Di“ → „Dienstag“ of the next column with compartments
    const two = (c: string) => (c === 'c2' ? slots.c3 : (slots[c] ?? []));
    expect(keyboardLiftStep(sp(W41, 'c1', 1, 0), 'right', visible, len, bounds, two)).toEqual(sp(W41, 'c2', 0, 0));
    // a stale section beyond the compartments counts as below them
    expect(step(sp(W41, 'c1', 9, 0), 'up')).toEqual(sp(W41, 'c1', 2, 1));
  });

  it('in the store: lift, arrows through the compartments (preview in memory only), drop with ONE entry – date to Tuesday', async () => {
    const ids = await board();
    expect(state().liftKeyboard(ids.c)).toBe(true);
    expect(state().keyboardLift!.origin).toEqual({ week: W41, columnId: ids.c1, section: 3, index: 0 });
    const entries = (await getRepository().undo.all()).length;
    // up: into „Notizen“ (end), into „Di“, …
    expect(state().moveKeyboardLift('up')).toBe(true);
    expect(state().keyboardLift!.target).toEqual({ week: W41, columnId: ids.c1, section: 2, index: 1 });
    expect(at(ids.c)).toBe(NOTES.id); // the preview shows it in the compartment
    expect(state().moveKeyboardLift('up')).toBe(true);
    expect(state().moveKeyboardLift('up')).toBe(true);
    expect(state().keyboardLift!.target).toEqual({ week: W41, columnId: ids.c1, section: 1, index: 0 });
    expect(cur(ids.c).date).toBe(DAYS[1]); // preview: Tuesday
    expect((await getRepository().undo.all()).length).toBe(entries); // nothing written per step
    expect(await state().dropKeyboardLift()).toBe(true);
    expect(cur(ids.c)).toMatchObject({ date: DAYS[1] });
    expect(at(ids.c)).toBe(DI.id);
    expect((await getRepository().undo.all()).length).toBe(entries + 1);
    await state().undo();
    expect(cur(ids.c).date).toBeUndefined();
    expect(at(ids.c)).toBeUndefined();
  });

  it('cancel restores the origin (date, reference, sortKeys) after a preview through the compartments', async () => {
    const ids = await board();
    const before = { ...cur(ids.a) };
    state().liftKeyboard(ids.a);
    state().moveKeyboardLift('down');
    state().moveKeyboardLift('down');
    state().moveKeyboardLift('down');
    expect(at(ids.a)).not.toBe(MO.id);
    state().cancelKeyboardLift();
    expect(cur(ids.a)).toEqual(before);
  });
});

describe('the one rule for every other change (requirement 7: a calendar drop to another day)', () => {
  it('a card in „Mo“ placed on Tuesday in the calendar stands in „Di“; on Sunday in none; undo restores', async () => {
    const ids = await board();
    const a = cur(ids.a);
    const tue = placeAtTime(a, DAYS[1], 14 * 60, 60);
    await state().applyAction('Verschoben', [{ itemId: a.id, before: beforeOf(a, tue), after: tue }]);
    expect(at(ids.a)).toBe(DI.id);
    const now = cur(ids.a);
    const sun = placeAllDay(now, DAYS[6]);
    await state().applyAction('Verschoben', [{ itemId: a.id, before: beforeOf(now, sun), after: sun }]);
    expect(at(ids.a)).toBeUndefined();
    expect(cur(ids.a).slotId).toBeUndefined();
    await state().undo();
    await state().undo();
    expect(cur(ids.a)).toMatchObject({ date: DAYS[0], start: '09:00' });
    expect(at(ids.a)).toBe(MO.id);
  });

  it('a card with an explicit compartment moved to a column without compartments loses the reference (one entry, undo exact)', async () => {
    const ids = await board();
    const b = cur(ids.b);
    const move = { columnId: ids.c2 };
    await state().applyAction('Umkategorisiert', [{ itemId: b.id, before: beforeOf(b, move), after: move }]);
    expect(cur(ids.b).slotId).toBeUndefined();
    expect((await getRepository().allItems()).find((i) => i.id === ids.b)!.slotId).toBeUndefined();
    await state().undo();
    expect(cur(ids.b)).toMatchObject({ columnId: ids.c1, slotId: NOTES.id });
  });
});

describe('a card created in a compartment („+“ in an empty frame)', () => {
  it('in „Di“: date Tuesday of the week; in „Notizen“: the reference; the new card stands there', async () => {
    const ids = await board();
    const inDi = await state().addFreshItem(W42, ids.c1, 'inline', DI.id);
    expect(inDi).toMatchObject({ date: weekDays(W42)[1], week: W42 });
    expect(at(inDi!.id)).toBe(DI.id);
    const inNotes = await state().addFreshItem(W41, ids.c1, 'inline', NOTES.id);
    expect(inNotes).toMatchObject({ slotId: NOTES.id });
    expect((inNotes as Item).date).toBeUndefined();
    expect(at(inNotes!.id)).toBe(NOTES.id);
  });
});
