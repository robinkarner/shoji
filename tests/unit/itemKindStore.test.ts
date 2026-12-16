// r13-u6 (Auftrag runde13-oberflaeche U6, U-E10) in the store, against an injected Dexie repository (fake-indexeddb) as in
// appStore.test.ts: setItemKind writes kind and check in ONE undo entry (undo and redo bring both back, also from the database),
// the toast says when the check went; toggleItemDone leaves an appointment alone with the quiet toast; a new item is a task;
// „Erledigte ausblenden“ keeps appointments in the board's cells; the key K.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { effectiveSlotId } from '../../src/core/domain/slots';
import type { Column, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { boardInsertKey, FRESH_ITEM_TITLE, getRepository, keyboardCommand, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useTitleEdit } from '../../src/ui/state/itemUi';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
const TODAY = '2026-10-09';
const week = isoWeekOf(TODAY);

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore() {
  const repo = createRepository(createDb(`kind-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();

describe('appStore: setItemKind (r13-u6 – detail card, menus, details switch, key K)', () => {
  let item: Item;

  beforeEach(async () => {
    await freshStore();
    item = await state().createItem({ title: 'Zahnarzt', columnId: state().columns[0].id, week, date: '2026-10-08', start: '09:00', end: '10:00' });
  });

  const now = () => state().items[item.id];
  const stored = async () => (await getRepository().allItems()).find((i) => i.id === item.id);
  const labels = async () => (await getRepository().undo.all()).map((e) => e.label);

  it('a new item is a task', () => {
    expect(now().kind).toBeUndefined();
  });

  it('a done task becomes an appointment in ONE undo entry without its check; undo and redo bring both back, also stored', async () => {
    await state().toggleItemDone(item.id);
    expect(now().doneAt).toBeDefined();
    const doneAt = now().doneAt;
    expect(await state().setItemKind(item.id)).toBe(true);
    expect(now().kind).toBe('event');
    expect(now().doneAt).toBeUndefined();
    expect(state().toast).toMatchObject({ text: 'Als Termin – nicht mehr erledigt', canUndo: true });
    expect(await stored()).toMatchObject({ kind: 'event' });
    expect((await stored())?.doneAt).toBeUndefined();
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Erledigt', 'Als Termin – nicht mehr erledigt']);
    await state().undo();
    expect(now().kind).toBeUndefined();
    expect(now().doneAt).toBe(doneAt);
    expect((await stored())?.kind).toBeUndefined();
    expect((await stored())?.doneAt).toBe(doneAt);
    await state().redo();
    expect(now().kind).toBe('event');
    expect(now().doneAt).toBeUndefined();
  });

  it('toggles back and forth; a chosen kind the item already has writes nothing', async () => {
    expect(await state().setItemKind(item.id, 'event')).toBe(true);
    expect(state().toast?.text).toBe('Als Termin');
    expect(await state().setItemKind(item.id, 'event')).toBe(false);
    expect(await state().setItemKind(item.id)).toBe(true);
    expect(now().kind).toBeUndefined();
    expect(state().toast?.text).toBe('Als Aufgabe');
    expect(await state().setItemKind('it-missing')).toBe(false);
  });

  it('without toast (the details’ switch): written with an undo entry, no toast', async () => {
    useAppStore.setState({ toast: undefined });
    expect(await state().setItemKind(item.id, 'event', false)).toBe(true);
    expect(state().toast).toBeUndefined();
    expect(state().canUndo).toBe(true);
  });

  it('an appointment is never checked: D (toggleItemDone) writes nothing and says so quietly (no undo)', async () => {
    await state().setItemKind(item.id, 'event');
    const entries = (await labels()).length;
    expect(await state().toggleItemDone(item.id)).toBe(false);
    expect(now().doneAt).toBeUndefined();
    expect(state().toast).toMatchObject({ text: 'Termine werden nicht abgehakt' });
    expect(state().toast?.canUndo).toBeFalsy();
    expect((await labels()).length).toBe(entries);
  });

  it('„Erledigte ausblenden“: the board’s insert keys count an appointment as shown, even one with a check (an old copy)', async () => {
    const other = await state().createItem({ title: 'Laufen', columnId: item.columnId, week });
    await state().setItemKind(item.id, 'event');
    useAppStore.setState({ items: { ...state().items, [item.id]: { ...now(), doneAt: 7 } } });
    const items = state().items;
    // index 1 of the shown cell = between the appointment and „Laufen“ – as in the full cell; were the appointment hidden, index 1
    // would be the end of the cell
    const shown = boardInsertKey(items, true, week, item.columnId, 'x-new', 1);
    const all = boardInsertKey(items, false, week, item.columnId, 'x-new', 1);
    expect(shown.sortKey).toBe(all.sortKey);
    expect(shown.sortKey > items[item.id].sortKey && shown.sortKey < items[other.id].sortKey).toBe(true);
  });
});

// r13-g11 (G11-E5): „+ Termin“ creates an appointment the same way „+ Aufgabe“ creates a task – title marked in its card, one undo
// entry; in a column with compartments both in none („Allgemein“, FS-E5), in a project both in the first stage
describe('appStore: addFreshItem with a kind (r13-g11)', () => {
  const T = new Date(2026, 9, 9, 12, 0, 0).getTime();
  const PLAN = { id: 'p1', label: 'Plan' };
  const DONE = { id: 'p3', label: 'Done' };
  const columns: Column[] = [
    { id: 'c', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T, updatedAt: T },
    { id: 'f', name: 'Sport', colorKey: 'green', order: 1, slots: [{ id: 'mo', label: 'Mo', weekday: 1 }], slotMode: 'weekdays', createdAt: T, updatedAt: T },
    { id: 'p', name: 'Projekt', colorKey: 'violet', order: 2, slots: [PLAN, { id: 'p2', label: 'Do' }, DONE], slotMode: 'stages', createdAt: T, updatedAt: T },
  ];

  beforeEach(async () => {
    const repo = createRepository(createDb(`kind-fresh-${n++}`));
    await repo.putColumns(columns);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
  });

  const labels = async () => (await getRepository().undo.all()).map((e) => e.label);

  it('„+ Termin“: an appointment titled „Neuer Termin“, its title open in the card, stored with its kind, one undo entry', async () => {
    const created = await state().addFreshItem(week, 'c', 'inline', undefined, 'event');
    expect(created).toMatchObject({ title: 'Neuer Termin', kind: 'event', columnId: 'c', week });
    expect(useTitleEdit.getState()).toMatchObject({ editingId: created!.id, freshId: created!.id });
    expect((await getRepository().allItems()).find((i) => i.id === created!.id)?.kind).toBe('event');
    // r14-gf17 (GF17 requirement 5, K13): the entry and its toast name the kind
    expect(await labels()).toEqual(['Termin angelegt']);
    expect(state().toast?.text).toBe('Termin angelegt');
    await state().undo();
    expect(state().items[created!.id]).toBeUndefined();
  });

  it('„+ Aufgabe“ (and without a kind): a task titled „Neue Aufgabe“ = FRESH_ITEM_TITLE', async () => {
    const task = await state().addFreshItem(week, 'c', 'inline', undefined, 'task');
    const plain = await state().addFreshItem(week, 'c', 'inline');
    for (const it of [task, plain]) {
      expect(it?.title).toBe('Neue Aufgabe');
      expect(it?.kind).toBeUndefined();
    }
    expect(FRESH_ITEM_TITLE).toBe('Neue Aufgabe');
  });

  it('a column with compartments: both in none („Allgemein“); a project: both in the first stage, never in the last', async () => {
    const event = await state().addFreshItem(week, 'f', 'inline', undefined, 'event');
    const task = await state().addFreshItem(week, 'f', 'inline', undefined, 'task');
    for (const it of [event, task]) {
      expect(it?.slotId).toBeUndefined();
      expect(effectiveSlotId(state().items[it!.id], columns[1])).toBeUndefined();
    }
    const inProject = await state().addFreshItem(week, 'p', 'inline', undefined, 'event');
    const taskInProject = await state().addFreshItem(week, 'p', 'inline', undefined, 'task');
    expect(effectiveSlotId(state().items[inProject!.id], columns[2])).toBe(PLAN.id);
    expect(effectiveSlotId(state().items[taskInProject!.id], columns[2])).toBe(PLAN.id);
    // Umschalt+N from a card in „Done“ hands its stage over (the board's N way): the appointment still stands in the first
    const fromDone = await state().addFreshItem(week, 'p', 'inline', DONE.id, 'event');
    expect(effectiveSlotId(state().items[fromDone!.id], columns[2])).toBe(PLAN.id);
  });
});

describe('keyboardCommand: Umschalt+N (r13-g11, G11-E6)', () => {
  const key = (k: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });

  it('Umschalt+N creates an appointment, N a task; held once; with Strg/Cmd or while lifting nothing', () => {
    expect(keyboardCommand(key('N', { shiftKey: true }), false)).toEqual({ kind: 'createEvent' });
    expect(keyboardCommand(key('n', { shiftKey: true }), false)).toEqual({ kind: 'createEvent' }); // caps lock with Shift
    expect(keyboardCommand(key('n'), false)).toEqual({ kind: 'create' });
    expect(keyboardCommand(key('N', { shiftKey: true, repeat: true }), false)).toEqual({ kind: 'swallow' });
    expect(keyboardCommand(key('N', { shiftKey: true, ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('N', { shiftKey: true, metaKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('N', { shiftKey: true, altKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('N', { shiftKey: true }), true)).toBeUndefined();
  });
});

describe('keyboardCommand: K (r13-u6)', () => {
  const key = (k: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });

  it('K and k switch the kind; a held key switches once; with a modifier or while lifting nothing', () => {
    expect(keyboardCommand(key('k'), false)).toEqual({ kind: 'itemKind' });
    expect(keyboardCommand(key('K'), false)).toEqual({ kind: 'itemKind' });
    expect(keyboardCommand(key('k', { repeat: true }), false)).toEqual({ kind: 'swallow' });
    expect(keyboardCommand(key('k', { ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('k', { shiftKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('k'), true)).toBeUndefined();
  });
});
