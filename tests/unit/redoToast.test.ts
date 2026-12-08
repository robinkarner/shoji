// „Wiederholen“ in the toast after an undo (r14-ko, Auftrag runde14-1.1-marke-1 Paket KO requirement 1, KE3; Robin N257): the toast
// „Rückgängig: …“ – after ↶, Strg+Z and „Rückgängig“ in a toast, all the store's undo – has exactly one button, „Wiederholen“, and it
// does what ↷ does (the store's redo). It stands only while that very step is the next one to redo: a new action (a quiet one too), a
// further undo or a redo takes it away. „Wiederholt: …“ has no button, and where no toast came, none comes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { setRepositoryForTests, useAppStore, writesSettled } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const state = () => useAppStore.getState();
const toast = () => state().toast;

beforeEach(async () => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
  setRepositoryForTests(createRepository(createDb(`redo-toast-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  // the idle creation the start scheduled runs first (R14-KW-N1): left to fall into an undo, it waits in the chain behind it, and an
  // action right after that undo then acts behind it (runStaged) – its „at once“ would be a tick later, now and then
  await new Promise((resolve) => setTimeout(resolve, 5));
  await writesSettled();
});
afterEach(() => {
  vi.useRealTimers();
});

async function newItem(title: string): Promise<Item> {
  const item = await state().createItem({ title, columnId: state().columns[0].id, week: state().currentWeek });
  await writesSettled();
  return item;
}

/** A rename of `item` (`quiet`: without a toast, as the details do). */
async function rename(item: Item, title: string, quiet = false): Promise<void> {
  const before = state().items[item.id].title;
  await state().applyAction(`Titel „${title}“`, [{ itemId: item.id, before: { title: before }, after: { title } }], !quiet);
  await writesSettled();
}

describe('„Wiederholen“ in the toast „Rückgängig: …“ (KE3)', () => {
  it('stands after an undo, alone, and brings the step back like ↷; „Wiederholt: …“ has no button', async () => {
    const item = await newItem('Laufen');
    await rename(item, 'Joggen');
    await state().undo();
    expect(state().items[item.id].title).toBe('Laufen');
    expect(toast()).toMatchObject({ text: 'Rückgängig: Titel „Joggen“', canUndo: false, action: { label: 'Wiederholen' } });

    toast()!.action!.run();
    await writesSettled();
    expect(state().items[item.id].title).toBe('Joggen');
    expect(toast()).toMatchObject({ text: 'Wiederholt: Titel „Joggen“', canUndo: false });
    expect(toast()!.action).toBeUndefined();
    // the same step is undoable again and offers the way back again
    await state().undo();
    expect(toast()!.action?.label).toBe('Wiederholen');
  });

  it('after two undos the toast brings back the last one undone', async () => {
    const item = await newItem('A');
    await rename(item, 'B');
    await rename(item, 'C');
    await state().undo();
    const first = toast()!;
    await state().undo();
    expect(state().items[item.id].title).toBe('A');
    expect(toast()!.text).toBe('Rückgängig: Titel „B“');
    expect(toast()!.redoEntryId).not.toBe(first.redoEntryId);
    toast()!.action!.run();
    await writesSettled();
    expect(state().items[item.id].title).toBe('B');
  });

  it('a new action takes the button away at once – also a quiet one, its text stays', async () => {
    const item = await newItem('A');
    await rename(item, 'B');
    await state().undo();
    expect(toast()!.action).toBeDefined();
    const writing = rename(item, 'D', true);
    // at once, not only after the write: the redo stack is void from the action on
    expect(toast()!.text).toBe('Rückgängig: Titel „B“');
    expect(toast()!.action).toBeUndefined();
    expect(toast()!.redoEntryId).toBeUndefined();
    await writing;
    expect(state().canRedo).toBe(false);
    expect(toast()!.action).toBeUndefined();
  });

  it('↷ itself while the toast stands: the step is back, the toast is the one of the redo without a button', async () => {
    const item = await newItem('A');
    await rename(item, 'B');
    await state().undo();
    await state().redo();
    expect(state().items[item.id].title).toBe('B');
    expect(toast()!.text).toBe('Wiederholt: Titel „B“');
    expect(toast()!.action).toBeUndefined();
  });

  it('a step that could not be undone has no button (there is nothing to redo)', async () => {
    const item = await newItem('A');
    await state().deleteColumn(item.columnId, 'delete').catch(() => undefined);
    await writesSettled();
    const column = state().columns[0];
    const it2 = await state().createItem({ title: 'B', columnId: column.id, week: state().currentWeek });
    const other = state().columns[1];
    await state().applyAction('Umkategorisiert', [{ itemId: it2.id, before: { columnId: column.id }, after: { columnId: other.id } }]);
    await writesSettled();
    // a sync took the column the undo leads back to
    useAppStore.setState({ columns: state().columns.filter((c) => c.id !== column.id) });
    await state().undo();
    expect(toast()!.text).toMatch(/^Rückgängig nicht möglich/);
    expect(toast()!.action).toBeUndefined();
  });

  it('an undo without a toast (its element is gone) brings none with a button either', async () => {
    const item = await newItem('A');
    await rename(item, 'B');
    const { [item.id]: _gone, ...rest } = state().items;
    useAppStore.setState({ items: rest, toast: undefined });
    await state().undo();
    expect(toast()).toBeUndefined();
  });
});
