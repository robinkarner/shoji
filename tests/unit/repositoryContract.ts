// Repository-Vertrag (Plan §5.7): was beide Implementierungen gleich tun müssen – Dexie (Web, createRepository.ts) und
// Drizzle/expo-sqlite (nativ, createRepository.native.ts). Geprüft wird das Schreiben einer Nutzeraktion: applyPatches
// (unbekannte Elemente übersprungen, mehrere Patches je Element der Reihe nach verrechnet, mit Undo-Eintrag in EINER
// Transaktion), undo.trim und documents.delete; seit r12c/p15b applyChangeSet (atomar über Tabellen, erst Entfernen, dann
// Schreiben) und der Gleichstand des Dokument-Index mit metaOf; seit r12fs/fs10 der einmalige Neubau des Index bei fehlender
// oder älterer Formatmarke. Läuft gegen Dexie (store.test.ts, fake-indexeddb) und seit r12fs/fs10 gegen den nativen Adapter
// über node:sqlite (nativeRepository.test.ts, ohne Paket: Node 24 bringt SQLite mit); die Migrationen selbst prüft
// drizzleMigrations.test.ts, das Gerät GERAETETEST.md.
// Keine Testdatei (Vitest sammelt nur *.test.ts): describeRepositoryContract wird je Implementierung aufgerufen.

import { describe, expect, it } from 'vitest';

import { canvasCardId, canvasEdgeId } from '../../src/core/canvas/cardRules';
import { metaOf } from '../../src/core/domain/documents';
import { weekDays } from '../../src/core/domain/isoWeek';
import { META_FORMAT } from '../../src/core/domain/markdownPreview';
import type { Canvas, CanvasCard, CanvasEdge, Document, Id, Item, ItemDocument, Label, Patch, Recurrence, RecurrenceDay, UndoEntry } from '../../src/core/domain/types';
import { type ExportBundle, META_FORMAT_FLAG, type Repository } from '../../src/core/store/repository';

const WEEK = '2026-W41';

/** A document as an old export or an older device's sync record carries it: without kind. */
const bareDoc = (id: string) => ({ id, title: id, markdown: `# ${id}`, createdAt: 1, updatedAt: 1 });
/**
 * A document with its kind: the native table stores the kind always (NOT NULL, default 'document'), Dexie stores a record as given
 * – a document without kind reads back alike only through metaOf, so the contract writes documents with their kind (r12fs/fs10).
 */
const doc = (id: string): Document => ({ ...bareDoc(id), kind: 'document' });

/**
 * Writes a stored preview of the index row of `id` directly into the database behind `repo` (an index row left by an older app
 * version): the one seam of the contract that the Repository interface does not offer.
 */
export type WriteIndexPreview = (repo: Repository, id: Id, preview: string) => Promise<void>;

export function describeRepositoryContract(name: string, make: () => Repository, writeIndexPreview: WriteIndexPreview): void {
  describe(`Repository-Vertrag: ${name}`, () => {
    const base: Item = { id: 'i1', title: 'A', columnId: 'c1', week: WEEK, sortKey: 'a0', createdAt: 1, updatedAt: 1 };

    it('applyPatches überspringt unbekannte Elemente und legt nichts an', async () => {
      const repo = make();
      await repo.putItems([base]);
      await repo.applyPatches([
        { itemId: 'weg', before: {}, after: { title: 'X' } },
        { itemId: 'i1', before: { title: 'A' }, after: { title: 'B' } },
      ]);
      expect(await repo.allItems()).toEqual([{ ...base, title: 'B' }]);
    });

    it('applyPatches verrechnet mehrere Patches auf dasselbe Element der Reihe nach', async () => {
      const repo = make();
      await repo.putItems([base, { ...base, id: 'i2', sortKey: 'a1' }]);
      await repo.applyPatches([
        { itemId: 'i1', before: { title: 'A' }, after: { title: 'B' } },
        { itemId: 'i2', before: { sortKey: 'a1' }, after: { sortKey: 'a2' } },
        { itemId: 'i1', before: { sortKey: 'a0' }, after: { sortKey: 'a3', note: 'n' } },
      ]);
      const all = [...(await repo.allItems())].sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(all).toEqual([
        { ...base, title: 'B', sortKey: 'a3', note: 'n' },
        { ...base, id: 'i2', sortKey: 'a2' },
      ]);
      await repo.applyPatches([]); // nichts zu tun
      expect(await repo.undo.all()).toEqual([]);
    });

    it('applyPatches mit Undo-Eintrag: Patches und Eintrag in EINER Transaktion – scheitert der Eintrag, bleibt auch das Element', async () => {
      const repo = make();
      await repo.putItems([base]);
      const patch: Patch = { itemId: 'i1', before: { title: 'A', date: undefined }, after: { title: 'B', date: weekDays(WEEK)[1] } };
      const entry: UndoEntry = { id: 'u1', at: 5, label: 'Titel', patches: [patch] };
      await repo.applyPatches([patch], entry);
      expect((await repo.allItems())[0]).toMatchObject({ title: 'B', date: weekDays(WEEK)[1] });
      // wie über undo.push geschrieben (undefined → null im Log), genau einmal
      expect(await repo.undo.all()).toEqual([{ ...entry, patches: [{ ...patch, before: { title: 'A', date: null } }] }]);
      // nur ein Eintrag ohne Patches geht ebenso
      await repo.applyPatches([], { id: 'u2', at: 6, label: 'leer', patches: [] });
      expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2']);

      // Atomar: ein Eintrag, der sich nicht serialisieren lässt, bricht die Transaktion ab – das Element bleibt unverändert
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      const broken = { id: 'u3', at: 7, label: 'kaputt', patches: [], meta: circular } as unknown as UndoEntry;
      await expect(repo.applyPatches([{ itemId: 'i1', before: { title: 'B' }, after: { title: 'C' } }], broken)).rejects.toThrow();
      expect((await repo.allItems())[0].title).toBe('B');
      expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2']);
    });

    it('undo.trim kürzt auf die jüngsten Einträge und lässt einen kurzen Stapel unberührt', async () => {
      const repo = make();
      for (let i = 0; i < 5; i++) await repo.undo.push({ id: `u${i}`, at: i, label: `l${i}`, patches: [] });
      await repo.undo.trim(10);
      expect(await repo.undo.all()).toHaveLength(5);
      await repo.undo.trim(2);
      expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u3', 'u4']);
      await repo.undo.trim(0);
      expect(await repo.undo.all()).toEqual([]);
    });

    it('documents.delete entfernt das Dokument samt allen Verknüpfungen; andere und Unbekanntes bleiben unberührt', async () => {
      const repo = make();
      for (const id of ['d1', 'd2']) await repo.documents.put(doc(id));
      await repo.documents.link({ itemId: 'i1', documentId: 'd1', sort: 0 });
      await repo.documents.link({ itemId: 'i2', documentId: 'd1', sort: 0 });
      await repo.documents.link({ itemId: 'i2', documentId: 'd2', sort: 1 });
      await repo.documents.delete('d1');
      expect(await repo.documents.get('d1')).toBeUndefined();
      expect(await repo.documents.get('d2')).toEqual(doc('d2'));
      expect(await repo.documents.linksFor(['i1', 'i2'])).toEqual([{ itemId: 'i2', documentId: 'd2', sort: 1 }]);
      await repo.documents.delete('gibt-es-nicht');
      expect(await repo.documents.forItem('i2')).toEqual([doc('d2')]);
    });

    // r12c/p15b: change sets across tables (C-E12 (3)) and the derived library index (requirement 2)

    it('applyChangeSet is atomic: an error in the second table rolls back the first – no document, no index row, no undo entry', async () => {
      const repo = make();
      await repo.putItems([base]);
      const entry: UndoEntry = { id: 'u1', at: 5, label: 'Dokument angelegt', patches: [], documents: [{ id: 'd1', before: null, after: doc('d1') }] };
      const broken = { itemId: undefined, documentId: 'd1', sort: 0 } as unknown as ItemDocument; // no key: the link write fails
      await expect(
        repo.applyChangeSet({ documents: [doc('d1')], itemPatches: [{ itemId: 'i1', before: { title: 'A' }, after: { title: 'B' } }], documentLinks: [broken] }, entry),
      ).rejects.toBeDefined();
      expect(await repo.documents.get('d1')).toBeUndefined();
      expect(await repo.documents.list()).toEqual([]);
      expect((await repo.allItems())[0].title).toBe('A');
      expect(await repo.undo.all()).toEqual([]);
      // the same set without the broken link: everything at once, the entry in the log exactly once
      await repo.applyChangeSet({ documents: [doc('d1')], itemPatches: [{ itemId: 'i1', before: { title: 'A' }, after: { title: 'B' } }], documentLinks: [{ itemId: 'i1', documentId: 'd1', sort: 0 }] }, entry);
      expect(await repo.documents.get('d1')).toEqual(doc('d1'));
      expect((await repo.allItems())[0].title).toBe('B');
      expect(await repo.documents.linksFor(['i1'])).toEqual([{ itemId: 'i1', documentId: 'd1', sort: 0 }]);
      expect((await repo.undo.all()).map((e) => [e.id, e.documents?.length])).toEqual([['u1', 1]]);
    });

    it('applyChangeSet removes before it writes: links, items with their links, documents with their links and index rows', async () => {
      const repo = make();
      await repo.putItems([base, { ...base, id: 'i2', sortKey: 'a1' }]);
      await repo.applyChangeSet({
        documents: [doc('d1'), doc('d2'), doc('d3')],
        documentLinks: [
          { itemId: 'i1', documentId: 'd1', sort: 0 },
          { itemId: 'i1', documentId: 'd2', sort: 1 },
          { itemId: 'i2', documentId: 'd2', sort: 0 },
          { itemId: 'i2', documentId: 'd3', sort: 1 },
        ],
      });
      await repo.applyChangeSet({
        deleteDocumentLinks: [{ itemId: 'i1', documentId: 'd1' }],
        deleteItemIds: ['i2'],
        deleteDocumentIds: ['d2'],
        // written after the removals: a link of the removed document comes back, the removed item's link does not stay
        documentLinks: [{ itemId: 'i1', documentId: 'd3', sort: 5 }],
      });
      expect((await repo.allItems()).map((i) => i.id)).toEqual(['i1']);
      expect(await repo.documents.linksAll()).toEqual([{ itemId: 'i1', documentId: 'd3', sort: 5 }]);
      expect((await repo.documents.list()).map((m) => m.id).sort()).toEqual(['d1', 'd3']);
      expect(await repo.documents.itemsFor('d3')).toEqual([{ itemId: 'i1', documentId: 'd3', sort: 5 }]);
      expect(await repo.documents.itemsFor('d2')).toEqual([]);
      await repo.applyChangeSet({}); // nothing to do
    });

    it('the library index stays the same as metaOf over every document: after put, delete, change sets and import', async () => {
      const repo = make();
      const expectInStep = async () => {
        const docs = (JSON.parse(await repo.exportJson()) as ExportBundle).documents;
        const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
        expect([...(await repo.documents.list())].sort(byId)).toEqual(docs.map(metaOf).sort(byId));
      };
      const note: Document = { id: 'n1', title: '', markdown: '# Einkauf **morgen**\n- [ ] Äpfel', kind: 'note', colorKey: 'green', createdAt: 2, updatedAt: 3 };
      await repo.documents.put(doc('d1'));
      await repo.documents.put(note);
      await expectInStep();
      // 33 UTF-8 bytes (Ä two); the preview as rows with marks (r12fs/fs10)
      expect(await repo.documents.meta('n1')).toEqual({ id: 'n1', title: 'Einkauf morgen', ownTitle: '', kind: 'note', colorKey: 'green', createdAt: 2, updatedAt: 3, size: 33, preview: '# Einkauf morgen\n☐ Äpfel' });
      await repo.documents.put({ ...note, markdown: 'neu', title: 'Liste', updatedAt: 9 });
      await expectInStep();
      expect((await repo.documents.meta('n1'))?.title).toBe('Liste');
      await repo.applyChangeSet({ documents: [doc('d2')], deleteDocumentIds: ['d1'] });
      await expectInStep();
      await repo.documents.delete('d2');
      await expectInStep();
      expect(await repo.documents.meta('d2')).toBeUndefined();
      // an import replaces the index with the rows of the imported documents (an old export without kind → 'document')
      const bundle = { version: 1, exportedAt: 1, columns: [], timeRanges: [], items: [], documents: [bareDoc('x1'), { ...note, id: 'x2' }], itemDocuments: [] };
      await repo.importJson(JSON.stringify(bundle));
      await expectInStep();
      expect((await repo.documents.list()).map((m) => [m.id, m.kind]).sort()).toEqual([
        ['x1', 'document'],
        ['x2', 'note'],
      ]);
      expect((await repo.documents.get('x1'))?.kind).toBe('document');
      await repo.reset();
      expect(await repo.documents.list()).toEqual([]);
    });

    it('rebuilds the index once when the preview format mark is missing or older, sets it in the same step; an import sets it (r12fs/fs10, W30)', async () => {
      const repo = make();
      const note: Document = { id: 'n1', title: '', markdown: '- [ ] Fahrrad zur Werkstatt\n- [x] Reifen prüfen', kind: 'note', createdAt: 1, updatedAt: 2 };
      const rows = '☐ Fahrrad zur Werkstatt\n☑ Reifen prüfen';
      const old = 'Fahrrad zur Werkstatt Reifen prüfen'; // the one-line preview of format 1
      await repo.documents.put(note);
      await repo.documents.put(doc('d1'));
      // a database of an older version: index rows in the old form, no mark
      await writeIndexPreview(repo, 'n1', old);
      expect(await repo.readFlag(META_FORMAT_FLAG)).toBeUndefined();
      const rebuilt = await repo.documents.list();
      expect(rebuilt.find((m) => m.id === 'n1')?.preview).toBe(rows);
      expect([...rebuilt].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([doc('d1'), note].map(metaOf));
      expect(await repo.readFlag(META_FORMAT_FLAG)).toBe(String(META_FORMAT));
      // with the current mark the index is read as it is (once, not on every start)
      await writeIndexPreview(repo, 'n1', old);
      expect((await repo.documents.meta('n1'))?.preview).toBe(old);
      expect((await repo.documents.list()).find((m) => m.id === 'n1')?.preview).toBe(old);
      // an older mark: rebuilt again
      await repo.writeFlag(META_FORMAT_FLAG, '1');
      expect((await repo.documents.list()).find((m) => m.id === 'n1')?.preview).toBe(rows);
      expect(await repo.readFlag(META_FORMAT_FLAG)).toBe(String(META_FORMAT));
      // an import writes fresh rows and the mark with them
      const bundle = JSON.parse(await repo.exportJson()) as ExportBundle;
      await repo.reset();
      expect(await repo.readFlag(META_FORMAT_FLAG)).toBeUndefined();
      await repo.importJson(JSON.stringify(bundle));
      expect(await repo.readFlag(META_FORMAT_FLAG)).toBe(String(META_FORMAT));
      expect((await repo.documents.meta('n1'))?.preview).toBe(rows);
    });

    // r12c/p17a: pinboards and cards in the same change sets (C-E12 (3)), export and import (optional lists)

    const board = (id: string, order = 0): Canvas => ({ id, title: id, order, createdAt: 1, updatedAt: 1 });
    const card = (canvasId: string, refId: string, over: Partial<CanvasCard> = {}): CanvasCard => ({
      id: canvasCardId(canvasId, over.kind ?? 'note', refId),
      canvasId,
      kind: 'note',
      refId,
      x: 0,
      y: 0,
      width: 240,
      z: 'a0',
      collapsed: false,
      createdAt: 1,
      updatedAt: 1,
      ...over,
    });

    it('applyChangeSet writes a note and its card in ONE transaction: a failing card leaves no note, no card, no entry', async () => {
      const repo = make();
      await repo.applyChangeSet({ canvases: [board('cv')] });
      const entry: UndoEntry = { id: 'u1', at: 5, label: 'Notiz angelegt', patches: [], documents: [{ id: 'n1', before: null, after: doc('n1') }], canvasCards: [{ id: 'cv~doc~n1', before: null, after: card('cv', 'n1') }] };
      const broken = { ...card('cv', 'n1'), id: undefined } as unknown as CanvasCard; // no key: the card write fails
      await expect(repo.applyChangeSet({ documents: [doc('n1')], canvasCards: [broken] }, entry)).rejects.toBeDefined();
      expect(await repo.documents.get('n1')).toBeUndefined();
      expect(await repo.canvas.cards()).toEqual([]);
      expect(await repo.undo.all()).toEqual([]);
      await repo.applyChangeSet({ documents: [doc('n1')], canvasCards: [card('cv', 'n1')] }, entry);
      expect(await repo.documents.get('n1')).toEqual(doc('n1'));
      expect(await repo.canvas.cards()).toEqual([card('cv', 'n1')]);
      expect((await repo.undo.all()).map((e) => [e.id, e.documents?.length, e.canvasCards?.[0]?.after?.refId])).toEqual([['u1', 1, 'n1']]);
    });

    it('applyChangeSet with pinboards: removing a pinboard takes its cards; removals before writes; lists by order', async () => {
      const repo = make();
      await repo.applyChangeSet({ canvases: [board('b', 1), board('a', 1), board('z', 0)], canvasCards: [card('a', 'd1'), card('a', 'i1', { kind: 'item', width: 220 }), card('b', 'd1', { collapsed: true, height: 200 })] });
      expect((await repo.canvas.list()).map((c) => c.id)).toEqual(['z', 'a', 'b']);
      await repo.applyChangeSet({ deleteCanvasIds: ['a'], deleteCanvasCardIds: ['b~doc~d1'], canvasCards: [card('b', 'd1', { x: 16 })] });
      expect((await repo.canvas.list()).map((c) => c.id)).toEqual(['z', 'b']);
      expect(await repo.canvas.cards()).toEqual([card('b', 'd1', { x: 16 })]); // removed, then written again by the same set
      // removing an item or a document leaves its cards (the store removes them explicitly; a sync leaves a placeholder)
      await repo.applyChangeSet({ deleteDocumentIds: ['d1'] });
      expect((await repo.canvas.cards()).map((c) => c.id)).toEqual(['b~doc~d1']);
    });

    it('export and import carry pinboards and cards (collapsed, fixed height); an import without the lists reads them as empty', async () => {
      const repo = make();
      await repo.applyChangeSet({ canvases: [board('cv')], canvasCards: [card('cv', 'd1', { collapsed: true, height: 200, kind: 'document', width: 360 })] });
      const bundle = JSON.parse(await repo.exportJson()) as ExportBundle;
      expect(bundle.canvases).toEqual([board('cv')]);
      expect(bundle.canvasCards).toEqual([card('cv', 'd1', { collapsed: true, height: 200, kind: 'document', width: 360 })]);
      await repo.importJson(JSON.stringify(bundle));
      expect(await repo.canvas.cards()).toEqual(bundle.canvasCards);
      const old = { version: 1, exportedAt: 1, columns: [], timeRanges: [], items: [], documents: [], itemDocuments: [] };
      await repo.importJson(JSON.stringify(old));
      expect(await repo.canvas.list()).toEqual([]);
      expect(await repo.canvas.cards()).toEqual([]);
    });

    it('r13-u5w1 data stage v6: labels, sections, day entries and connections – written and removed by applyChangeSet, every field read back as written (booleans, JSON values, absent = absent), a pinboard takes its connections, export and import carry them; an older import reads them as empty', async () => {
      const repo = make();
      const column = { id: 'c1', name: 'Projekt', colorKey: 'red' as const, order: 0, slots: [{ id: 'p1', label: 'Plan' }, { id: 'p2', label: 'Do' }, { id: 'p3', label: 'Done' }], slotMode: 'stages' as const, createdAt: 1, updatedAt: 1 };
      await repo.putColumns([column]);
      const label: Label = { id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 2 };
      const app: Label = { id: 'l0', name: 'Überall', icon: 'flag', order: 1, createdAt: 1, updatedAt: 1 };
      const first: Recurrence = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', slotId: 'p2', counts: true, unit: 'week', every: 1, weekdays: [1, 3], from: '2026-10-05', until: '2026-10-18', pause: { restCount: 9 }, start: '07:00', end: '07:45', goal: { target: 30, since: '2026-10-05', by: '2026-12-31', atGoal: 'end' }, createdAt: 1, updatedAt: 1 };
      const next: Recurrence = { id: 's1~2026-10-26', seriesId: 's1', title: 'Laufen', columnId: 'c1', counts: false, unit: 'week', every: 1, timesPerWeek: 3, from: '2026-10-26', count: 9, kind: 'event', labelId: 'l1', createdAt: 2, updatedAt: 2 };
      const day: RecurrenceDay = { id: 's1~2026-10-07', seriesId: 's1', key: '2026-10-07', doneAt: 5, skipped: false, movedDate: '2026-10-08', movedStart: '08:00', movedEnd: '08:30', updatedAt: 5 };
      const week: RecurrenceDay = { id: 's1~2026-W43', seriesId: 's1', key: '2026-W43', skipped: true, updatedAt: 6 };
      const weekItem: Item = { ...base, id: 's1~2026-W41', columnId: 'c1', recurrenceId: 's1', kind: 'event', labelId: 'l1', slotId: 'p2' };
      const edge: CanvasEdge = { id: canvasEdgeId('cv', 'cv~doc~d1', 'cv~doc~d2'), canvasId: 'cv', fromCardId: 'cv~doc~d1', toCardId: 'cv~doc~d2', ends: 'both', label: 'dann', colorKey: 'green', createdAt: 1, updatedAt: 1 };
      const bare: CanvasEdge = { id: canvasEdgeId('cv', 'cv~doc~d1', 'cv~doc~d3'), canvasId: 'cv', fromCardId: 'cv~doc~d3', toCardId: 'cv~doc~d1', ends: 'end', createdAt: 1, updatedAt: 1 };
      await repo.applyChangeSet({ canvases: [board('cv')], canvasCards: [card('cv', 'd1', { shape: 'ellipse' })], labels: [label, app], recurrences: [next, first], recurrenceDays: [week, day], items: [weekItem], canvasEdges: [edge, bare] });
      expect(await repo.labels.list()).toEqual([label, app]);
      expect(await repo.recurrences.list()).toEqual([first, next]);
      expect(await repo.recurrences.days()).toEqual([day, week]);
      expect(await repo.canvasEdges.list()).toEqual([edge, bare].sort((a, b) => (a.id < b.id ? -1 : 1)));
      expect((await repo.allItems()).find((i) => i.id === weekItem.id)).toEqual(weekItem);
      expect((await repo.canvas.cards())[0].shape).toBe('ellipse');
      expect((await repo.loadMeta()).columns[0]).toEqual(column);
      // export → import gives the same rows
      const bundle = JSON.parse(await repo.exportJson()) as ExportBundle;
      expect([bundle.labels.length, bundle.recurrences.length, bundle.recurrenceDays.length, bundle.canvasEdges.length]).toEqual([2, 2, 2, 2]);
      await repo.importJson(JSON.stringify(bundle));
      expect(JSON.parse(await repo.exportJson())).toEqual({ ...bundle, exportedAt: expect.any(Number) });
      // removals: each table on its own; removing a pinboard takes its connections like its cards
      await repo.applyChangeSet({ deleteLabelIds: ['l0'], deleteRecurrenceIds: ['s1~2026-10-26'], deleteRecurrenceDayIds: ['s1~2026-W43'], deleteCanvasEdgeIds: [bare.id] });
      expect((await repo.labels.list()).map((l) => l.id)).toEqual(['l1']);
      expect((await repo.recurrences.list()).map((r) => r.id)).toEqual(['s1']);
      expect((await repo.recurrences.days()).map((d) => d.id)).toEqual([day.id]);
      expect((await repo.canvasEdges.list()).map((e) => e.id)).toEqual([edge.id]);
      await repo.applyChangeSet({ deleteCanvasIds: ['cv'] });
      expect(await repo.canvasEdges.list()).toEqual([]);
      // an import from before the stage has none of the lists: empty
      await repo.importJson(JSON.stringify({ version: 1, exportedAt: 1, columns: [], timeRanges: [], items: [], documents: [], itemDocuments: [] }));
      expect([await repo.labels.list(), await repo.recurrences.list(), await repo.recurrences.days(), await repo.canvasEdges.list()]).toEqual([[], [], [], []]);
    });

    it('plainTexts reads the plain text a page at a time in id order; itemsFor and linksAll', async () => {
      const repo = make();
      for (const id of ['d3', 'd1', 'd2']) await repo.documents.put({ ...doc(id), markdown: `# Titel ${id}\n**fett** und \`code\`` });
      const first = await repo.documents.plainTexts({ limit: 2 });
      expect(first).toEqual([
        { id: 'd1', text: 'Titel d1\nfett und code' },
        { id: 'd2', text: 'Titel d2\nfett und code' },
      ]);
      expect(await repo.documents.plainTexts({ after: 'd2', limit: 2 })).toEqual([{ id: 'd3', text: 'Titel d3\nfett und code' }]);
      expect(await repo.documents.plainTexts({ after: 'd3' })).toEqual([]);
      await repo.documents.link({ itemId: 'i1', documentId: 'd1', sort: 0 });
      await repo.documents.link({ itemId: 'i2', documentId: 'd1', sort: 3 });
      expect((await repo.documents.itemsFor('d1')).map((l) => l.itemId).sort()).toEqual(['i1', 'i2']);
      expect(await repo.documents.linksAll()).toHaveLength(2);
    });
  });
}
