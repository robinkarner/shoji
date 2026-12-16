// r12s/p13 requirement 2 in the store (early check (c)): setColumnSlots as ONE undo entry – the column's compartments and the
// cards that follow them. Removing a compartment leaves its cards without one; undo brings back the list and every card's
// reference, in memory and in the database, also after a restart (the entry goes through JSON in the undo log). Templates
// write no card; an invalid list is refused; nothing changed = nothing written.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { beforeOf } from '../../src/core/domain/moveRules';
import { applySlotTemplate, effectiveSlotId, makeSlot, slotDropPatch, slotsOf } from '../../src/core/domain/slots';
import type { Column, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const WEEK = '2026-W41';
const DAYS = weekDays(WEEK);

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore() {
  const repo = createRepository(createDb(`slots-store-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();

/** Restart against the same database: the undo stack comes back from the log. */
async function restart() {
  setRepositoryForTests(getRepository());
  useAppStore.setState({ ready: false, toast: undefined });
  await state().init();
}

const column = (id: string) => state().columns.find((c) => c.id === id)!;
const storedColumn = async (id: string) => (await getRepository().loadMeta()).columns.find((c: Column) => c.id === id)!;
const storedItem = async (id: string) => (await getRepository().allItems()).find((i) => i.id === id)!;
/** The fields of a card that say where it stands. */
const place = (i: Item | undefined) => i && { date: i.date, slotId: i.slotId, start: i.start, end: i.end };

/** Drop a card into a compartment the way the drop commit will (slotDropPatch, one action). */
async function putInto(item: Item, slotId: string | null) {
  const after = slotDropPatch(item, slotsOf(column(item.columnId)), slotId);
  await state().applyAction('Verschoben', [{ itemId: item.id, before: beforeOf(item, after), after }], false);
  return state().items[item.id];
}

describe('appStore.setColumnSlots (r12s/p13)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('Mo–Fr on a column with dated cards writes no card: they stand in their compartment by their date; undo takes the list away', async () => {
    const col = state().columns[0];
    const tue = await state().createItem({ title: 'Termin', columnId: col.id, week: WEEK, date: DAYS[1] });
    const free = await state().createItem({ title: 'Irgendwann', columnId: col.id, week: WEEK });
    let k = 0;
    const work = applySlotTemplate([], 'workweek', () => `w${k++}`);
    expect(await state().setColumnSlots(col.id, work, 'Fächer Mo–Fr angelegt')).toBe(true);
    expect(state().toast).toMatchObject({ text: 'Fächer Mo–Fr angelegt', canUndo: true });
    expect(column(col.id).slots?.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect((await storedColumn(col.id)).slots).toEqual(work);
    expect(place(state().items[tue.id])).toEqual(place(tue));
    expect(effectiveSlotId(state().items[tue.id], work)).toBe('w1');
    expect(effectiveSlotId(state().items[free.id], work)).toBeUndefined();
    await state().undo();
    expect('slots' in column(col.id)).toBe(false); // canonical: no compartments = no field
    expect((await storedColumn(col.id)).slots).toBeUndefined();
    await state().redo();
    expect(column(col.id).slots).toEqual(work);
  });

  it('removing a compartment: its cards stand without one („Elemente bleiben in der Zelle“); undo restores list and cards – in memory and stored', async () => {
    const col = state().columns[1];
    const notes = makeSlot('s-notes', 'Notizen');
    const mo = makeSlot('s-mo', 'Mo');
    await state().setColumnSlots(col.id, [mo, notes]);
    const a = await putInto(await state().createItem({ title: 'A', columnId: col.id, week: WEEK }), 's-notes');
    const b = await putInto(await state().createItem({ title: 'B', columnId: col.id, week: WEEK, date: DAYS[0] }), 's-notes');
    const c = await putInto(await state().createItem({ title: 'C', columnId: col.id, week: WEEK }), 's-mo');
    expect([a, b, c].map((i) => effectiveSlotId(i, [mo, notes]))).toEqual(['s-notes', 's-notes', 's-mo']);
    expect(c.date).toBe(DAYS[0]); // „Mo“ set the date
    const before = [a, b, c].map((i) => ({ ...state().items[i.id] }));

    expect(await state().setColumnSlots(col.id, [mo], 'Fach entfernt')).toBe(true);
    const now = [a, b, c].map((i) => state().items[i.id]);
    expect(now.map((i) => effectiveSlotId(i, [mo]))).toEqual([undefined, 's-mo', 's-mo']); // b is dated Monday
    expect(now.map((i) => i.slotId)).toEqual([undefined, undefined, undefined]);
    expect((await storedItem(a.id)).slotId).toBeUndefined();
    expect(state().toast).toMatchObject({ text: 'Fach entfernt', canUndo: true });

    await state().undo();
    expect(column(col.id).slots).toEqual([mo, notes]);
    expect((await storedColumn(col.id)).slots).toEqual([mo, notes]);
    for (const it of before) {
      expect(place(state().items[it.id]), it.title).toEqual(place(it));
      expect(place(await storedItem(it.id)), it.title).toEqual(place(it));
    }
    expect(state().toast?.text).toBe('Rückgängig: Fach entfernt');

    await state().redo();
    expect(column(col.id).slots).toEqual([mo]);
    expect(state().items[a.id].slotId).toBeUndefined();
  });

  it('„Alle entfernen“ (r12fs/fs4): setColumnSlots(id, []) puts every card in „Allgemein“ in its board order on top, dates stay; one entry; undo restores keys and places exactly', async () => {
    const col = state().columns[0];
    const mo = makeSlot('s-mo', 'Mo');
    const notes = makeSlot('s-notes', 'Notizen');
    const di = makeSlot('s-di', 'Di');
    await state().setColumnSlots(col.id, [mo, notes, di]);
    const f1 = await state().createItem({ title: 'F1', columnId: col.id, week: WEEK });
    const a = await putInto(await state().createItem({ title: 'A', columnId: col.id, week: WEEK }), 's-notes');
    const b = await putInto(await state().createItem({ title: 'B', columnId: col.id, week: WEEK }), 's-mo');
    const c = await putInto(await state().createItem({ title: 'C', columnId: col.id, week: WEEK }), 's-notes');
    const f2 = await state().createItem({ title: 'F2', columnId: col.id, week: WEEK });
    const ids = [f1, a, b, c, f2].map((i) => i.id);
    const before = ids.map((id) => ({ ...state().items[id] }));
    const order = () => ids.map((id) => state().items[id]).sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0)).map((i) => i.title);
    const entries = (await getRepository().undo.all()).length;

    expect(await state().setColumnSlots(col.id, [], 'Alle Fächer entfernt')).toBe(true);
    expect('slots' in column(col.id)).toBe(false);
    // board order before: „Mo“ [B], „Notizen“ [A, C], „Allgemein“ [F1, F2] – the same order, all in „Allgemein“ now
    expect(order()).toEqual(['B', 'A', 'C', 'F1', 'F2']);
    expect(state().items[b.id].date).toBe(DAYS[0]); // „Mo“ had set it; it stays
    expect(ids.every((id) => state().items[id].slotId === undefined)).toBe(true);
    expect(new Set(ids.map((id) => state().items[id].sortKey)).size).toBe(ids.length);
    expect((await storedItem(c.id)).sortKey).toBe(state().items[c.id].sortKey);
    expect((await getRepository().undo.all()).length).toBe(entries + 1);
    expect(state().toast).toMatchObject({ text: 'Alle Fächer entfernt', canUndo: true });

    await state().undo();
    expect(column(col.id).slots).toEqual([mo, notes, di]);
    for (const it of before) {
      const keyAndPlace = (i: Item | undefined) => i && { ...place(i), sortKey: i.sortKey };
      expect(keyAndPlace(state().items[it.id]), it.title).toEqual(keyAndPlace(it));
      expect(keyAndPlace(await storedItem(it.id)), it.title).toEqual(keyAndPlace(it));
    }
  });

  it('the undo entry survives a restart (compartments and card references go through JSON in the undo log)', async () => {
    const col = state().columns[2];
    const notes = makeSlot('s-notes', 'Notizen');
    await state().setColumnSlots(col.id, [notes]);
    const a = await putInto(await state().createItem({ title: 'A', columnId: col.id, week: WEEK }), 's-notes');
    await state().setColumnSlots(col.id, []);
    expect('slots' in column(col.id)).toBe(false);
    await restart();
    await state().undo();
    expect(column(col.id).slots).toEqual([notes]);
    expect(state().items[a.id].slotId).toBe('s-notes');
    expect((await storedItem(a.id)).slotId).toBe('s-notes');
  });

  it('a rename to another weekday moves the dates of its cards (one entry); undo moves them back', async () => {
    const col = state().columns[0];
    const di = makeSlot('s-di', 'Di');
    await state().setColumnSlots(col.id, [di]);
    const a = await putInto(await state().createItem({ title: 'A', columnId: col.id, week: WEEK }), 's-di');
    expect(a.date).toBe(DAYS[1]);
    await state().setColumnSlots(col.id, [makeSlot('s-di', 'Do')], 'Fach umbenannt');
    expect(state().items[a.id].date).toBe(DAYS[3]);
    await state().undo();
    expect(state().items[a.id].date).toBe(DAYS[1]);
    expect(column(col.id).slots).toEqual([di]);
  });

  it('placeInSlot (r12fs/fs8 Anf. 7): a weekday compartment sets the date and puts the card at the end of it; a plain one keeps the date; one undo entry each, undo exact', async () => {
    const col = state().columns[0];
    const mo = makeSlot('s-mo', 'Mo');
    const di = makeSlot('s-di', 'Di');
    const notes = makeSlot('s-notes', 'Notizen');
    await state().setColumnSlots(col.id, [mo, di, notes]);
    const inDi = await putInto(await state().createItem({ title: 'schon in Di', columnId: col.id, week: WEEK }), 's-di');
    const card = await state().createItem({ title: 'Neu', columnId: col.id, week: WEEK });
    const before = { ...state().items[card.id] };
    const depth = (await getRepository().undo.all()).length;

    expect(await state().placeInSlot(card.id, 's-di')).toBe(true);
    const now = state().items[card.id];
    expect(now.date).toBe(DAYS[1]);
    expect(effectiveSlotId(now, [mo, di, notes])).toBe('s-di');
    // the end of „Di“: below the card that stood there, keys unique in the cell (I8)
    expect(now.sortKey > state().items[inDi.id].sortKey).toBe(true);
    const keys = Object.values(state().items).filter((i) => i.columnId === col.id && i.week === WEEK).map((i) => i.sortKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect((await getRepository().undo.all()).length).toBe(depth + 1);
    expect((await storedItem(card.id)).date).toBe(DAYS[1]);

    // a plain compartment: the reference, the date stays
    expect(await state().placeInSlot(card.id, 's-notes')).toBe(true);
    expect(state().items[card.id]).toMatchObject({ date: DAYS[1], slotId: 's-notes' });
    expect(effectiveSlotId(state().items[card.id], [mo, di, notes])).toBe('s-notes');

    // the one it stands in already: nothing written
    expect(await state().placeInSlot(card.id, 's-notes')).toBe(false);
    expect((await getRepository().undo.all()).length).toBe(depth + 2);

    await state().undo();
    await state().undo();
    expect(place(state().items[card.id])).toEqual(place(before));
    expect(state().items[card.id].sortKey).toBe(before.sortKey);
  });

  it('placeInSlot to „Allgemein“: a date that binds the card to a compartment goes with its time – never silently (toast with „Rückgängig“); undo gives it back', async () => {
    const col = state().columns[1];
    const di = makeSlot('s-di', 'Di');
    await state().setColumnSlots(col.id, [di]);
    const card = await state().createItem({ title: 'Termin', columnId: col.id, week: WEEK, date: DAYS[1], start: '09:00', end: '10:00' });
    expect(effectiveSlotId(card, [di])).toBe('s-di');
    state().dismissToast();
    expect(await state().placeInSlot(card.id, null)).toBe(true);
    expect(place(state().items[card.id])).toEqual({ date: undefined, slotId: undefined, start: undefined, end: undefined });
    expect(effectiveSlotId(state().items[card.id], [di])).toBeUndefined();
    expect(state().toast).toMatchObject({ text: 'Aus Fach „Di“ genommen · Datum entfernt', canUndo: true });
    await state().undo();
    expect(state().items[card.id]).toMatchObject({ date: DAYS[1], start: '09:00', end: '10:00' });
    // a card in „Allgemein“ already, and a column without compartments: nothing
    const free = await state().createItem({ title: 'frei', columnId: col.id, week: WEEK });
    expect(await state().placeInSlot(free.id, null)).toBe(false);
    const plain = await state().createItem({ title: 'ohne Fächer', columnId: state().columns[2].id, week: WEEK });
    expect(await state().placeInSlot(plain.id, 's-di')).toBe(false);
    expect(await state().placeInSlot('gone', 's-di')).toBe(false);
  });

  it('placeInSlot without the date taken shows no toast (the details show the change in the day and the chips)', async () => {
    const col = state().columns[0];
    await state().setColumnSlots(col.id, [makeSlot('s-mo', 'Mo')]);
    const card = await state().createItem({ title: 'A', columnId: col.id, week: WEEK });
    state().dismissToast();
    expect(await state().placeInSlot(card.id, 's-mo')).toBe(true);
    expect(state().toast).toBeUndefined();
  });

  it('an invalid list is refused with a toast; the same list again writes nothing; an unknown column is nothing', async () => {
    const col = state().columns[0];
    expect(await state().setColumnSlots(col.id, [{ id: 'x', label: ' ' }])).toBe(false);
    expect(state().toast?.text).toMatch(/^Nicht gespeichert: Fach/);
    expect(column(col.id).slots).toBeUndefined();
    const list = [makeSlot('s1', 'Mo')];
    await state().setColumnSlots(col.id, list);
    const undoDepth = (await getRepository().undo.all()).length;
    expect(await state().setColumnSlots(col.id, [makeSlot('s1', 'Mo')])).toBe(false);
    expect((await getRepository().undo.all()).length).toBe(undoDepth);
    expect(await state().setColumnSlots('nope', list)).toBe(false);
  });
});
