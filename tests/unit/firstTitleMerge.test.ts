// One toast, one undo (r14-gl9, Auftrag runde14-1.1-grundlagen Paket GL9 requirement 2, GPV10): the first title of an item just
// created – before any other action – goes into the entry of its creation (core/store/undoMerge mergeFirstTitle, asked by the
// store's stageAction): no entry „Titel geändert“, no toast of its own, one Strg+Z removes the item, redo brings it back named –
// also after a restart (the log row is amended, UndoManager.amendTop, repository undo.replaceTop).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { freshTitle } from '../../src/core/domain/itemKind';
import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Item, Patch, UndoEntry } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { mergeFirstTitle } from '../../src/core/store/undoMerge';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const week = isoWeekOf('2026-10-09');

const created = (item: Partial<Item> & { id: string }): UndoEntry => ({
  id: 'e1',
  at: 1,
  label: 'Aufgabe angelegt',
  view: 'calendar',
  patches: [{ itemId: item.id, before: { id: undefined }, after: { columnId: 'c', week, sortKey: 'a0', createdAt: 1, updatedAt: 1, ...item } }],
});
const retitle = (itemId: string, from: string, to: string): Patch => ({ itemId, before: { title: from }, after: { title: to } });

describe('mergeFirstTitle', () => {
  it('the first title of a fresh task or appointment goes into its creation: same id, label and view, the title and its time in the item', () => {
    const task = created({ id: 'i1', title: freshTitle('task') });
    expect(mergeFirstTitle(task, 'i1', [retitle('i1', 'Neue Aufgabe', 'Zahnarzt')], 7)).toEqual({
      ...task,
      patches: [{ ...task.patches[0], after: { ...task.patches[0].after, title: 'Zahnarzt', updatedAt: 7 } }],
    });
    const event = created({ id: 'i2', title: freshTitle('event'), kind: 'event', date: '2026-10-09', start: '10:00', end: '11:00' });
    expect(mergeFirstTitle(event, 'i2', [retitle('i2', 'Neuer Termin', 'Zahnarzt')], 7)?.patches[0].after).toMatchObject({ title: 'Zahnarzt', kind: 'event', start: '10:00' });
  });

  it('nothing else merges: another field along, another item, an item created with a name, an entry that created nothing, no patch', () => {
    const task = created({ id: 'i1', title: freshTitle('task') });
    expect(mergeFirstTitle(task, 'i1', [{ itemId: 'i1', before: { title: 'Neue Aufgabe', note: undefined }, after: { title: 'Zahnarzt', note: 'x' } }], 7)).toBeUndefined();
    expect(mergeFirstTitle(task, 'i1', [retitle('i1', 'Neue Aufgabe', 'Zahnarzt'), retitle('other', 'A', 'B')], 7)).toBeUndefined();
    expect(mergeFirstTitle(task, 'other', [retitle('other', 'A', 'B')], 7)).toBeUndefined();
    expect(mergeFirstTitle(created({ id: 'i3', title: 'Angebot' }), 'i3', [retitle('i3', 'Angebot', 'Angebot 2')], 7)).toBeUndefined();
    expect(mergeFirstTitle({ ...task, patches: [retitle('i1', 'A', 'Neue Aufgabe')] }, 'i1', [retitle('i1', 'Neue Aufgabe', 'B')], 7)).toBeUndefined();
    expect(mergeFirstTitle(task, 'i1', [], 7)).toBeUndefined();
    // the title of an appointment that is a task's (a kind changed after the creation is another action anyway)
    expect(mergeFirstTitle(created({ id: 'i4', title: freshTitle('task'), kind: 'event' }), 'i4', [retitle('i4', 'Neue Aufgabe', 'B')], 7)).toBeUndefined();
  });
});

let n = 0;
const state = () => useAppStore.getState();

async function freshStore(): Promise<Repository> {
  const repo = createRepository(createDb(`first-title-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  return repo;
}

async function restart(repo: Repository) {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, toast: undefined });
  await state().init();
}

const labels = async () => (await getRepository().undo.all()).map((e) => e.label);
const fresh = () => state().createItem({ title: freshTitle('task'), columnId: state().columns[0].id, week });
const name = (item: Item, title: string, toast?: boolean) => state().applyAction('Titel geändert', [retitle(item.id, state().items[item.id].title, title)], toast);

describe('store: the first title goes into the creation (GPV10)', () => {
  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
    await freshStore();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('created, then named (the card’s title, with its toast): one entry „Aufgabe angelegt“ that holds the title, its toast stays with its „Rückgängig“; one undo removes the item, redo brings it back named', async () => {
    const item = await fresh();
    const toast = state().toast;
    expect(toast).toMatchObject({ text: 'Aufgabe angelegt', canUndo: true });
    expect(await name(item, 'Zahnarzt')).toBe(true);
    expect(state().items[item.id].title).toBe('Zahnarzt');
    expect(await labels()).toEqual(['Aufgabe angelegt']);
    const [entry] = await getRepository().undo.all();
    expect(entry.id).toBe(toast?.undoEntryId);
    expect(entry.patches[0].after).toMatchObject({ id: item.id, title: 'Zahnarzt' });
    // no toast of its own: the creation's stands, its button bound to the same entry
    expect(state().toast).toMatchObject({ text: 'Aufgabe angelegt', canUndo: true, undoEntryId: toast?.undoEntryId });
    expect(state().undoTop?.label).toBe('Aufgabe angelegt');
    await state().undo();
    expect(state().items[item.id]).toBeUndefined();
    expect(await getRepository().allItems()).toEqual([]);
    expect(await labels()).toEqual([]);
    await state().redo();
    expect(state().items[item.id]?.title).toBe('Zahnarzt');
    expect((await getRepository().allItems()).map((i) => i.title)).toEqual(['Zahnarzt']);
  });

  it('the quiet way (the details’ title, no toast) the same; after a restart the logged entry brings the title back with redo', async () => {
    const repo = getRepository();
    const item = await fresh();
    await name(item, 'Zahnarzt', false);
    expect(await labels()).toEqual(['Aufgabe angelegt']);
    expect(state().toast).toMatchObject({ text: 'Aufgabe angelegt', canUndo: true });
    await restart(repo);
    expect(state().items[item.id]?.title).toBe('Zahnarzt');
    await state().undo();
    expect(state().items[item.id]).toBeUndefined();
    await state().redo();
    expect(state().items[item.id]?.title).toBe('Zahnarzt');
  });

  it('only the first: the next title change is an action of its own', async () => {
    const item = await fresh();
    await name(item, 'Zahnarzt');
    await name(item, 'Zahnarzt Dr. Berg');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Titel geändert']);
    expect(state().toast).toMatchObject({ text: 'Titel geändert', canUndo: true });
    await state().undo();
    expect(state().items[item.id]?.title).toBe('Zahnarzt');
  });

  it('another action between (done, an undo and redo, another creation), a title along with another field: an entry „Titel geändert“ as before', async () => {
    const a = await fresh();
    await state().applyAction('Erledigt', [{ itemId: a.id, before: { doneAt: undefined }, after: { doneAt: 5 } }]);
    await name(a, 'A');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Erledigt', 'Titel geändert']);

    const b = await fresh();
    await state().undo();
    await state().redo();
    await name(b, 'B');
    expect((await labels()).slice(-2)).toEqual(['Aufgabe angelegt', 'Titel geändert']);

    const c = await fresh();
    const d = await fresh();
    await name(c, 'C');
    expect((await labels()).slice(-3)).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'Titel geändert']);
    await name(d, 'D');
    expect((await labels()).slice(-2)).toEqual(['Titel geändert', 'Titel geändert']);

    const e = await fresh();
    await state().applyAction('Details geändert', [{ itemId: e.id, before: { title: freshTitle('task'), note: undefined }, after: { title: 'E', note: 'mit Notiz' } }], false);
    expect((await labels()).slice(-2)).toEqual(['Aufgabe angelegt', 'Details geändert']);
  });

  it('an item created with a name keeps its rename as an entry of its own', async () => {
    const item = await state().createItem({ title: 'Angebot', columnId: state().columns[0].id, week });
    await name(item, 'Angebot schreiben');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Titel geändert']);
  });
});

describe('repository undo.replaceTop', () => {
  it('replaces the newest row when it has the id (its place stays), else nothing', async () => {
    const repo = createRepository(createDb(`replace-top-${n++}`));
    const entry = (id: string, label: string): UndoEntry => ({ id, at: 1, label, patches: [] });
    await repo.undo.push(entry('a', 'A'));
    await repo.undo.push(entry('b', 'B'));
    await repo.undo.replaceTop(entry('b', 'B2'));
    await repo.undo.replaceTop(entry('a', 'A2'));
    expect((await repo.undo.all()).map((e) => `${e.id}:${e.label}`)).toEqual(['a:A', 'b:B2']);
    await repo.undo.push(entry('c', 'C'));
    expect((await repo.undo.pop())?.id).toBe('c');
    expect((await repo.undo.pop())?.label).toBe('B2');
  });
});
