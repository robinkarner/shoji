// Store-Logik gegen ein injiziertes Dexie-Repository (fake-indexeddb): Aktion → Undo → Redo, Löschen mit Undo,
// Spalten-/Zeitbereich-Löschung mit Undo, idempotenter Start, Seed behält Settings, ungültiger Import lässt alles stehen;
// letzte sichtbare Spalte gesperrt, Abgleich ohne Undo/Toast (applySyncDiff, löscht Dokumente samt Verknüpfungen),
// Testdaten-Parameter (seedQuery), Geräte-ID und Sync-Uhr überstehen Zurücksetzen/Import/Seed, Messpunkte (DB-Schreibzeit
// als reine Repository-Zeit, Patches und Undo-Eintrag in einer Transaktion, Kaltstart-Marken); Schreib-Kette: Undo, Redo
// oder Anlegen überlappen mit einer Aktion, Undo-Log und Undo-Stapel behalten dieselbe Reihenfolge (auch nach Neustart);
// Abgleich-Schutz: ein Neuaufbau verwirft einen alten Diff, seit dem Lesen lokal Geändertes bleibt, Dokumente auf einer
// überholten Fassung bekommen eine Konfliktkopie, Undo/Redo auf eine vom Abgleich entfernte Spalte bzw. einen Zeitbereich
// wird abgewiesen und verworfen.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import { beforeOf, moveToCell, placeAtTime, placeInTimeRange, placeOnDay } from '../../src/core/domain/moveRules';
import type { Column, Item, TimeRange } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { SEEDED_FLAG } from '../../src/core/store/repository';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { linkId } from '../../src/core/sync/schema';
import { coldStartReport, onDbWrite, resetPerfMarks } from '../../src/dev/perfMarks';
import { datasetMark, DEVICE_SYNC_FLAGS, getRepository, LAST_COLUMN_HINT, PARTLY_ELSEWHERE_NOTE, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useTitleEdit } from '../../src/ui/state/itemUi';
import { SYNC_FLAGS } from '../../src/ui/state/syncStore';

// vi.mock wird von Vitest vor die Importe gehoben
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// syncStore (SYNC_FLAGS) lädt die Sync-Plattform: Schlüsselablage und Geräteangaben (r13-s1) brauchen hier nur Attrappen
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
// Fester Stichtag (Plan §4.3 Regel 4–5: kein Test hängt vom Ausführungsdatum ab); der Store liest „heute“ aus der Systemzeit
const TODAY = '2026-10-09';
const week = isoWeekOf(TODAY); // 2026-W41

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore() {
  const repo = createRepository(createDb(`store-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();

/**
 * A document on an item as the details create it with the first input (r12c/p15b: createDocument quiet – no entry of its own;
 * before, saveDocument(itemId, …) created and linked it).
 */
async function attachDoc(itemId: string, doc: { id: string; title: string; markdown: string }): Promise<void> {
  await state().createDocument({ id: doc.id, kind: 'document', title: doc.title, markdown: doc.markdown, linkTo: itemId, quiet: true });
}

/** Revision of a document in the store's index. */
const revisionOf = (id: string) => state().docIndex.get(id)!.updatedAt;

describe('appStore', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('init legt beim ersten Start Standardspalten und -zeitbereiche an und setzt den Marker; ein zweiter Start ist idempotent', async () => {
    expect(state().ready).toBe(true);
    expect(state().columns).toHaveLength(4);
    // Eigentümer-Entscheid 2026-10-10: genau diese vier Spalten in dieser Reihenfolge
    expect(state().columns.map((c) => [c.name, c.colorKey])).toEqual([
      ['Interessen/Projekte', 'blue'],
      ['Medizin', 'red'],
      ['Sport', 'green'],
      ['Freunde und Unternehmungen', 'violet'],
    ]);
    expect(state().timeRanges).toHaveLength(3);
    const repo = createRepository(createDb(`store-marker-${n++}`));
    setRepositoryForTests(repo);
    const s = state();
    const [a, b] = [s.init(), s.init()];
    expect(a).toBe(b);
    await a;
    expect(await repo.readFlag(SEEDED_FLAG)).toBeDefined();
    expect(state().columns).toHaveLength(4);
  });

  it('applyAction → undo → redo, persistiert im Repository, Undo-Log mit einem Eintrag', async () => {
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Laufen', columnId: col.id, week });
    const after = placeOnDay(item, `${TODAY}`);
    await state().applyAction('Tag gesetzt', [{ itemId: item.id, before: beforeOf(item, after), after }]);
    expect(state().items[item.id].date).toBe(TODAY);
    expect(state().canUndo).toBe(true);
    await state().undo();
    expect(state().items[item.id].date).toBeUndefined();
    expect(state().canRedo).toBe(true);
    expect(state().toast?.text).toBe('Rückgängig: Tag gesetzt');
    await state().redo();
    expect(state().items[item.id].date).toBe(TODAY);
    const stored = (await getRepository().allItems()).find((i) => i.id === item.id);
    expect(stored?.date).toBe(TODAY);
    expect(stored?.updatedAt).toBe(state().items[item.id].updatedAt); // ein Zeitstempel je Aktion (Speicher = DB)
    expect((await getRepository().undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt', 'Tag gesetzt']);
  });

  it('Zellwechsel ohne sortKey landet am Ende der Zielzelle (Sicherheitsnetz I8)', async () => {
    const [c1, c2] = state().columns;
    const a = await state().createItem({ title: 'A', columnId: c2.id, week });
    const b = await state().createItem({ title: 'B', columnId: c1.id, week });
    expect(a.sortKey).toBe('a0');
    expect(b.sortKey).toBe('a0'); // andere Zelle, gleicher Schlüssel ist erlaubt
    await state().applyAction('Umkategorisiert', [{ itemId: b.id, before: { columnId: c1.id }, after: { columnId: c2.id } }], false);
    const moved = state().items[b.id];
    expect(moved.columnId).toBe(c2.id);
    expect(moved.sortKey > a.sortKey).toBe(true);
    await state().undo();
    expect(state().items[b.id].sortKey).toBe('a0');
    expect(state().items[b.id].columnId).toBe(c1.id);
  });

  it('deleteItem ist rückgängig machbar und bringt Dokument-Verknüpfungen zurück', async () => {
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Mit Dokument', columnId: col.id, week });
    await attachDoc(item.id, { id: 'doc-1', title: 'Doku', markdown: '# x' });
    state().select(item.id);
    await state().deleteItem(item.id);
    expect(state().items[item.id]).toBeUndefined();
    expect(state().selectedItemId).toBeUndefined();
    // r12c/p15b (Konzept §15): the toast names where the document stays (r14-ze, N315: „unter „Markdown““)
    expect(state().toast).toMatchObject({ text: 'Element gelöscht · 1 Dokument bleibt unter „Markdown“', canUndo: true });
    const repo = getRepository();
    expect(await repo.countItems()).toBe(0);
    expect(await repo.documents.linksFor([item.id])).toEqual([]);
    expect(await repo.documents.get('doc-1')).toBeDefined(); // Dokument bleibt in der Bibliothek
    await state().undo();
    expect(state().items[item.id]?.title).toBe('Mit Dokument');
    expect(await repo.countItems()).toBe(1);
    expect(await repo.documents.linksFor([item.id])).toHaveLength(1);
    await state().redo();
    expect(state().items[item.id]).toBeUndefined();
    expect(await repo.countItems()).toBe(0);
  });

  it('deleteItem (r12s/p05: also the drop on a delete zone) – undo puts the item back at its place: week, column, sortKey, order in the cell', async () => {
    const [c1, c2] = state().columns;
    const a = await state().createItem({ title: 'A', columnId: c1.id, week });
    const b = await state().createItem({ title: 'B', columnId: c1.id, week });
    const c = await state().createItem({ title: 'C', columnId: c1.id, week });
    await state().createItem({ title: 'Nebenan', columnId: c2.id, week });
    const order = () =>
      Object.values(state().items)
        .filter((i) => i.week === week && i.columnId === c1.id)
        .sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0))
        .map((i) => i.title);
    expect(order()).toEqual(['A', 'B', 'C']);
    const before = { ...state().items[b.id] };
    await state().deleteItem(b.id);
    expect(order()).toEqual(['A', 'C']);
    expect(state().toast).toMatchObject({ text: 'Element gelöscht', canUndo: true });
    await state().undo();
    const back = state().items[b.id];
    expect(back).toEqual(before);
    expect(order()).toEqual(['A', 'B', 'C']);
    // the database too: the same item, between its neighbours
    const stored = (await getRepository().allItems()).filter((i) => i.week === week && i.columnId === c1.id).sort((x, y) => (x.sortKey < y.sortKey ? -1 : 1));
    expect(stored.map((i) => i.id)).toEqual([a.id, b.id, c.id]);
    expect(stored[1]).toEqual(before);
  });

  it('deleteColumn mit Zielspalte: Elemente wandern ans Ende, Undo bringt Spalte, Zuordnung und Reihenfolge zurück', async () => {
    const [c1, c2, c3, c4] = state().columns;
    const target = await state().createItem({ title: 'Ziel', columnId: c3.id, week });
    const x = await state().createItem({ title: 'X', columnId: c2.id, week });
    const y = await state().createItem({ title: 'Y', columnId: c2.id, week });
    await state().updateSettings({ hiddenColumnIds: [c2.id] });
    await state().deleteColumn(c2.id, c3.id);
    expect(state().columns.map((c) => c.id)).toEqual([c1.id, c3.id, c4.id]);
    expect(state().columns.map((c) => c.order)).toEqual([0, 1, 2]);
    expect(state().settings.hiddenColumnIds).toEqual([]);
    expect(state().items[x.id].columnId).toBe(c3.id);
    expect(state().items[x.id].sortKey > target.sortKey).toBe(true);
    expect(state().items[y.id].sortKey > state().items[x.id].sortKey).toBe(true);
    await state().undo();
    expect(state().columns.map((c) => c.id)).toEqual([c1.id, c2.id, c3.id, c4.id]);
    expect(state().columns.map((c) => c.order)).toEqual([0, 1, 2, 3]);
    expect(state().items[x.id].columnId).toBe(c2.id);
    expect(state().items[x.id].sortKey).toBe(x.sortKey);
    expect((await getRepository().loadMeta()).columns.map((c: Column) => c.order)).toEqual([0, 1, 2, 3]);
    await state().redo();
    expect(state().columns.map((c) => c.id)).toEqual([c1.id, c3.id, c4.id]);
    expect(state().items[y.id].columnId).toBe(c3.id);
  });

  it('deleteColumn ohne Ziel löscht die Elemente mit; Undo stellt alles wieder her', async () => {
    const [, c2] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c2.id, week });
    await state().deleteColumn(c2.id);
    expect(state().items[x.id]).toBeUndefined();
    expect(state().columns).toHaveLength(3);
    await state().undo();
    expect(state().items[x.id]?.columnId).toBe(c2.id);
    expect(state().columns).toHaveLength(4);
    expect(state().columns[1].id).toBe(c2.id);
    await state().redo();
    expect(state().items[x.id]).toBeUndefined();
    expect(state().columns.map((c) => c.order)).toEqual([0, 1, 2]);
    expect(await getRepository().countItems()).toBe(0);
    // unbekannte Zielspalte: nichts passiert
    await state().deleteColumn(state().columns[0].id, 'gibt-es-nicht');
    expect(state().columns).toHaveLength(3);
  });

  it('deleteTimeRange: Elemente fallen auf Stufe 1, Undo bringt Bereich und Zuordnung zurück', async () => {
    const col = state().columns[0];
    const tr = state().timeRanges[1];
    const item = await state().createItem({ title: 'Termin', columnId: col.id, week, date: TODAY, timeRangeId: tr.id });
    await state().deleteTimeRange(tr.id);
    expect(state().timeRanges.some((t) => t.id === tr.id)).toBe(false);
    expect(state().items[item.id].timeRangeId).toBeUndefined();
    await state().undo();
    expect(state().timeRanges.map((t) => t.id)).toContain(tr.id);
    expect(state().items[item.id].timeRangeId).toBe(tr.id);
    await state().redo();
    expect(state().timeRanges.some((t) => t.id === tr.id)).toBe(false);
    expect(state().items[item.id].timeRangeId).toBeUndefined();
    expect((await getRepository().loadMeta()).timeRanges).toHaveLength(2);
  });

  it('loadSeed behält die Nutzer-Settings; resetAll liefert ein leeres Board mit Standardspalten (kein Seed)', async () => {
    await state().updateSettings({ theme: 'deep', hud: true });
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 3 });
    expect(state().ready).toBe(true);
    expect(state().settings.theme).toBe('deep');
    expect(state().settings.hud).toBe(true);
    expect(Object.keys(state().items).length).toBeGreaterThan(0);
    expect(state().columns).toHaveLength(2);
    await state().resetAll();
    expect(state().ready).toBe(true);
    expect(Object.keys(state().items)).toHaveLength(0);
    expect(state().columns.map((c) => c.name)).toEqual(['Interessen/Projekte', 'Medizin', 'Sport', 'Freunde und Unternehmungen']);
    expect(state().canUndo).toBe(false);
  });

  it('importJson mit ungültigem Bundle wirft und lässt den Bestand unverändert', async () => {
    const col = state().columns[0];
    await state().createItem({ title: 'Bleibt', columnId: col.id, week });
    await expect(state().importJson('{}')).rejects.toThrow();
    await expect(state().importJson('kein json')).rejects.toThrow(/JSON/);
    expect(Object.keys(state().items)).toHaveLength(1);
    const repo = getRepository();
    expect(await repo.countItems()).toBe(1);
    expect((await repo.loadMeta()).columns).toHaveLength(4);
    // gültiger Export lässt sich wieder einspielen
    const json = await state().exportJson();
    expect(JSON.parse(json).settings.hud).toBeUndefined(); // gerätelokal, wandert nicht mit
    await state().importJson(json);
    expect(Object.values(state().items).map((i: Item) => i.title)).toEqual(['Bleibt']);
  });
});

describe('appStore: Schreib-Kette – Undo-Log und Undo-Stapel in derselben Reihenfolge', () => {
  let x: Item;
  let y: Item;

  beforeEach(async () => {
    await freshStore();
    const col = state().columns[0];
    x = await state().createItem({ title: 'X', columnId: col.id, week });
    y = await state().createItem({ title: 'Y', columnId: col.id, week });
    await state().applyAction('P', [{ itemId: x.id, before: { title: 'X' }, after: { title: 'X2' } }]);
  });

  const labels = async () => (await getRepository().undo.all()).map((e) => e.label);
  const titleY = (title: string) => [{ itemId: y.id, before: { title: y.title }, after: { title } }];

  /** Neustart gegen dieselbe Datenbank: der Stapel kommt aus dem Log. */
  const restart = async () => {
    setRepositoryForTests(getRepository());
    useAppStore.setState({ ready: false, toast: undefined });
    await state().init();
  };

  it('Undo, gleich danach eine Aktion: das Log verliert P, nicht die Aktion (auch nach einem Neustart)', async () => {
    const u = state().undo();
    const a = state().applyAction('A', titleY('Y2'));
    await Promise.all([u, a]);
    expect(state().items[x.id].title).toBe('X');
    expect(state().items[y.id].title).toBe('Y2');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'A']);
    await restart();
    await state().undo(); // oben liegt A, nicht das schon zurückgenommene P
    expect(state().items[y.id].title).toBe('Y');
    expect(state().items[x.id].title).toBe('X');
  });

  it('Redo, gleich danach eine Aktion: P vor A im Log wie im Stapel', async () => {
    await state().undo();
    const r = state().redo();
    const a = state().applyAction('A', titleY('Y2'));
    await Promise.all([r, a]);
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'P', 'A']);
    await restart();
    await state().undo();
    expect(state().items[y.id].title).toBe('Y');
    expect(state().items[x.id].title).toBe('X2');
  });

  it('Aktion, gleich danach Undo: zurückgenommen wird die Aktion, nicht der Eintrag davor', async () => {
    const a = state().applyAction('A', titleY('Y2'));
    expect(state().items[y.id].title).toBe('Y2'); // Speicher synchron (MobileBoard.onDrop liest ihn gleich danach)
    const u = state().undo();
    await Promise.all([a, u]);
    expect(state().items[y.id].title).toBe('Y');
    expect(state().items[x.id].title).toBe('X2');
    expect(state().toast?.text).toBe('Rückgängig: A');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'P']);
  });

  it('Anlegen, gleich danach eine Aktion: das Log trägt beide in Aufrufreihenfolge', async () => {
    const c = state().createItem({ title: 'C', columnId: state().columns[0].id, week });
    const a = state().applyAction('A', titleY('Y2'));
    await Promise.all([c, a]);
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'P', 'Aufgabe angelegt', 'A']);
    await restart();
    await state().undo();
    expect(state().items[y.id].title).toBe('Y');
    expect(Object.values(state().items).map((i) => i.title)).toContain('C');
  });

  it('eine Aktion hinter einem wartenden Undo reiht sich ganz dahinter ein: Speicher = Datenbank', async () => {
    const a1 = state().applyAction('A1', [{ itemId: x.id, before: { title: 'X2' }, after: { title: 'X3' } }]);
    const u = state().undo(); // wartet auf das Schreiben von A1 und nimmt dann A1 zurück
    const a2 = state().applyAction('A2', [{ itemId: x.id, before: { title: 'X3' }, after: { title: 'X4' } }]);
    expect(state().items[x.id].title).toBe('X3'); // A2 ändert den Speicher erst nach dem Undo
    expect(await Promise.all([a1, u, a2])).toEqual([true, undefined, true]);
    expect(state().items[x.id].title).toBe('X4');
    expect((await getRepository().allItems()).find((i) => i.id === x.id)?.title).toBe('X4');
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'P', 'A2']);
    await state().undo(); // A2 hat seinen Vorher-Wert nach dem Undo erhoben
    expect(state().items[x.id].title).toBe('X2');
    expect((await getRepository().allItems()).find((i) => i.id === x.id)?.title).toBe('X2');
  });
});

describe('appStore: toggleItemDone (r12s/p04 – checkbox, details, menu, key D)', () => {
  let item: Item;

  beforeEach(async () => {
    await freshStore();
    item = await state().createItem({ title: 'Laufen', columnId: state().columns[0].id, week });
  });

  const doneAt = () => state().items[item.id].doneAt;
  const stored = async () => (await getRepository().allItems()).find((i) => i.id === item.id)?.doneAt;
  const labels = async () => (await getRepository().undo.all()).map((e) => e.label);

  it('toggles done with one undo entry each and the toast „Erledigt“ / „Wieder offen“ with undo; undo and redo restore', async () => {
    expect(await state().toggleItemDone(item.id)).toBe(true);
    expect(doneAt()).toBe(Date.now());
    expect(await stored()).toBe(doneAt());
    expect(state().toast).toMatchObject({ text: 'Erledigt', canUndo: true });
    expect(await state().toggleItemDone(item.id)).toBe(true);
    expect(doneAt()).toBeUndefined();
    expect(state().toast).toMatchObject({ text: 'Wieder offen', canUndo: true });
    expect(await labels()).toEqual(['Aufgabe angelegt', 'Erledigt', 'Wieder offen']);
    await state().undo();
    expect(doneAt()).toBe(Date.now());
    await state().undo();
    expect(doneAt()).toBeUndefined();
    expect(await stored()).toBeUndefined();
    await state().redo();
    expect(doneAt()).toBe(Date.now());
    expect(await stored()).toBe(doneAt());
  });

  it('without toast (details): written with an undo entry, no toast', async () => {
    useAppStore.setState({ toast: undefined });
    expect(await state().toggleItemDone(item.id, false)).toBe(true);
    expect(doneAt()).toBeDefined();
    expect(state().toast).toBeUndefined();
    expect(state().canUndo).toBe(true);
  });

  it('behind a waiting undo it acts on the state after the undo (computed when it runs, not when it was called)', async () => {
    await state().toggleItemDone(item.id); // done
    const u = state().undo(); // waits in the write chain, then reopens
    const t = state().toggleItemDone(item.id); // runs after the undo: done again
    expect(await Promise.all([u, t])).toEqual([undefined, true]);
    expect(doneAt()).toBeDefined();
    expect(await stored()).toBe(doneAt());
    expect(state().toast?.text).toBe('Erledigt');
  });

  it('a missing item writes nothing; a new item is toggled like any other (r12s/p10: nothing discards new items any more)', async () => {
    expect(await state().toggleItemDone('it-missing')).toBe(false);
    useTitleEdit.getState().markFresh(item.id);
    expect(await state().toggleItemDone(item.id)).toBe(true);
    expect(state().items[item.id]?.doneAt).toBeDefined();
    // the mark only opens the details' title fully selected; the store leaves it to that edit
    expect(useTitleEdit.getState().freshId).toBe(item.id);
  });
});

describe('appStore: letzte sichtbare Spalte bleibt (Peer-Befund 11)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('toggleHiddenColumn blendet die letzte sichtbare Spalte nicht aus: Toast, nichts gespeichert; Einblenden geht', async () => {
    const [c1, c2, c3, c4] = state().columns;
    for (const c of [c1, c2, c3]) await state().toggleHiddenColumn(c.id);
    expect(state().settings.hiddenColumnIds).toEqual([c1.id, c2.id, c3.id]);
    state().dismissToast();
    await state().toggleHiddenColumn(c4.id);
    expect(state().toast?.text).toBe(LAST_COLUMN_HINT);
    expect(state().settings.hiddenColumnIds).toEqual([c1.id, c2.id, c3.id]);
    expect((await getRepository().loadMeta()).settings.hiddenColumnIds).toEqual([c1.id, c2.id, c3.id]);
    // eine ausgeblendete Spalte wieder zeigen und die andere dann ausblenden: erlaubt
    await state().toggleHiddenColumn(c2.id);
    await state().toggleHiddenColumn(c4.id);
    expect(state().settings.hiddenColumnIds).toEqual([c1.id, c3.id, c4.id]);
  });
});

function emptyDiff(): SyncDataDiff {
  const table = () => ({ put: [], remove: [] });
  return { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 };
}

describe('appStore: applySyncDiff (Änderungen eines Abgleichs)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('übernimmt Anlegen, Ändern und Entfernen in Speicher und Repository – ohne Undo-Eintrag, ohne Toast', async () => {
    const [c1] = state().columns;
    const a = await state().createItem({ title: 'A', columnId: c1.id, week });
    const b = await state().createItem({ title: 'B', columnId: c1.id, week });
    const doc1 = { id: 'doc-1', title: 'Notiz', markdown: '# B', createdAt: 1, updatedAt: 1 };
    await attachDoc(b.id, doc1);
    state().select(b.id);
    state().dismissToast();
    const undoBefore = (await getRepository().undo.all()).map((e) => e.label);
    const canUndo = state().canUndo;

    const c5: Column = { id: 'col-5', name: 'Neu', colorKey: 'petrol', order: 4, createdAt: 1, updatedAt: 1 };
    const range: TimeRange = { id: 'tr-neu', name: 'Nacht', from: '22:00', to: '23:30', order: 3 };
    const c: Item = { id: 'item-c', title: 'Von B', columnId: c5.id, week, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
    const doc2 = { id: 'doc-2', title: 'Plan', markdown: '- [ ] x', createdAt: 2, updatedAt: 2 };
    const diff = emptyDiff();
    diff.columns.put = [c5, { ...c1, name: 'Umbenannt', updatedAt: 9 }];
    diff.timeRanges.put = [range];
    diff.items.put = [{ ...a, title: 'A neu', updatedAt: 9 }, c];
    diff.items.remove = [b.id];
    diff.documents.put = [doc2];
    diff.documents.remove = [doc1.id];
    diff.itemDocuments.put = [{ itemId: c.id, documentId: doc2.id, sort: 0 }];
    diff.itemDocuments.remove = [linkId(b.id, doc1.id), 'kaputt'];
    diff.settings = { snapMinutes: 30 };

    const report = await state().applySyncDiff(diff);
    // nur die unlesbare Verknüpfungs-Id bleibt lokal und wird gemeldet; Dokument-Löschungen kann das Repository
    expect(report.skipped).toEqual([{ entity: 'itemDocument', id: 'kaputt' }]);
    // Speicher
    expect(state().columns.map((col) => col.id).at(-1)).toBe(c5.id);
    expect(state().columns.find((col) => col.id === c1.id)?.name).toBe('Umbenannt');
    expect(state().timeRanges.map((t) => t.id)).toContain(range.id);
    expect(state().items[a.id].title).toBe('A neu');
    expect(state().items[c.id]).toEqual(c);
    expect(state().items[b.id]).toBeUndefined();
    expect(state().selectedItemId).toBeUndefined(); // Auswahl zeigte auf das entfernte Element
    expect(state().settings.snapMinutes).toBe(30);
    // Repository
    const repo = getRepository();
    expect((await repo.allItems()).map((i) => i.id).sort()).toEqual([a.id, c.id].sort());
    const meta = await repo.loadMeta();
    expect(meta.columns.find((col) => col.id === c1.id)?.name).toBe('Umbenannt');
    expect(meta.columns.map((col) => col.id)).toContain(c5.id);
    expect(meta.timeRanges.map((t) => t.id)).toContain(range.id);
    expect(meta.settings.snapMinutes).toBe(30);
    expect(await repo.documents.get(doc2.id)).toEqual(doc2);
    expect(await repo.documents.linksFor([c.id])).toEqual([{ itemId: c.id, documentId: doc2.id, sort: 0 }]);
    expect(await repo.documents.linksFor([b.id])).toEqual([]);
    expect(await repo.documents.get(doc1.id)).toBeUndefined(); // documents.delete
    // ohne Undo-Eintrag und ohne Toast
    expect((await repo.undo.all()).map((e) => e.label)).toEqual(undoBefore);
    expect(state().canUndo).toBe(canUndo);
    expect(state().toast).toBeUndefined();
  });

  it('entfernte Spalten verschwinden samt ihren gerätelokalen Listen; Zeitbereiche ebenso', async () => {
    const [, c2, c3] = state().columns;
    const tr = state().timeRanges[0];
    await state().updateSettings({ hiddenColumnIds: [c2.id], collapsedColumnIds: [c2.id, c3.id] });
    const diff = emptyDiff();
    diff.columns.remove = [c2.id];
    diff.timeRanges.remove = [tr.id];
    expect(await state().applySyncDiff(diff)).toEqual({ skipped: [] });
    expect(state().columns.map((c) => c.id)).not.toContain(c2.id);
    expect(state().settings).toMatchObject({ hiddenColumnIds: [], collapsedColumnIds: [c3.id] });
    expect(state().timeRanges.map((t) => t.id)).not.toContain(tr.id);
    const meta = await getRepository().loadMeta();
    expect(meta.columns.map((c) => c.id)).not.toContain(c2.id);
    expect(meta.timeRanges.map((t) => t.id)).not.toContain(tr.id);
    expect(meta.settings.hiddenColumnIds).toEqual([]);
  });

  it('ein gelöschtes Dokument nimmt seine übrigen Verknüpfungen mit; der Bericht bleibt leer', async () => {
    const [c1] = state().columns;
    const a = await state().createItem({ title: 'A', columnId: c1.id, week });
    const b = await state().createItem({ title: 'B', columnId: c1.id, week });
    const doc = { id: 'doc-geteilt', title: 'Geteilt', markdown: '# x', createdAt: 1, updatedAt: 1 };
    const other = { id: 'doc-bleibt', title: 'Bleibt', markdown: '# y', createdAt: 1, updatedAt: 1 };
    await attachDoc(a.id, doc);
    await attachDoc(b.id, other);
    await getRepository().documents.link({ itemId: b.id, documentId: doc.id, sort: 1 }); // zweite Verknüpfung, nicht im Diff
    const diff = emptyDiff();
    diff.documents.remove = [doc.id];
    diff.itemDocuments.remove = [linkId(a.id, doc.id)];
    expect(await state().applySyncDiff(diff)).toEqual({ skipped: [] });
    const repo = getRepository();
    expect(await repo.documents.get(doc.id)).toBeUndefined();
    expect(await repo.documents.linksFor([a.id, b.id])).toEqual([{ itemId: b.id, documentId: other.id, sort: 0 }]);
    expect(await repo.documents.get(other.id)).toMatchObject({ id: other.id, markdown: other.markdown });
  });

  it('ein leerer Abgleich ändert nichts (kein neuer Zustand, kein Schreiben)', async () => {
    const before = state();
    expect(await state().applySyncDiff(emptyDiff())).toEqual({ skipped: [] });
    expect(state().items).toBe(before.items);
    expect(state().columns).toBe(before.columns);
    expect(state().settings).toBe(before.settings);
    expect(state().itemsVersion).toBe(before.itemsVersion);
  });
});

describe('appStore: Testdaten-Parameter (settings.seedQuery, gerätelokal)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('loadSeed merkt die tatsächlich verwendeten Parameter kanonisch, ohne Undo-Eintrag; der Export trägt sie nicht', async () => {
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 3 });
    expect(state().settings.seedQuery).toBe('seed=42&weeks=2&cols=2&perCell=3');
    expect((await getRepository().loadMeta()).settings.seedQuery).toBe('seed=42&weeks=2&cols=2&perCell=3');
    expect(state().canUndo).toBe(false);
    expect(await getRepository().undo.all()).toEqual([]);
    expect(Object.keys(JSON.parse(await state().exportJson()).settings)).not.toContain('seedQuery');
    // ein ausdrückliches undefined ersetzt keinen Default
    await state().loadSeed({ seed: 7, weeks: undefined, cols: 1, perCell: 1 });
    expect(state().settings.seedQuery).toBe('seed=7&weeks=26&cols=1&perCell=1');
    expect(state().columns).toHaveLength(1);
  });

  it('importJson und resetAll setzen sie auf null; andere gerätelokale Einstellungen übersteht der Import', async () => {
    await state().updateSettings({ theme: 'deep' });
    await state().loadSeed({ weeks: 1, cols: 1, perCell: 1 });
    expect(state().settings.seedQuery).not.toBeNull();
    await state().importJson(await state().exportJson());
    expect(state().settings.seedQuery).toBeNull();
    expect(state().settings.theme).toBe('deep');
    expect((await getRepository().loadMeta()).settings.seedQuery).toBeNull();
    await state().loadSeed({ weeks: 1, cols: 1, perCell: 1 });
    await state().resetAll();
    expect(state().settings.seedQuery).toBeNull();
    expect((await getRepository().loadMeta()).settings.seedQuery).toBeNull();
  });
});

describe('appStore: Geräte-ID und Sync-Uhr überstehen Zurücksetzen, Import und Seed', () => {
  beforeEach(async () => {
    await freshStore();
  });

  const writeFlags = async () => {
    const repo = getRepository();
    await repo.writeFlag(SYNC_FLAGS.deviceId, 'dev-a');
    await repo.writeFlag(SYNC_FLAGS.hlc, '0000000001-0000-dev-a');
    await repo.writeFlag(SYNC_FLAGS.base, '{"seq":1}');
  };

  const expectKept = async () => {
    const repo = getRepository();
    expect(await repo.readFlag(SYNC_FLAGS.deviceId)).toBe('dev-a');
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).toBe('0000000001-0000-dev-a');
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBeUndefined(); // die Basis verfällt bewusst
  };

  it('die Schlüssel stimmen mit syncStore überein', () => {
    expect([...DEVICE_SYNC_FLAGS]).toEqual([SYNC_FLAGS.deviceId, SYNC_FLAGS.hlc, SYNC_FLAGS.icloudFolder]);
  });

  it('resetAll', async () => {
    await writeFlags();
    await state().resetAll();
    await expectKept();
  });

  it('importJson (gültig); ein ungültiger Import lässt alle Flags stehen', async () => {
    await writeFlags();
    await expect(state().importJson('{}')).rejects.toThrow();
    expect(await getRepository().readFlag(SYNC_FLAGS.base)).toBe('{"seq":1}');
    await state().importJson(await state().exportJson());
    await expectKept();
  });

  it('loadSeed', async () => {
    await writeFlags();
    await state().loadSeed({ weeks: 1, cols: 1, perCell: 1 });
    await expectKept();
  });

  it('ohne gesetzte Flags schreibt der Neuaufbau keine leeren Werte', async () => {
    await state().resetAll();
    expect(await getRepository().readFlag(SYNC_FLAGS.deviceId)).toBeUndefined();
    expect(await getRepository().readFlag(SYNC_FLAGS.hlc)).toBeUndefined();
  });
});

describe('appStore: Messpunkte (Plan §10.1 Zeilen 6–7)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('applyAction meldet die DB-Schreibzeit genau einmal; eine No-op-Aktion schreibt nicht und meldet nichts', async () => {
    const item = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    const writes: number[] = [];
    const off = onDbWrite((ms) => writes.push(ms));
    try {
      await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'A' }, after: { title: 'B' } }]);
      expect(writes).toHaveLength(1);
      expect(writes[0]).toBeGreaterThanOrEqual(0);
      await state().applyAction('Nichts', [{ itemId: item.id, before: { title: 'B' }, after: { title: 'B' } }]);
      expect(writes).toHaveLength(1);
    } finally {
      off();
    }
  });

  it('applyAction schreibt Patches und Undo-Eintrag in EINER Transaktion; das Log trägt ihn genau einmal, Redo schreibt neu', async () => {
    const repo = getRepository();
    const item = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    const apply = vi.spyOn(repo, 'applyPatches');
    const push = vi.spyOn(repo.undo, 'push');
    try {
      await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'A' }, after: { title: 'B' } }]);
      expect(apply).toHaveBeenCalledTimes(1);
      // ein Zeitstempel je Aktion: derselbe im Speicher und im Patch an das Repository
      expect(apply.mock.calls[0][0]).toEqual([{ itemId: item.id, before: { title: 'A' }, after: { title: 'B', updatedAt: state().items[item.id].updatedAt } }]);
      expect(apply.mock.calls[0][1]).toMatchObject({ label: 'Titel geändert', patches: [{ itemId: item.id, after: { title: 'B' } }] });
      expect(push).not.toHaveBeenCalled();
      expect((await repo.undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt', 'Titel geändert']);
      expect(state().canUndo).toBe(true);
      expect(state().toast).toMatchObject({ text: 'Titel geändert', canUndo: true, undoEntryId: apply.mock.calls[0][1]?.id });
      await state().undo();
      expect(state().items[item.id].title).toBe('A');
      expect((await repo.undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt']);
      await state().redo(); // Redo legt den Eintrag über UndoManager.push wieder ins Log
      expect(push).toHaveBeenCalledTimes(1);
      expect((await repo.undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt', 'Titel geändert']);
    } finally {
      apply.mockRestore();
      push.mockRestore();
    }
  });

  it('die gemessene DB-Zeit enthält den Render der Änderung nicht (er läuft im Mikrotask vor dem Schreiben)', async () => {
    const item = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    const RENDER_MS = 200;
    const order: string[] = [];
    // wie React: eine Store-Änderung rendert im Mikrotask, den set() anmeldet (useSyncExternalStore, SyncLane)
    const offStore = useAppStore.subscribe((s, prev) => {
      if (s.items === prev.items) return;
      queueMicrotask(() => {
        const t = performance.now();
        while (performance.now() - t < RENDER_MS) {
          /* Board-Render */
        }
        order.push('render');
      });
    });
    const writes: number[] = [];
    const offDb = onDbWrite((ms) => {
      writes.push(ms);
      order.push('write');
    });
    try {
      await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'A' }, after: { title: 'B' } }]);
    } finally {
      offStore();
      offDb();
    }
    expect(order).toEqual(['render', 'write']);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toBeLessThan(RENDER_MS);
  });

  it('Start setzt dbOpen, loadStart und dataLoaded mit der Zahl der geladenen Elemente', async () => {
    const repo = getRepository();
    await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    await state().createItem({ title: 'B', columnId: state().columns[0].id, week });
    resetPerfMarks();
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false });
    await state().init();
    const report = coldStartReport(false);
    expect(Object.keys(report.marks).sort()).toEqual(['dataLoaded', 'dbOpen', 'loadStart']);
    expect(report.items).toBe(2);
    expect(report.loadMs).toBeGreaterThanOrEqual(0);
    resetPerfMarks();
  });
});

describe('appStore: Abgleich während Nutzeraktionen (Bestands-Epoche, datasetMark, Konfliktkopie)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  const LABEL = 'dieses Gerät, 2026-10-09 12:00';

  it('Diff von vor einem Neuaufbau (Alles löschen): nichts angewandt, discarded', async () => {
    const [c1] = state().columns;
    const mark = datasetMark();
    await state().resetAll();
    expect(datasetMark().epoch).toBe(mark.epoch + 2); // davor und danach
    const diff = emptyDiff();
    diff.items.put = [{ id: 'alt', title: 'Alt', columnId: c1.id, week, sortKey: 'a0', createdAt: 1, updatedAt: 1 }];
    diff.changes = 1;
    expect(await state().applySyncDiff(diff, { mark, documents: new Map() })).toEqual({ skipped: [], discarded: true });
    expect(state().items.alt).toBeUndefined();
    expect(await getRepository().allItems()).toEqual([]);
  });

  it('seit dem Lesen lokal Geändertes bleibt (Element, Spalte, Einstellung) und steht in deferred; der Rest wird angewandt', async () => {
    const [c1, c2] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c1.id, week });
    const y = await state().createItem({ title: 'Y', columnId: c1.id, week });
    const mark = datasetMark();
    await state().applyAction('Titel', [{ itemId: x.id, before: { title: 'X' }, after: { title: 'X lokal' } }], false);
    await state().putColumn({ ...c2, name: 'Lokal', updatedAt: 5 });
    await state().updateSettings({ snapMinutes: 5 });
    const diff = emptyDiff();
    diff.items.put = [
      { ...x, title: 'X fremd', updatedAt: 9 },
      { ...y, title: 'Y fremd', updatedAt: 9 },
    ];
    diff.columns.put = [{ ...c2, name: 'Fremd', updatedAt: 9 }];
    diff.settings = { snapMinutes: 30 };
    diff.changes = 4;
    const report = await state().applySyncDiff(diff, { mark, documents: new Map() });
    expect(report.skipped).toEqual([]);
    expect(report.deferred?.map((d) => `${d.entity}:${d.id}`).sort()).toEqual([`column:${c2.id}`, `item:${x.id}`, 'settings:settings'].sort());
    expect(state().items[x.id].title).toBe('X lokal');
    expect(state().items[y.id].title).toBe('Y fremd');
    expect(state().columns.find((c) => c.id === c2.id)?.name).toBe('Lokal');
    expect(state().settings.snapMinutes).toBe(5);
    const stored = await getRepository().allItems();
    expect(stored.find((i) => i.id === x.id)?.title).toBe('X lokal');
    expect(stored.find((i) => i.id === y.id)?.title).toBe('Y fremd');
    expect((await getRepository().loadMeta()).settings.snapMinutes).toBe(5);
  });

  it('eine Spalte, in die seit dem Lesen ein Element gelegt wurde, entfernt der Abgleich nicht (kein verwaistes Element)', async () => {
    const [c1, c2] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c1.id, week });
    const mark = datasetMark();
    const after = moveToCell(x, week, c2.id, x.sortKey);
    await state().applyAction('Umkategorisiert', [{ itemId: x.id, before: beforeOf(x, after), after }], false);
    const diff = emptyDiff();
    diff.columns.remove = [c2.id];
    diff.changes = 1;
    expect((await state().applySyncDiff(diff, { mark, documents: new Map() })).deferred).toEqual([{ entity: 'column', id: c2.id }]);
    expect(state().columns.map((c) => c.id)).toContain(c2.id);
    expect(state().items[x.id].columnId).toBe(c2.id);
  });

  it('Dokument seit dem Lesen lokal gespeichert, der Abgleich ändert es auch: fremde Fassung mit der lokalen als Konfliktkopie', async () => {
    const [c1] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c1.id, week });
    const doc = { id: 'doc-x', title: 'Notiz', markdown: 'v1', createdAt: 1, updatedAt: 1 };
    await attachDoc(x.id, doc);
    const v1 = revisionOf(doc.id);
    const mark = datasetMark();
    const documents = new Map([[doc.id, v1]]);
    await state().saveDocumentText(doc.id, 'v1 lokal', v1);
    const local = revisionOf(doc.id);
    const diff = emptyDiff();
    diff.documents.put = [{ ...doc, markdown: 'v2 fremd', updatedAt: 3 }];
    diff.changes = 1;
    expect((await state().applySyncDiff(diff, { mark, documents })).deferred).toEqual([{ entity: 'document', id: doc.id }]);
    const stored = await getRepository().documents.get(doc.id);
    expect(stored?.markdown).toBe(appendConflictCopy('v2 fremd', 'v1 lokal', LABEL));
    expect(stored?.updatedAt).toBeGreaterThan(local);
    // r12c/p15b: open editors follow the revision in the index (before: documentsVersion made them reload)
    expect(revisionOf(doc.id)).toBe(stored?.updatedAt);
    expect(state().toast?.text).toBe('Dokument „Notiz“ auf zwei Geräten geändert – Konfliktkopie darunter');
  });

  it('saveDocumentText auf einer überholten Fassung: nichts überschrieben, der Entwurf steht als Konfliktkopie darunter', async () => {
    const [c1] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c1.id, week });
    const doc = { id: 'doc-x', title: 'Notiz', markdown: '- [ ] a', createdAt: 1, updatedAt: 1 };
    await attachDoc(x.id, doc);
    const v1 = revisionOf(doc.id);
    // Gerät B ändert das Dokument; der Abgleich schreibt es ins Repository, der Index folgt (offene Editoren lesen mit)
    const diff = emptyDiff();
    diff.documents.put = [{ ...doc, markdown: '- [ ] a\n- [ ] von B', updatedAt: v1 + 2 }];
    diff.changes = 1;
    await state().applySyncDiff(diff);
    expect(revisionOf(doc.id)).toBe(v1 + 2);

    // ein Editor hatte noch die alte Fassung offen und hakt ab
    expect(await state().saveDocumentText(doc.id, '- [x] a', v1)).toEqual({ ok: true });
    const merged = await getRepository().documents.get(doc.id);
    expect(merged?.markdown).toBe(appendConflictCopy('- [ ] a\n- [ ] von B', '- [x] a', LABEL));
    expect(revisionOf(doc.id)).toBe(merged?.updatedAt);
    expect(state().toast?.text).toBe('Dokument auf einem anderen Gerät geändert – dein Entwurf steht als Konfliktkopie darunter');

    // auf der aktuellen Fassung: ganz normal überschrieben
    const base = merged!;
    expect(await state().saveDocumentText(doc.id, 'aufgeräumt', base.updatedAt)).toEqual({ ok: true });
    const clean = await getRepository().documents.get(doc.id);
    expect(clean?.markdown).toBe('aufgeräumt');
    // r12c/p15b (C-E14, eine Fassung je Dokument): die Basis ist überholt, aber die gespeicherte Fassung stammt aus dieser
    // App-Sitzung (der Speicher davor) – keine Konfliktkopie; vorher hieß das „nur Nachladen“ bzw. Konfliktkopie
    expect(await state().saveDocumentText(doc.id, 'aufgeräumt 2', v1)).toEqual({ ok: true });
    expect((await getRepository().documents.get(doc.id))?.markdown).toBe('aufgeräumt 2');
    // überholt durch eine fremde Fassung (Abgleich) mit demselben Text: nichts geschrieben
    const synced = { ...doc, markdown: 'von B', updatedAt: 500 };
    const again = emptyDiff();
    again.documents.put = [synced];
    again.changes = 1;
    await state().applySyncDiff(again);
    expect(await state().saveDocumentText(doc.id, 'von B', v1)).toEqual({ ok: true });
    expect(await getRepository().documents.get(doc.id)).toEqual(synced);
    expect(revisionOf(doc.id)).toBe(500);
  });
});

describe('appStore: Undo/Redo nach einem Abgleich (Ziel gegen aktuelle Spalten und Zeitbereiche)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('Undo auf eine vom Abgleich entfernte Spalte: nichts geschrieben, Grund gemeldet, Schritt verworfen', async () => {
    const [c0, c1] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c0.id, week });
    const after = moveToCell(x, week, c1.id, x.sortKey);
    await state().applyAction('Umkategorisiert', [{ itemId: x.id, before: beforeOf(x, after), after }]);
    const diff = emptyDiff();
    diff.columns.remove = [c0.id];
    diff.changes = 1;
    await state().applySyncDiff(diff);

    await state().undo();
    expect(state().toast?.text).toBe('Rückgängig nicht möglich: Spalte existiert nicht – Schritt verworfen');
    expect(state().items[x.id].columnId).toBe(c1.id);
    expect((await getRepository().allItems()).find((i) => i.id === x.id)?.columnId).toBe(c1.id);
    expect((await getRepository().undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt']);
    expect(state().canRedo).toBe(false);
    // der nächste Schritt ist der davor – WN1 (RV-W1-2, W1-4): das Element steht nicht mehr, wie das Anlegen es hinterließ (der
    // verworfene Schritt ließ es in c1), also bleibt es stehen, und der Hinweis sagt es (vorher: gelöscht samt der Änderung)
    await state().undo();
    expect(state().items[x.id]?.columnId).toBe(c1.id);
    expect((await getRepository().allItems()).find((i) => i.id === x.id)?.columnId).toBe(c1.id);
    expect(state().toast?.text).toBe(`Rückgängig: Aufgabe angelegt · ${PARTLY_ELSEWHERE_NOTE}`);
  });

  it('Redo auf eine vom Abgleich entfernte Spalte: ebenso abgewiesen und verworfen', async () => {
    const [c0, c1] = state().columns;
    const x = await state().createItem({ title: 'X', columnId: c0.id, week });
    const after = moveToCell(x, week, c1.id, x.sortKey);
    await state().applyAction('Umkategorisiert', [{ itemId: x.id, before: beforeOf(x, after), after }]);
    await state().undo();
    const diff = emptyDiff();
    diff.columns.remove = [c1.id];
    diff.changes = 1;
    await state().applySyncDiff(diff);

    await state().redo();
    expect(state().toast?.text).toBe('Wiederholen nicht möglich: Spalte existiert nicht – Schritt verworfen');
    expect(state().items[x.id].columnId).toBe(c0.id);
    expect((await getRepository().allItems()).find((i) => i.id === x.id)?.columnId).toBe(c0.id);
    expect(state().canRedo).toBe(false);
  });

  it('Undo auf einen vom Abgleich entfernten Zeitbereich: abgewiesen; was der Schritt selbst zurückbringt, zählt als vorhanden', async () => {
    const [c0] = state().columns;
    const [tr] = state().timeRanges;
    const x = await state().createItem({ title: 'X', columnId: c0.id, week });
    const inRange = placeInTimeRange(x, TODAY, tr.id);
    await state().applyAction('Zeitbereich gesetzt', [{ itemId: x.id, before: beforeOf(x, inRange), after: inRange }]);
    const placed = state().items[x.id];
    const atTime = placeAtTime(placed, TODAY, 9 * 60, 60);
    await state().applyAction('Uhrzeit gesetzt', [{ itemId: x.id, before: beforeOf(placed, atTime), after: atTime }]);
    const diff = emptyDiff();
    diff.timeRanges.remove = [tr.id];
    diff.changes = 1;
    await state().applySyncDiff(diff);

    await state().undo();
    expect(state().toast?.text).toBe('Rückgängig nicht möglich: Zeitbereich existiert nicht – Schritt verworfen');
    expect(state().items[x.id]).toMatchObject({ start: '09:00', end: '10:00' });
    expect(state().items[x.id].timeRangeId).toBeUndefined();

    // Spalte samt Element gelöscht: Undo bringt die Spalte selbst zurück – das Ziel ist gültig
    await state().deleteColumn(c0.id);
    expect(state().items[x.id]).toBeUndefined();
    await state().undo();
    expect(state().toast?.text).toBe('Rückgängig: Spalte gelöscht');
    expect(state().items[x.id]?.columnId).toBe(c0.id);
  });
});
