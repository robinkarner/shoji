// r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF Abnahme (a), E32; Robin N257 „Kategorien … wenn man einen Termin erstellt hat, auch
// erstellen können dort“): the store action „Kategorie anlegen und wählen“ (createItemLabel) against an injected Dexie repository
// (fake-indexeddb) as in labelStore.test.ts – the name rules of labels.ts (empty: nothing; too long: cut to 24; the same name, case
// aside: the existing one chosen; the 13th: nothing, a toast), ONE undo entry for the label and the choice (undo takes both back,
// redo brings both), and on a routine's week item one entry for label, choice and series (undo takes all three back).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { labelForName, ownLabels, sameLabelName } from '../../src/core/domain/labels';
import { LABEL_NAME_MAX_CHARS } from '../../src/core/domain/limits';
import type { Item, Label, Recurrence } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
// Friday 2026-10-09 (2026-W41), like the web specs
const TODAY = '2026-10-09';
const WEEK = isoWeekOf(TODAY);
const MONDAY = '2026-10-05';
const T0 = new Date(2026, 9, 9, 12, 0, 0).getTime();

beforeEach(() => {
  vi.setSystemTime(new Date(T0));
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();
const entries = async () => (await getRepository().undo.all()).map((e) => e.label);
const stored = async () => getRepository().labels.list();
const EMPTY = { ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, labels: new Map(), recurrences: new Map(), recurrenceDays: new Map(), seriesSections: new Map(), seriesDays: new Map() };

async function freshStore(rules: Recurrence[] = []) {
  // the idle creation a test's last undo scheduled runs first, on its own data
  await new Promise((resolve) => setTimeout(resolve, 5));
  const dbName = `label-at-item-${n++}`;
  const repo = createRepository(createDb(dbName));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  if (rules.length) {
    await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })) });
    const again = createRepository(createDb(dbName));
    useAppStore.setState(EMPTY);
    setRepositoryForTests(again);
    await state().init();
    await state().ensureRecurringWeeks();
  }
  return { columnId, other: state().columns[1].id };
}

const label = (over: Partial<Label>): Label => ({ id: 'l', name: 'Sport', icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 1, ...over });

describe('core: labelForName (r14-kf, E32)', () => {
  const own = [label({ id: 'a', name: 'Prüfung' }), label({ id: 'b', name: 'Abgabe', order: 1, icon: 'flag' })];

  it('an empty name (spaces only) stands for nothing', () => {
    expect(labelForName(own, 'c1', '   ', 'n', 5)).toBeUndefined();
  });

  it('the same name, case and spaces aside, is the column’s label – none made', () => {
    expect(sameLabelName('  prüfung ', 'Prüfung')).toBe(true);
    expect(labelForName(own, 'c1', ' PRÜFUNG  ', 'n', 5)).toEqual({ label: own[0], made: false });
    // a label for every column is part of the column's choice
    const everywhere = label({ id: 'g', name: 'Wichtig', columnId: undefined });
    expect(labelForName([...own, everywhere], 'c1', 'wichtig', 'n', 5)).toEqual({ label: everywhere, made: false });
    // another column's label of the same name is not
    expect(labelForName([label({ id: 'x', name: 'Lesen', columnId: 'c2' })], 'c1', 'Lesen', 'n', 5)).toMatchObject({ made: true });
  });

  it('a new name makes a label at the end with the first free symbol; too long is cut to 24 characters', () => {
    const long = 'Eine sehr lange Kategorie mit vielen Wörtern';
    const out = labelForName(own, 'c1', long, 'n', 5);
    expect(out).toMatchObject({ made: true, label: { id: 'n', columnId: 'c1', order: 2, createdAt: 5 } });
    const made = (out as { label: Label }).label;
    expect(Array.from(made.name).length).toBe(LABEL_NAME_MAX_CHARS);
    expect(made.name).toBe(Array.from(long).slice(0, 24).join('').trim());
    expect(made.icon).not.toBe('star');
    expect(made.icon).not.toBe('flag');
  });

  it('a column with 12 labels of its own: a new name is „full“, an existing name is still chosen', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => label({ id: `k${i}`, name: `K${i}`, order: i }));
    expect(labelForName(twelve, 'c1', 'Neu', 'n', 5)).toBe('full');
    expect(labelForName(twelve, 'c1', 'k3', 'n', 5)).toEqual({ label: twelve[3], made: false });
  });
});

describe('appStore: createItemLabel (r14-kf, E32, Abnahme (a))', () => {
  let card: Item;
  let uni: string;

  beforeEach(async () => {
    ({ columnId: uni } = await freshStore());
    card = await state().createItem({ title: 'Statistik-Klausur', columnId: uni, week: WEEK });
  });

  it('makes the label and chooses it – ONE undo entry; undo takes label and choice back, redo brings both, also stored', async () => {
    const before = (await entries()).length;
    expect(await state().createItemLabel(card.id, 'Prüfung')).toBe(true);
    const made = ownLabels(state().labels.values(), uni);
    expect(made.map((l) => l.name)).toEqual(['Prüfung']);
    expect(state().items[card.id].labelId).toBe(made[0].id);
    expect((await entries()).length - before, 'one undo entry').toBe(1);
    expect((await entries()).at(-1)).toBe('Kategorie „Prüfung“ angelegt');
    expect(state().toast?.text).toBe('Kategorie „Prüfung“ angelegt');
    expect((await stored()).map((l) => l.name)).toEqual(['Prüfung']);
    expect((await getRepository().allItems()).find((i) => i.id === card.id)?.labelId).toBe(made[0].id);

    await state().undo();
    expect(state().labels.size).toBe(0);
    expect(state().items[card.id].labelId).toBeUndefined();
    expect(await stored()).toEqual([]);
    expect((await getRepository().allItems()).find((i) => i.id === card.id)?.labelId).toBeUndefined();

    await state().redo();
    expect(state().labels.get(made[0].id)?.name).toBe('Prüfung');
    expect(state().items[card.id].labelId).toBe(made[0].id);
    expect((await stored()).map((l) => l.id)).toEqual([made[0].id]);
  });

  it('an empty name writes nothing (no entry, no new toast)', async () => {
    const before = (await entries()).length;
    const toast = state().toast?.seq;
    expect(await state().createItemLabel(card.id, '  ')).toBe(false);
    expect(state().labels.size).toBe(0);
    expect((await entries()).length).toBe(before);
    expect(state().toast?.seq).toBe(toast);
  });

  it('too long: cut to 24 characters', async () => {
    await state().createItemLabel(card.id, 'Wiederholungsprüfung im Sommersemester');
    const [made] = ownLabels(state().labels.values(), uni);
    expect(made.name).toBe('Wiederholungsprüfung im');
    expect(Array.from(made.name).length).toBeLessThanOrEqual(LABEL_NAME_MAX_CHARS);
  });

  it('the same name, case aside, chooses the existing label – no second one', async () => {
    const existing = (await state().createLabel(uni, { name: 'Prüfung' }))!;
    expect(await state().createItemLabel(card.id, 'PRÜFUNG')).toBe(true);
    expect(ownLabels(state().labels.values(), uni).map((l) => l.id)).toEqual([existing.id]);
    expect(state().items[card.id].labelId).toBe(existing.id);
    expect(state().toast?.text).toBe('Kategorie: Prüfung');
    // chosen already: nothing more
    const before = (await entries()).length;
    expect(await state().createItemLabel(card.id, 'prüfung')).toBe(false);
    expect((await entries()).length).toBe(before);
  });

  it('the 13th: nothing made, the toast „Höchstens 12 Kategorien je Spalte“; an existing name is still chosen', async () => {
    for (let i = 0; i < 12; i++) await state().createLabel(uni, { name: `K${i}` });
    const before = (await entries()).length;
    expect(await state().createItemLabel(card.id, 'Dreizehn')).toBe(false);
    expect(ownLabels(state().labels.values(), uni)).toHaveLength(12);
    expect(state().items[card.id].labelId).toBeUndefined();
    expect(state().toast?.text).toBe('Höchstens 12 Kategorien je Spalte');
    expect((await entries()).length).toBe(before);
    expect(await state().createItemLabel(card.id, 'k5')).toBe(true);
    expect(state().labels.get(state().items[card.id].labelId!)?.name).toBe('K5');
  });
});

describe('appStore: createItemLabel on a routine’s week item (r14-kf Abnahme (a))', () => {
  const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Meditieren', columnId: 'c', counts: true, unit: 'day', every: 1, from: MONDAY, createdAt: T0, updatedAt: T0, ...over });
  const weekItemsOf = (seriesId: string) => Object.values(state().items).filter((i) => i.recurrenceId === seriesId);

  it('ONE entry: label, choice and the whole series; undo takes all three back, redo brings them', async () => {
    const { columnId } = await freshStore([daily()]);
    const id = weekItemId('r1', WEEK);
    expect(weekItemsOf('r1').length).toBeGreaterThan(1);
    const before = (await entries()).length;
    expect(await state().createItemLabel(id, 'Gesundheit')).toBe(true);
    expect((await entries()).length - before, 'one undo entry').toBe(1);
    const [made] = ownLabels(state().labels.values(), columnId);
    expect(made.name).toBe('Gesundheit');
    expect(weekItemsOf('r1').every((i) => i.labelId === made.id)).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].labelId).toBe(made.id);
    expect((await getRepository().recurrences.list())[0].labelId).toBe(made.id);
    expect((await stored()).map((l) => l.id)).toEqual([made.id]);

    await state().undo();
    expect(state().labels.size).toBe(0);
    expect(weekItemsOf('r1').every((i) => i.labelId === undefined)).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].labelId).toBeUndefined();
    expect((await getRepository().recurrences.list())[0].labelId).toBeUndefined();
    expect(await stored()).toEqual([]);

    await state().redo();
    expect(state().labels.get(made.id)?.name).toBe('Gesundheit');
    expect(weekItemsOf('r1').every((i) => i.labelId === made.id)).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].labelId).toBe(made.id);
  });
});
