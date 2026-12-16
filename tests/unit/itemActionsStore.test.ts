// Paket 18 in the store, main build: „Verschieben nach …“ (moveItem: week, column, day, time range, clock time) and the copy
// (copyItem) on a card standing in the compartment „Di“ – every choice is ONE undo entry, the card stands where its date and
// column put it afterwards and still passes validateItem (otherwise import and sync would refuse it); the copy hangs the same
// documents (never copies them), undo takes copy and links away together, redo brings both back, also after a reload.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { effectiveSlotId, makeSlot, slotsOf } from '../../src/core/domain/slots';
import { cellItems } from '../../src/core/domain/sortKeys';
import type { Item } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const W41 = '2026-W41';
const W42 = '2026-W42';
const W43 = '2026-W43';
const DAYS = weekDays(W41);
const MO = makeSlot('s-mo', 'Mo');
const DI = makeSlot('s-di', 'Di');
const MI = makeSlot('s-mi', 'Mi');
const NOTES = makeSlot('s-no', 'Notizen');
const DI2 = makeSlot('t-di', 'Di');

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();
const cur = (id: string) => state().items[id];
const slotsIn = (columnId: string) => slotsOf(state().columns.find((c) => c.id === columnId));
const slotOf = (id: string) => effectiveSlotId(cur(id), slotsIn(cur(id).columnId));
const undoCount = async () => (await getRepository().undo.all()).length;

/** validateItem against the store's columns and time ranges and the item's cell – what an import or a sync would check. */
function errorsOf(id: string) {
  const it = cur(id);
  return validateItem(it, { columns: state().columns, timeRanges: state().timeRanges, cellItems: cellItems(state().items, it.week, it.columnId) });
}

/** Column 1 with the compartments Mo, Di, Mi, Notizen, column 2 with Mo, Di; a card „di“ in Tuesday 09:00–10:00 of week 41. */
async function board() {
  setRepositoryForTests(createRepository(createDb(`item-actions-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await state().init();
  const [c1, c2] = state().columns;
  await state().setColumnSlots(c1.id, [MO, DI, MI, NOTES], 'Fächer');
  await state().setColumnSlots(c2.id, [MO, DI2], 'Fächer');
  const di = await state().createItem({ title: 'di', columnId: c1.id, week: W41, date: DAYS[1], start: '09:00', end: '10:00' });
  const other = await state().createItem({ title: 'andere', columnId: c1.id, week: W41 });
  return { c1: c1.id, c2: c2.id, di: di.id, other: other.id, range: state().timeRanges[0] };
}

describe('moveItem – a card in the compartment „Di“', () => {
  it('column: the card goes to the end of the other column, into its „Di“ compartment by the date; one undo entry, undo restores', async () => {
    const ids = await board();
    expect(slotOf(ids.di)).toBe(DI.id);
    const before = await undoCount();
    expect(await state().moveItem(ids.di, { kind: 'column', columnId: ids.c2 })).toBe(true);
    expect(cur(ids.di)).toMatchObject({ columnId: ids.c2, date: DAYS[1], start: '09:00' });
    expect(slotOf(ids.di)).toBe(DI2.id);
    expect(errorsOf(ids.di)).toEqual([]);
    expect(await undoCount()).toBe(before + 1);
    await state().undo();
    expect(cur(ids.di)).toMatchObject({ columnId: ids.c1, date: DAYS[1] });
    expect(slotOf(ids.di)).toBe(DI.id);
    expect(await undoCount()).toBe(before);
  });

  it('column without a Tuesday compartment: the card leaves the compartments (below them), the date stays', async () => {
    const ids = await board();
    await state().setColumnSlots(ids.c2, [MO], 'Fächer');
    await state().moveItem(ids.di, { kind: 'column', columnId: ids.c2 });
    expect(slotOf(ids.di)).toBeUndefined();
    expect(cur(ids.di).date).toBe(DAYS[1]);
    expect(errorsOf(ids.di)).toEqual([]);
  });

  it('day: Wednesday moves it into „Mi“ (time stays), „Kein Tag“ takes it out of every bound compartment and clears day and time', async () => {
    const ids = await board();
    const before = await undoCount();
    expect(await state().moveItem(ids.di, { kind: 'day', weekday: 3 })).toBe(true);
    expect(cur(ids.di)).toMatchObject({ date: DAYS[2], start: '09:00', end: '10:00', week: W41 });
    expect(slotOf(ids.di)).toBe(MI.id);
    expect(errorsOf(ids.di)).toEqual([]);
    expect(await state().moveItem(ids.di, { kind: 'day', weekday: null })).toBe(true);
    expect(cur(ids.di)).not.toHaveProperty('date');
    expect(cur(ids.di)).not.toHaveProperty('start');
    expect(slotOf(ids.di)).toBeUndefined();
    expect(errorsOf(ids.di)).toEqual([]);
    expect(await undoCount()).toBe(before + 2);
    await state().undo();
    await state().undo();
    expect(cur(ids.di)).toMatchObject({ date: DAYS[1], start: '09:00' });
    expect(slotOf(ids.di)).toBe(DI.id);
  });

  it('day: Saturday (no compartment of that day) puts the card below the compartments; the same day again writes nothing', async () => {
    const ids = await board();
    await state().moveItem(ids.di, { kind: 'day', weekday: 6 });
    expect(cur(ids.di).date).toBe(DAYS[5]);
    expect(slotOf(ids.di)).toBeUndefined();
    const before = await undoCount();
    expect(await state().moveItem(ids.di, { kind: 'day', weekday: 6 })).toBe(false);
    expect(await undoCount()).toBe(before);
  });

  it('week: two weeks on keeps weekday, time and compartment; the card ends the target cell; undo restores', async () => {
    const ids = await board();
    const before = await undoCount();
    expect(await state().moveItem(ids.di, { kind: 'week', week: W43 })).toBe(true);
    expect(cur(ids.di)).toMatchObject({ week: W43, date: '2026-10-20', start: '09:00', end: '10:00', columnId: ids.c1 });
    expect(slotOf(ids.di)).toBe(DI.id);
    expect(errorsOf(ids.di)).toEqual([]);
    expect(await undoCount()).toBe(before + 1);
    await state().undo();
    expect(cur(ids.di)).toMatchObject({ week: W41, date: DAYS[1] });
  });

  it('time range and clock time: one entry each, the day and the compartment stay', async () => {
    const ids = await board();
    const before = await undoCount();
    expect(await state().moveItem(ids.di, { kind: 'timeRange', timeRangeId: ids.range.id })).toBe(true);
    expect(cur(ids.di)).toMatchObject({ date: DAYS[1], timeRangeId: ids.range.id });
    expect(cur(ids.di)).not.toHaveProperty('start');
    expect(await state().moveItem(ids.di, { kind: 'time', startMin: 14 * 60, durationMin: 45 })).toBe(true);
    expect(cur(ids.di)).toMatchObject({ start: '14:00', end: '14:45' });
    expect(cur(ids.di)).not.toHaveProperty('timeRangeId');
    expect(slotOf(ids.di)).toBe(DI.id);
    expect(errorsOf(ids.di)).toEqual([]);
    expect(await undoCount()).toBe(before + 2);
  });

  it('an undated card has no time range or clock time to take; an unknown id does nothing', async () => {
    const ids = await board();
    expect(await state().moveItem(ids.other, { kind: 'timeRange', timeRangeId: ids.range.id })).toBe(false);
    expect(await state().moveItem(ids.other, { kind: 'time', startMin: 540, durationMin: 60 })).toBe(false);
    expect(await state().moveItem('gone', { kind: 'column', columnId: ids.c2 })).toBe(false);
  });
});

describe('copyItem', () => {
  it('same cell: directly below the original, same title, day, time and compartment; one entry, undo removes it, redo brings it back', async () => {
    const ids = await board();
    const before = await undoCount();
    const copy = (await state().copyItem(ids.di, 'cell'))!;
    expect(copy.id).not.toBe(ids.di);
    expect(cur(copy.id)).toMatchObject({ title: 'di', columnId: ids.c1, week: W41, date: DAYS[1], start: '09:00', end: '10:00' });
    expect(slotOf(copy.id)).toBe(DI.id);
    expect(errorsOf(copy.id)).toEqual([]);
    expect(cellItems(state().items, W41, ids.c1).map((i) => i.id)).toEqual([ids.di, copy.id, ids.other]);
    expect(await undoCount()).toBe(before + 1);
    expect(state().toast?.canUndo).toBe(true);
    await state().undo();
    expect(cur(copy.id)).toBeUndefined();
    expect(cellItems(state().items, W41, ids.c1).map((i) => i.id)).toEqual([ids.di, ids.other]);
    await state().redo();
    expect(cur(copy.id)).toMatchObject({ title: 'di', week: W41 });
  });

  it('next week: the same weekday and time one week on at the end of the column there, still in „Di“', async () => {
    const ids = await board();
    const copy = (await state().copyItem(ids.di, 'nextWeek'))!;
    expect(cur(copy.id)).toMatchObject({ week: W42, date: '2026-10-13', start: '09:00', end: '10:00', columnId: ids.c1 });
    expect(slotOf(copy.id)).toBe(DI.id);
    expect(errorsOf(copy.id)).toEqual([]);
    expect(cur(ids.di)).toMatchObject({ week: W41, date: DAYS[1] });
    // r12fs/fs8 (Anf. 4): the toast names the week
    expect(state().toast?.text).toBe('In KW 42 dupliziert');
  });

  it('the copy is open even when the original is done', async () => {
    const ids = await board();
    await state().toggleItemDone(ids.di);
    expect(cur(ids.di).doneAt).toBeDefined();
    const copy = (await state().copyItem(ids.di, 'cell'))!;
    expect(cur(copy.id)).not.toHaveProperty('doneAt');
  });

  it('documents are hung on the copy, not copied; undo takes copy and links away together, the document stays; redo restores both', async () => {
    const ids = await board();
    const docA = (await state().createDocument({ kind: 'document', markdown: '# A', linkTo: ids.di }))!;
    const docB = (await state().createDocument({ kind: 'note', markdown: 'B', linkTo: ids.di }))!;
    const docsBefore = state().docIndex.size;
    const before = await undoCount();
    const copy = (await state().copyItem(ids.di, 'cell'))!;
    expect(state().docIndex.size).toBe(docsBefore);
    expect((state().docLinks.get(copy.id) ?? []).map((l) => l.documentId)).toEqual([docA, docB]);
    expect((state().docLinks.get(ids.di) ?? []).map((l) => l.documentId)).toEqual([docA, docB]);
    expect(state().docCountByItem.get(copy.id)).toBe(2);
    expect(await undoCount()).toBe(before + 1);
    expect((await getRepository().documents.linksAll()).filter((l) => l.itemId === copy.id)).toHaveLength(2);

    await state().undo();
    expect(state().docLinks.get(copy.id)).toBeUndefined();
    expect(state().docIndex.has(docA) && state().docIndex.has(docB)).toBe(true);
    expect((state().docLinks.get(ids.di) ?? []).length).toBe(2);
    expect((await getRepository().documents.linksAll()).filter((l) => l.itemId === copy.id)).toHaveLength(0);

    await state().redo();
    expect((state().docLinks.get(copy.id) ?? []).map((l) => l.documentId)).toEqual([docA, docB]);
    expect((await getRepository().documents.linksAll()).filter((l) => l.itemId === copy.id)).toHaveLength(2);
  });

  it('written to the repository in one go: after a reload the copy and its links are there', async () => {
    const ids = await board();
    const doc = (await state().createDocument({ kind: 'document', markdown: '# A', linkTo: ids.di }))!;
    const copy = (await state().copyItem(ids.di, 'nextWeek'))!;
    const repo = getRepository();
    useAppStore.setState({ ready: false, items: {}, selectedItemId: undefined });
    await state().init();
    expect(cur(copy.id)).toMatchObject({ week: W42, title: 'di' });
    expect((state().docLinks.get(copy.id) ?? []).map((l) => l.documentId)).toEqual([doc]);
    expect((await repo.allItems()).some((i: Item) => i.id === copy.id)).toBe(true);
  });

  it('a copy that would break I1–I8 is refused with the reason: nothing written, no entry', async () => {
    const ids = await board();
    // the title is at the limit of the validation; a longer original (imported) cannot be copied
    useAppStore.setState({ items: { ...state().items, [ids.di]: { ...cur(ids.di), title: 'x'.repeat(500) } } });
    const before = await undoCount();
    expect(await state().copyItem(ids.di, 'cell')).toBeUndefined();
    expect(await undoCount()).toBe(before);
    expect(state().toast?.text).toMatch(/^Nicht dupliziert/);
    expect(await state().copyItem('gone', 'cell')).toBeUndefined();
  });

  it('a given id is the copy\'s id (the inline title edit opens on it before the write)', async () => {
    const ids = await board();
    const copy = (await state().copyItem(ids.di, 'cell', 'my-copy-id'))!;
    expect(copy.id).toBe('my-copy-id');
    expect(cur('my-copy-id')).toBeDefined();
  });
});
