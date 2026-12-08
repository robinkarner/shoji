// r13-u11 (Auftrag runde13-oberflaeche Paket U11) in the store, against an injected Dexie repository (fake-indexeddb) as in
// itemKindStore.test.ts: create, rename, move and remove a label (each ONE undo entry, also in the database); choosing a label
// for an item (only one of its column); removing takes it from the cards in the same entry, undo brings label and cards back; a
// card moved to another column keeps its label stored and shows it again back home; a reload reads the labels.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { ownLabels, priorityPreset, shownLabelOf } from '../../src/core/domain/labels';
import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
const week = isoWeekOf('2026-10-09');

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore() {
  const repo = createRepository(createDb(`labels-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();
const stored = async () => getRepository().labels.list();
const undoLabels = async () => (await getRepository().undo.all()).map((e) => e.label);

describe('appStore: labels per column (r13-u11)', () => {
  let card: Item;
  let uni: string;
  let sport: string;

  beforeEach(async () => {
    await freshStore();
    uni = state().columns[0].id;
    sport = state().columns[1].id;
    card = await state().createItem({ title: 'Statistik-Klausur', columnId: uni, week });
  });

  it('create: at the end of the column, one undo entry, in memory and stored; undo removes it, redo brings it back', async () => {
    const a = await state().createLabel(uni, { name: 'Prüfung' });
    const b = await state().createLabel(uni);
    expect(a).toMatchObject({ name: 'Prüfung', columnId: uni, order: 0, icon: 'star' });
    expect(b).toMatchObject({ name: 'Neue Kategorie', order: 1, icon: 'flag' });
    expect([...state().labels.keys()].sort()).toEqual([a!.id, b!.id].sort());
    expect((await stored()).map((l) => l.id)).toEqual([a!.id, b!.id]);
    expect(await undoLabels()).toContain('Kategorie angelegt');
    await state().undo();
    expect(state().labels.has(b!.id)).toBe(false);
    expect((await stored()).map((l) => l.id)).toEqual([a!.id]);
    await state().redo();
    expect(state().labels.get(b!.id)?.name).toBe('Neue Kategorie');
  });

  it('at most 12 per column (a toast says so)', async () => {
    for (let i = 0; i < 12; i++) await state().createLabel(uni, { name: `E${i}` });
    expect(await state().createLabel(uni, { name: 'Zu viel' })).toBeUndefined();
    expect(state().toast?.text).toBe('Höchstens 12 Kategorien je Spalte');
    expect(await state().createLabel(sport, { name: 'Training' })).toBeDefined();
  });

  it('r13-fk1 (FK1-E3): several at once behind the column’s labels – ONE undo entry and change set; one undo removes all, redo brings them back', async () => {
    const first = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    const entries = (await getRepository().undo.all()).length;
    const made = (await state().createLabels(uni, priorityPreset(3)))!;
    expect(made.map((l) => [l.name, l.icon, l.order, l.shade])).toEqual([
      ['Hoch', 'flag', 1, 9],
      ['Mittel', 'flag', 2, 6],
      ['Niedrig', 'flag', 3, 2],
    ]);
    expect((await getRepository().undo.all()).length, 'one undo entry').toBe(entries + 1);
    expect(state().toast?.text).toBe('3 Kategorien angelegt');
    expect((await stored()).map((l) => l.name)).toEqual(['Prüfung', 'Hoch', 'Mittel', 'Niedrig']);
    await state().undo();
    expect([...state().labels.keys()]).toEqual([first.id]);
    expect((await stored()).map((l) => l.name)).toEqual(['Prüfung']);
    await state().redo();
    expect((await stored()).map((l) => l.name)).toEqual(['Prüfung', 'Hoch', 'Mittel', 'Niedrig']);
  });

  it('r13-fk1: several that do not all fit the 12 write nothing (a toast says so)', async () => {
    for (let i = 0; i < 10; i++) await state().createLabel(uni, { name: `E${i}` });
    expect(await state().createLabels(uni, priorityPreset(3))).toBeUndefined();
    expect(state().toast?.text).toBe('Höchstens 12 Kategorien je Spalte');
    expect(ownLabels(state().labels.values(), uni)).toHaveLength(10);
    expect(await state().createLabels(uni, priorityPreset(2))).toHaveLength(2);
  });

  it('rename and symbol: one entry each; an empty name keeps the old one', async () => {
    const a = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    expect(await state().updateLabel(a.id, { name: '  Klausur ' })).toBe(true);
    expect(state().labels.get(a.id)?.name).toBe('Klausur');
    expect(await state().updateLabel(a.id, { name: '   ' })).toBe(false);
    expect(await state().updateLabel(a.id, { icon: 'graduation-cap' })).toBe(true);
    expect((await stored())[0]).toMatchObject({ name: 'Klausur', icon: 'graduation-cap' });
    await state().undo();
    expect(state().labels.get(a.id)?.icon).toBe('star');
  });

  it('move: one place, the list renumbered', async () => {
    const a = (await state().createLabel(uni, { name: 'A' }))!;
    const b = (await state().createLabel(uni, { name: 'B' }))!;
    expect(await state().moveLabel(b.id, -1)).toBe(true);
    expect(state().labels.get(b.id)?.order).toBe(0);
    expect(state().labels.get(a.id)?.order).toBe(1);
    expect(await state().moveLabel(b.id, -1)).toBe(false);
  });

  it('choose for an item: only a label of its column; the item keeps it in another column and shows it again back home', async () => {
    const a = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    const t = (await state().createLabel(sport, { name: 'Training' }))!;
    expect(await state().setItemLabel(card.id, t.id)).toBe(false);
    expect(await state().setItemLabel(card.id, a.id)).toBe(true);
    expect(state().items[card.id].labelId).toBe(a.id);
    expect(state().toast?.text).toBe('Kategorie: Prüfung');
    expect(shownLabelOf(state().labels, state().items[card.id])?.id).toBe(a.id);
    await state().applyAction('Umkategorisiert', [{ itemId: card.id, before: { columnId: uni }, after: { columnId: sport } }]);
    expect(state().items[card.id].labelId).toBe(a.id);
    expect(shownLabelOf(state().labels, state().items[card.id])).toBeUndefined();
    await state().applyAction('Umkategorisiert', [{ itemId: card.id, before: { columnId: sport }, after: { columnId: uni } }]);
    expect(shownLabelOf(state().labels, state().items[card.id])?.id).toBe(a.id);
    expect(await state().setItemLabel(card.id, null)).toBe(true);
    expect(state().items[card.id].labelId).toBeUndefined();
    expect((await getRepository().allItems()).find((i) => i.id === card.id)?.labelId).toBeUndefined();
  });

  it('remove: the cards lose it in the same entry; undo brings the label and the cards back, also stored', async () => {
    const a = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    const other = await state().createItem({ title: 'Mündlich', columnId: uni, week });
    await state().setItemLabel(card.id, a.id);
    await state().setItemLabel(other.id, a.id);
    expect(await state().deleteLabel(a.id)).toBe(true);
    expect(state().labels.has(a.id)).toBe(false);
    expect(state().items[card.id].labelId).toBeUndefined();
    expect(state().items[other.id].labelId).toBeUndefined();
    // r14-bg (E31, N237; L-78: before „2 Kasterl“)
    expect(state().toast?.text).toBe('Kategorie „Prüfung“ gelöscht · 2 Elemente ohne Kategorie');
    expect(await stored()).toEqual([]);
    await state().undo();
    expect(state().labels.get(a.id)?.name).toBe('Prüfung');
    expect(state().items[card.id].labelId).toBe(a.id);
    expect(state().items[other.id].labelId).toBe(a.id);
    expect((await stored()).map((l) => l.id)).toEqual([a.id]);
    expect((await getRepository().allItems()).filter((i) => i.labelId === a.id).length).toBe(2);
    await state().redo();
    expect(state().items[card.id].labelId).toBeUndefined();
  });

  // r13-g19 (G19-E3, requirement 5): the shade in the store
  it('create stores the default shade of its turn (5, 9, 7 …); an existing label without one is not rewritten', async () => {
    const a = (await state().createLabel(uni, { name: 'A' }))!;
    const b = (await state().createLabel(uni, { name: 'B' }))!;
    const t = (await state().createLabel(sport, { name: 'T' }))!;
    expect([a.shade, b.shade, t.shade]).toEqual([5, 9, 5]);
    const rows = new Map((await stored()).map((l) => [l.id, l.shade]));
    expect([a.id, b.id, t.id].map((id) => rows.get(id))).toEqual([5, 9, 5]);
  });

  it('a new shade: one entry, toast „Kategorie „Prüfung“: Stufe 7“, stored; undo restores the old value – also „absent“', async () => {
    const a = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    // a label of an older stand without a shade (G17: absent = the default)
    const legacy = { ...a, shade: undefined };
    await getRepository().applyChangeSet({ labels: [legacy] });
    useAppStore.setState({ labels: new Map([[a.id, legacy]]) });
    expect(await state().updateLabel(a.id, { shade: 7 })).toBe(true);
    expect(state().labels.get(a.id)?.shade).toBe(7);
    expect(state().toast?.text).toBe('Kategorie „Prüfung“: Stufe 7');
    expect((await stored())[0].shade).toBe(7);
    expect(await undoLabels()).toContain('Kategorie „Prüfung“: Stufe 7');
    await state().undo();
    expect(state().labels.get(a.id)?.shade).toBeUndefined();
    expect((await stored())[0].shade).toBeUndefined();
    await state().redo();
    expect(state().labels.get(a.id)?.shade).toBe(7);
    // the same shade again or one outside 1–10: nothing written
    expect(await state().updateLabel(a.id, { shade: 7 })).toBe(false);
    expect(await state().updateLabel(a.id, { shade: 11 })).toBe(false);
    expect(state().labels.get(a.id)?.shade).toBe(7);
  });

  it('a new shade or removing keeps the later labels’ defaults in the same entry (undo: absent again)', async () => {
    // one second apart: the order of creation is the time (at the same moment the random id would decide)
    const made = [];
    for (const [i, name] of ['A', 'B', 'C'].entries()) {
      vi.setSystemTime(new Date(2026, 9, 9, 12, 0, i + 1));
      made.push((await state().createLabel(uni, { name }))!);
    }
    const [a, b, c] = made;
    // b and c as labels of an older stand without a shade: they show their defaults 9 and 7
    const legacy = new Map(state().labels);
    for (const l of [b, c]) {
      legacy.set(l.id, { ...l, shade: undefined });
      await getRepository().applyChangeSet({ labels: [{ ...l, shade: undefined }] });
    }
    useAppStore.setState({ labels: legacy });
    expect(await state().updateLabel(a.id, { shade: 9 })).toBe(true);
    expect([b.id, c.id].map((id) => state().labels.get(id)?.shade)).toEqual([9, 7]);
    const entries = (await getRepository().undo.all()).filter((e) => e.label === 'Kategorie „A“: Stufe 9');
    expect(entries).toHaveLength(1);
    await state().undo();
    expect([a.id, b.id, c.id].map((id) => state().labels.get(id)?.shade)).toEqual([5, undefined, undefined]);
    // removing b: c keeps 7 (its turn would move up to 9)
    expect(await state().deleteLabel(b.id)).toBe(true);
    expect(state().labels.get(c.id)?.shade).toBe(7);
    expect((await stored()).find((l) => l.id === c.id)?.shade).toBe(7);
    await state().undo();
    expect(state().labels.get(c.id)?.shade).toBeUndefined();
    expect(state().labels.get(b.id)?.name).toBe('B');
  });

  it('r14-kg2 (ME16): a typed name the column has already (case aside) makes no second one and says so; another column may have it', async () => {
    const a = (await state().createLabel(uni, { name: 'Reise' }))!;
    expect(await state().createLabel(uni, { name: 'reise ' })).toBeUndefined();
    expect(state().toast?.text).toBe('Kategorie „Reise“ gibt es schon');
    expect(ownLabels(state().labels.values(), uni).map((l) => l.id)).toEqual([a.id]);
    expect(await state().createLabel(sport, { name: 'REISE' })).toMatchObject({ name: 'REISE', columnId: sport });
  });

  it('r14-kg2 (ME16): a typed name – the toast names the label and its column, one undo entry with „Rückgängig“, no column', async () => {
    const columns = state().columns.length;
    const a = (await state().createLabel(uni, { name: '  Reise  ' }))!;
    expect(a.name).toBe('Reise');
    const column = state().columns.find((c) => c.id === uni)!.name;
    expect(state().toast).toMatchObject({ text: `Kategorie „Reise“ in „${column}“ angelegt`, canUndo: true });
    expect((await undoLabels()).filter((l) => l.startsWith('Kategorie'))).toEqual([`Kategorie „Reise“ in „${column}“ angelegt`]);
    expect(state().columns).toHaveLength(columns);
    await state().undo();
    expect(state().labels.has(a.id)).toBe(false);
    // an empty typed name makes nothing and says nothing
    useAppStore.setState({ toast: undefined });
    expect(await state().createLabel(uni, { name: '   ' })).toBeUndefined();
    expect(state().labels.size).toBe(0);
  });

  it('r14-kg2 (ME16): at 12 a typed name says the limit – a name the column has already says that it exists', async () => {
    for (let i = 0; i < 12; i++) await state().createLabel(uni, { name: `E${i}` });
    expect(await state().createLabel(uni, { name: 'Reise' })).toBeUndefined();
    expect(state().toast?.text).toBe('Höchstens 12 Kategorien je Spalte');
    expect(await state().createLabel(uni, { name: 'e3' })).toBeUndefined();
    expect(state().toast?.text).toBe('Kategorie „E3“ gibt es schon');
  });

  it('a reload reads the labels', async () => {
    const a = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    await state().setItemLabel(card.id, a.id);
    // a new start on the same database: memory empty, then loaded
    setRepositoryForTests(getRepository());
    useAppStore.setState({ ready: false, items: {}, labels: new Map() });
    await state().init();
    expect(state().labels.get(a.id)?.name).toBe('Prüfung');
    expect(shownLabelOf(state().labels, state().items[card.id])?.name).toBe('Prüfung');
  });
});
