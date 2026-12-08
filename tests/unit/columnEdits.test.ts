// r12s/p12: undoable column edits in the store – move (drag a head, the manager's arrows) and recolour (the palette). Undo puts
// back only the changed fields (a later rename stays), the entry survives a restart (serialized in the undo log), a move that
// changes nothing writes nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Column } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { deserializeUndoPayload, serializeUndoPayload } from '../../src/core/store/undo';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore() {
  const repo = createRepository(createDb(`column-edits-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();
const names = () => [...state().columns].sort((a, b) => a.order - b.order).map((c) => c.name);
const stored = async () => (await getRepository().loadMeta()).columns.sort((a: Column, b: Column) => a.order - b.order);

/** Restart against the same database: the undo stack comes back from the log. */
async function restart() {
  setRepositoryForTests(getRepository());
  useAppStore.setState({ ready: false, toast: undefined });
  await state().init();
}

describe('appStore.moveColumn (r12s/p12)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('moves a column, renumbers without gaps, shows the undo toast; undo and redo restore and repeat', async () => {
    const [a, b, c, d] = state().columns;
    expect(await state().moveColumn(a.id, 2)).toBe(true);
    expect(names()).toEqual([b.name, c.name, a.name, d.name]);
    expect(state().columns.map((x) => x.order)).toEqual([0, 1, 2, 3]);
    expect(state().toast).toMatchObject({ text: 'Spalte verschoben', canUndo: true });
    expect((await stored()).map((x) => x.id)).toEqual([b.id, c.id, a.id, d.id]);
    await state().undo();
    expect(names()).toEqual([a.name, b.name, c.name, d.name]);
    expect((await stored()).map((x) => x.id)).toEqual([a.id, b.id, c.id, d.id]);
    expect(state().toast?.text).toBe('Rückgängig: Spalte verschoben');
    await state().redo();
    expect(names()).toEqual([b.name, c.name, a.name, d.name]);
  });

  it('undo takes back only the order: a rename after the move stays', async () => {
    const [a, b] = state().columns;
    await state().moveColumn(b.id, 0);
    const cur = state().columns.find((x) => x.id === b.id)!;
    await state().putColumn({ ...cur, name: 'Gesundheit' });
    await state().undo();
    expect(names()).toEqual([a.name, 'Gesundheit', ...names().slice(2)]);
    expect(state().columns.find((x) => x.id === b.id)?.name).toBe('Gesundheit');
  });

  it('a move to where the column already is writes nothing and adds no undo entry', async () => {
    const [a] = state().columns;
    const before = (await getRepository().undo.all()).length;
    expect(await state().moveColumn(a.id, 0)).toBe(false);
    expect(await state().moveColumn('gibt-es-nicht', 1)).toBe(false);
    expect((await getRepository().undo.all()).length).toBe(before);
    expect(state().toast).toBeUndefined();
  });

  it('the entry survives a restart and is undone from the log', async () => {
    const [a, b, c, d] = state().columns;
    await state().moveColumn(d.id, 0);
    await restart();
    expect(names()).toEqual([d.name, a.name, b.name, c.name]);
    await state().undo();
    expect(names()).toEqual([a.name, b.name, c.name, d.name]);
  });

  it('undo skips a column removed meanwhile and numbers the rest without gaps', async () => {
    const [a, b, c, d] = state().columns;
    await state().moveColumn(a.id, 3);
    // the moved column disappears outside the undo stack (as a sync would remove it)
    useAppStore.setState({ columns: state().columns.filter((x) => x.id !== c.id) });
    await getRepository().deleteColumn(c.id);
    await state().undo();
    expect(names()).toEqual([a.name, b.name, d.name]);
    expect(state().columns.map((x) => x.order)).toEqual([0, 1, 2]);
  });
});

describe('appStore.setColumnColor (r12s/p12)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('recolours with an undo toast; undo and redo switch the colour, the name stays', async () => {
    const [a] = state().columns;
    expect(a.colorKey).toBe('blue');
    expect(await state().setColumnColor(a.id, 'olive')).toBe(true);
    expect(state().columns.find((x) => x.id === a.id)?.colorKey).toBe('olive');
    expect(state().toast).toMatchObject({ text: 'Spaltenfarbe geändert', canUndo: true });
    expect((await stored()).find((x) => x.id === a.id)?.colorKey).toBe('olive');
    await state().undo();
    expect(state().columns.find((x) => x.id === a.id)?.colorKey).toBe('blue');
    expect((await stored()).find((x) => x.id === a.id)?.colorKey).toBe('blue');
    await state().redo();
    expect(state().columns.find((x) => x.id === a.id)?.colorKey).toBe('olive');
    expect(state().columns.find((x) => x.id === a.id)?.name).toBe(a.name);
  });

  it('the same colour again is no action', async () => {
    const [a] = state().columns;
    expect(await state().setColumnColor(a.id, a.colorKey)).toBe(false);
    expect(state().toast).toBeUndefined();
  });
});

describe('undo payload with column edits', () => {
  it('round-trips through the undo log format', () => {
    const entry = { id: 'u1', at: 1, label: 'Spalte verschoben', patches: [], columnEdits: [{ id: 'c1', before: { order: 0 }, after: { order: 2 } }] };
    expect(deserializeUndoPayload(serializeUndoPayload(entry))).toEqual({ patches: [], columnEdits: entry.columnEdits });
    // an older entry without them stays without them
    expect(deserializeUndoPayload('{"patches":[]}')).toEqual({ patches: [] });
  });
});
