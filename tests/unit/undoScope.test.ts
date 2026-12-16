// One undo model for all views and kinds (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 5; C-E2, C-E12):
// - serialization: every composition of an entry survives serialize → deserialize (sections, view), the old formats are read,
//   an unknown view reads as 'board', broken section rows are dropped;
// - UndoManager: without an applySections hook the single hooks apply an entry as before, an entry with a C-E12 section is
//   refused (nothing popped); with the hook it gets the whole entry in both directions – also after a reload from the log;
// - store: an entry carries the visible view; undo and redo of an entry of another view switch there first (through the
//   injected navigator), then apply, and name the view in the toast; in the same view nothing switches.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Canvas, CanvasCard, CanvasEdge, Document, Item, Label, Recurrence, RecurrenceDay, UndoEntry, ViewKey } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { deserializeUndoPayload, serializeUndoPayload, storedViewKey, UndoManager } from '../../src/core/store/undo';
import { noteActiveView, setViewNavigator } from '../../src/ui/app/views';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const week = isoWeekOf('2026-10-09');

const item = (id: string, title = id): Item => ({ id, title, columnId: 'c1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 });
const doc = (id: string, markdown: string): Document => ({ id, title: id, markdown, createdAt: 1, updatedAt: 2 });
const canvas = (id: string, title = 'Allgemein'): Canvas => ({ id, title, order: 0, createdAt: 1, updatedAt: 1 });
const card = (id: string, over: Partial<CanvasCard> = {}): CanvasCard => ({ id, canvasId: 'cv', kind: 'note', refId: 'd', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1, ...over });
// r13-u5w1: rows of the plain sections of data stage v6
const rec = (id: string, over: Partial<Recurrence> = {}): Recurrence => ({ id, seriesId: id, title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [1], from: '2026-10-05', createdAt: 1, updatedAt: 1, ...over });
const day = (seriesId: string, key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: `${seriesId}~${key}`, seriesId, key, updatedAt: 1, ...over });
const label = (id: string): Label => ({ id, name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 1 });
const edge = (id: string): CanvasEdge => ({ id, canvasId: 'cv', fromCardId: 'cv~doc~a', toCardId: 'cv~doc~b', ends: 'end', createdAt: 1, updatedAt: 1 });

/** Every composition the log has to carry, old kinds and C-E12 sections, each with a view. */
const COMPOSITIONS: Record<string, Omit<UndoEntry, 'id' | 'at' | 'label'>> = {
  patch: { patches: [{ itemId: 'a', before: { title: 'A' }, after: { title: 'B' } }], view: 'calendar' },
  delete: { patches: [], kind: 'delete', items: [item('a')], itemDocuments: [{ itemId: 'a', documentId: 'd', sort: 0 }], view: 'board' },
  meta: { patches: [], meta: { columns: [{ id: 'c1', name: 'C', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 }] } },
  settings: { patches: [], kind: 'settings', settings: { before: { hiddenColumnIds: [] }, after: { hiddenColumnIds: ['c1'] } }, view: 'library' },
  ranges: { patches: [], rangeEdits: [{ before: null, after: { id: 'r', name: 'R', from: '08:00', to: '09:00', order: 0 } }] },
  columns: { patches: [], columnEdits: [{ id: 'c1', before: { order: 0 }, after: { order: 1 } }], view: 'board' },
  documents: { patches: [], documents: [{ id: 'd', before: null, after: doc('d', '# Neu') }, { id: 'e', before: doc('e', 'x'), after: null }], view: 'library' },
  documentLinks: { patches: [], documentLinks: [{ id: 'a:d', before: null, after: { itemId: 'a', documentId: 'd', sort: 0 } }], view: 'library' },
  canvases: { patches: [], canvases: [{ id: 'cv', before: canvas('cv'), after: canvas('cv', 'Projekte') }], view: 'canvas' },
  canvasCards: { patches: [], canvasCards: [{ id: 'k', before: null, after: card('k', { x: 16, y: 24, height: 120 }) }], view: 'canvas' },
  recurrences: { patches: [], recurrences: [{ id: 'rr', before: rec('rr'), after: null }], view: 'board' },
  recurrenceDays: { patches: [], recurrenceDays: [{ id: 'rr~2026-10-05', before: null, after: day('rr', '2026-10-05', { doneAt: 5 }) }], view: 'board' },
  labels: { patches: [], labels: [{ id: 'l1', before: null, after: label('l1') }], view: 'board' },
  canvasEdges: { patches: [], canvasEdges: [{ id: 'e1', before: edge('e1'), after: null }], view: 'canvas' },
  everything: {
    patches: [{ itemId: 'n', before: { id: undefined }, after: item('n') as Partial<Item> }],
    documents: [{ id: 'd', before: doc('d', 'a'), after: doc('d', 'b') }],
    documentLinks: [{ id: 'n:d', before: null, after: { itemId: 'n', documentId: 'd', sort: 0 } }],
    canvases: [{ id: 'cv', before: null, after: canvas('cv') }],
    canvasCards: [{ id: 'k', before: null, after: card('k') }],
    recurrences: [{ id: 'rr', before: null, after: rec('rr') }],
    recurrenceDays: [{ id: 'rr~2026-W41', before: null, after: day('rr', '2026-W41', { skipped: true }) }],
    labels: [{ id: 'l1', before: label('l1'), after: null }],
    canvasEdges: [{ id: 'e1', before: null, after: edge('e1') }],
    view: 'canvas',
  },
};

describe('undo payload (C-E12 (2))', () => {
  for (const [name, body] of Object.entries(COMPOSITIONS)) {
    it(`round-trips the composition "${name}"`, () => {
      const entry: UndoEntry = { id: 'u', at: 1, label: name, ...body };
      const back = deserializeUndoPayload(serializeUndoPayload(entry));
      // the creation patch writes „id: undefined“ as null (applyPatch deletes on both) – compare after the same JSON step
      const expected = JSON.parse(JSON.stringify({ ...body, patches: body.patches }, (_k, v: unknown) => (v === undefined ? null : v))) as typeof body;
      expect(back).toEqual(expected);
    });
  }

  it('reads the old formats: a bare patch list, an object without view or sections', () => {
    expect(deserializeUndoPayload('[{"itemId":"x","before":{},"after":{"title":"y"}}]')).toEqual({ patches: [{ itemId: 'x', before: {}, after: { title: 'y' } }] });
    const old = '{"patches":[],"kind":"delete","items":[],"itemDocuments":[]}';
    const back = deserializeUndoPayload(old);
    expect(back.view).toBeUndefined();
    expect(back.kind).toBe('delete');
    expect(back.documents).toBeUndefined();
  });

  // r14-ph (requirement 7, ADR 0025): `photos` is a key now; a version before it (the five keys of 1.0) reads it as the week
  // board – storedViewKey's rule with that version's list – and no data is lost (the entry keeps its patches)
  it('reads „photos“ (r14-ph); an older version with the five keys reads it as the week board', () => {
    expect(storedViewKey('photos')).toBe('photos');
    expect(deserializeUndoPayload(JSON.stringify({ patches: [], view: 'photos' })).view).toBe('photos');
    const fiveKeys = ['calendar', 'board', 'dayplan', 'canvas', 'library'] as const;
    expect(storedViewKey('photos', fiveKeys)).toBe('board');
    for (const k of fiveKeys) expect(storedViewKey(k, fiveKeys)).toBe(k);
  });

  it('maps an unknown or broken view to board and drops broken section rows', () => {
    for (const v of ['pinnwand', 'dateien', 'Board', 7, null, {}]) {
      expect(deserializeUndoPayload(JSON.stringify({ patches: [], view: v })).view).toBe('board');
      expect(storedViewKey(v)).toBe('board');
    }
    const json = JSON.stringify({ patches: [], documents: [{ id: 'ok', before: null, after: { id: 'ok' } }, { id: 3, before: null, after: null }, { id: 'x', after: null }, 'junk'], canvases: 'nope' });
    const back = deserializeUndoPayload(json);
    expect(back.documents).toEqual([{ id: 'ok', before: null, after: { id: 'ok' } }]);
    expect(back.canvases).toBeUndefined();
  });

  it('writes no empty sections and no view when the entry has none', () => {
    const json = serializeUndoPayload({ id: 'u', at: 1, label: 'l', patches: [], documents: [], canvases: [] });
    expect(JSON.parse(json)).toEqual({ patches: [] });
  });
});

describe('UndoManager with sections (C-E12 (4))', () => {
  const entryWithSections = (): UndoEntry => ({ id: 'u1', at: 1, label: 'Karte verschoben', patches: [], canvasCards: [{ id: 'k', before: card('k'), after: card('k', { x: 40 }) }], view: 'canvas' });

  it('without applySections refuses an entry with a section and keeps it on the stack', async () => {
    const repo = createRepository(createDb(`undo-scope-${n++}`));
    const applyPatches = vi.fn();
    const manager = new UndoManager(repo, { applyPatches });
    await manager.push(entryWithSections());
    await expect(manager.undo()).rejects.toThrow(/Abschnitten/);
    expect(applyPatches).not.toHaveBeenCalled();
    expect(manager.peek()?.id).toBe('u1');
    expect(await repo.undo.all()).toHaveLength(1);
  });

  it('with applySections passes the whole entry in both directions, also after a reload from the log', async () => {
    const repo = createRepository(createDb(`undo-scope-${n++}`));
    await new UndoManager(repo, { applyPatches: () => undefined }).push(entryWithSections());
    // reload: a new manager reads the log
    const calls: [string, string | undefined, number][] = [];
    const reloaded = new UndoManager(repo, {
      applyPatches: () => undefined,
      applySections: (e, direction) => void calls.push([direction, e.view, e.canvasCards?.[0]?.after?.x as number]),
    });
    await reloaded.load();
    expect(reloaded.peek()).toMatchObject({ view: 'canvas', canvasCards: [{ id: 'k', after: { x: 40 } }] });
    await reloaded.undo();
    await reloaded.redo();
    expect(calls).toEqual([
      ['undo', 'canvas', 40],
      ['redo', 'canvas', 40],
    ]);
  });

  it('without applySections applies the old kinds through the single hooks in the old order', async () => {
    const repo = createRepository(createDb(`undo-scope-${n++}`));
    const order: string[] = [];
    const manager = new UndoManager(repo, {
      applyPatches: (p) => void order.push(`patches ${p.length}`),
      restoreMeta: () => void order.push('restoreMeta'),
      deleteMeta: () => void order.push('deleteMeta'),
      restoreItems: () => void order.push('restoreItems'),
      deleteItems: () => void order.push('deleteItems'),
      setColumnFields: () => void order.push('columns'),
    });
    await manager.push({ id: 'u', at: 1, label: 'Spalte gelöscht', kind: 'delete', patches: [], items: [item('a')], meta: { columns: [] }, columnEdits: [{ id: 'c1', before: { order: 0 }, after: { order: 1 } }] });
    await manager.undo();
    await manager.redo();
    expect(order).toEqual(['restoreMeta', 'restoreItems', 'columns', 'patches 0', 'patches 0', 'columns', 'deleteItems', 'deleteMeta']);
  });
});

// The store reads the log after the first frame (P15B-B6): a push or an undo can arrive while it is still being read.
describe('UndoManager while the log is being read (P15B-B6)', () => {
  /** A repository whose undo.all waits until release(): the log read after the first frame, still running. */
  async function slowLog() {
    const repo = createRepository(createDb(`undo-load-${n++}`));
    await new UndoManager(repo, { applyPatches: () => undefined }).push({ id: 'old', at: 1, label: 'alt', patches: [] });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const all = repo.undo.all;
    const slow = { ...repo, undo: { ...repo.undo, all: async () => (await gate, all()) } };
    const applied: string[] = [];
    const manager = new UndoManager(slow, { applyPatches: () => undefined, applySections: (e) => void applied.push(e.id) });
    return { repo, manager, applied, release };
  }

  it('a push during the read waits for it: the logged entries below, the new one on top – nothing lost', async () => {
    const { repo, manager, release } = await slowLog();
    const loading = manager.load();
    const pushed = manager.push({ id: 'new', at: 2, label: 'neu', patches: [] });
    expect(manager.canUndo).toBe(false); // nothing on the stack until the log is read
    release();
    await Promise.all([loading, pushed]);
    expect(manager.peek()?.id).toBe('new');
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['old', 'new']);
    await manager.undo();
    expect(manager.peek()?.id).toBe('old');
  });

  it('an entry logged by its action while the log is read, and read with it, stands on the stack once', async () => {
    const { repo, manager, release } = await slowLog();
    const loading = manager.load();
    const entry: UndoEntry = { id: 'mid', at: 2, label: 'mitten', patches: [] };
    await repo.undo.push(entry); // the action's transaction wrote it (applyChangeSet with entry)
    const pushed = manager.push(entry, { logged: true });
    release();
    await Promise.all([loading, pushed]);
    expect(manager.peek()?.id).toBe('mid');
    await manager.undo();
    expect(manager.peek()?.id).toBe('old');
  });

  it('an undo during the read waits for it and undoes the logged top entry (whenLoaded resolves after the read)', async () => {
    const { repo, manager, applied, release } = await slowLog();
    const loading = manager.load();
    let loaded = false;
    const waiting = manager.whenLoaded().then(() => (loaded = true));
    const undone = manager.undo();
    await Promise.resolve();
    expect(loaded).toBe(false);
    release();
    await Promise.all([loading, waiting]);
    expect(await undone).toMatchObject({ id: 'old' });
    expect(applied).toEqual(['old']);
    expect(manager.canUndo).toBe(false);
    expect(await repo.undo.all()).toEqual([]);
  });
});

// ── Store: the entry's view and undo/redo across views (C-E2) ──

const state = () => useAppStore.getState();

async function freshStore() {
  const repo = createRepository(createDb(`undo-scope-store-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  return repo;
}

const titleOf = (id: string) => state().items[id]?.title;

/** A navigator like the app's: the target scene notes itself a little later (layout effect after the navigation). */
function fakeNavigator(log: string[], id: string) {
  setViewNavigator((view: ViewKey) => {
    log.push(`navigate ${view}: ${titleOf(id)}`);
    setTimeout(() => noteActiveView(view), 5);
  });
}

describe('store: undo and redo across views', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
  });
  afterEach(() => {
    setViewNavigator(undefined);
    vi.useRealTimers();
  });

  async function withItem() {
    const repo = await freshStore();
    noteActiveView('board');
    const x = await state().createItem({ title: 'X', columnId: state().columns[0].id, week });
    return { repo, id: x.id };
  }

  it('stamps every new entry with the visible view; the log keeps it over a reload', async () => {
    const repo = await freshStore();
    noteActiveView('calendar');
    const a = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    noteActiveView('board');
    await state().applyAction('Umbenannt', [{ itemId: a.id, before: { title: 'A' }, after: { title: 'B' } }]);
    const logged = await repo.undo.all();
    expect(logged.map((e) => [e.label, e.view])).toEqual([
      ['Aufgabe angelegt', 'calendar'],
      ['Umbenannt', 'board'],
    ]);
  });

  it('columns and time ranges belong to a time view: from the pinboard or the files below the settings to the board (P15A-B5)', async () => {
    const repo = await freshStore();
    const [first, second] = state().columns;
    noteActiveView('canvas'); // settings opened from the pinboard
    await state().moveColumn(first.id, 1);
    noteActiveView('library'); // settings opened from the files
    await state().updateTimeRanges([{ ...state().timeRanges[0], name: 'Früh' }], 'Zeitbereich umbenannt');
    noteActiveView('calendar'); // settings opened from the calendar: the calendar keeps it
    await state().moveColumn(second.id, 1);
    const logged = await repo.undo.all();
    expect(logged.map((e) => [e.label, e.view])).toEqual([
      ['Spalte verschoben', 'board'],
      ['Zeitbereich umbenannt', 'board'],
      ['Spalte verschoben', 'calendar'],
    ]);
    // back on the board: undoing the pinboard-made move stays there (no switch to an empty pinboard)
    await state().undo();
    noteActiveView('board');
    await state().undo();
    const log: string[] = [];
    setViewNavigator((view: ViewKey) => log.push(`navigate ${view}`));
    await state().undo();
    expect(log).toEqual([]);
    expect(state().toast?.text).toBe('Rückgängig: Spalte verschoben');
  });

  it('undo of a board entry from the pinboard switches to the board first, then undoes, and names the view in the toast', async () => {
    const { id } = await withItem();
    await state().applyAction('Umbenannt', [{ itemId: id, before: { title: 'X' }, after: { title: 'X2' } }]);
    noteActiveView('canvas'); // the user went to the pinboard
    const log: string[] = [];
    fakeNavigator(log, id);
    await state().undo();
    expect(log).toEqual(['navigate board: X2']); // switched while the action was still there
    expect(titleOf(id)).toBe('X');
    expect(state().toast?.text).toBe('Rückgängig: Umbenannt (Wochenboard)');
  });

  it('r13-z0: a connection’s entry (section canvasEdges) belongs to the pinboard; undone from the board it switches there first', async () => {
    const repo = await freshStore();
    noteActiveView('canvas');
    const canvasId = DEFAULT_CANVAS_ID;
    const x = (await state().createNoteOnCanvas(canvasId, 0, 0))!.cardId;
    const y = (await state().createNoteOnCanvas(canvasId, 400, 0))!.cardId;
    const { edgeId } = (await state().connectCards(x, y))!;
    const logged = (await repo.undo.all()).at(-1)!;
    expect([logged.label, logged.view, logged.canvasEdges?.map((e) => e.id)]).toEqual(['Verbindung angelegt', 'canvas', [edgeId]]);
    noteActiveView('board');
    const log: string[] = [];
    setViewNavigator((view: ViewKey) => {
      log.push(`navigate ${view}`);
      setTimeout(() => noteActiveView(view), 5);
    });
    await state().undo();
    expect(log).toEqual(['navigate canvas']);
    expect(state().canvasEdges.get(canvasId)?.has(edgeId) ?? false).toBe(false);
    expect(await repo.canvasEdges.list()).toEqual([]);
    expect(state().toast?.text).toBe('Rückgängig: Verbindung angelegt (Pinnwand)');
  });

  it('redo from another view switches back to the entry’s view', async () => {
    const { id } = await withItem();
    await state().applyAction('Umbenannt', [{ itemId: id, before: { title: 'X' }, after: { title: 'X2' } }]);
    await state().undo(); // on the board: no switch, no view in the toast
    expect(state().toast?.text).toBe('Rückgängig: Umbenannt');
    noteActiveView('library');
    const log: string[] = [];
    fakeNavigator(log, id);
    await state().redo();
    expect(log).toEqual(['navigate board: X']);
    expect(titleOf(id)).toBe('X2');
    expect(state().toast?.text).toBe('Wiederholt: Umbenannt (Wochenboard)');
  });

  it('an entry without view (before r12c/p15a) belongs to the board', async () => {
    const { repo, id } = await withItem();
    // an old log entry, written without view together with its change (as persistPatches does)
    await repo.applyPatches([{ itemId: id, before: { title: 'X' }, after: { title: 'X3' } }], { id: 'old', at: 2, label: 'Alt', patches: [{ itemId: id, before: { title: 'X' }, after: { title: 'X3' } }] });
    // restart: items and undo stack come from the database
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, toast: undefined });
    await state().init();
    expect(titleOf(id)).toBe('X3');
    noteActiveView('calendar');
    const log: string[] = [];
    fakeNavigator(log, id);
    await state().undo();
    expect(log).toEqual(['navigate board: X3']);
    expect(titleOf(id)).toBe('X');
  });

  it('an invalid entry is discarded without switching the view', async () => {
    const { id } = await withItem();
    await state().applyAction('Verschoben', [{ itemId: id, before: { columnId: state().columns[0].id }, after: { columnId: state().columns[1].id } }]);
    noteActiveView('canvas');
    // a sync removed the column the undo would put the item back into
    useAppStore.setState({ columns: state().columns.filter((_, i) => i !== 0) });
    const log: string[] = [];
    fakeNavigator(log, id);
    await state().undo();
    expect(log).toEqual([]);
    expect(state().toast?.text).toMatch(/^Rückgängig nicht möglich/);
  });
});
