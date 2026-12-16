// Documents in the store (r12c/p15b requirement 3, early check (b), (c), (e)): actions with one undo entry each (sections
// `documents` and `documentLinks`, C-E12) – undo and redo, also after a reload; text saves without a link per autosave, one
// version per document (no conflict copy from a revision of this app session, a conflict copy for a foreign one), the error path;
// index and links in memory follow every write (item deletion, undo, sync); effort instead of time with 2000 documents of
// realistic size: the search reads no document after the plain-text index is built, an autosave reads none, the start path
// reads none (spy on the reads of the table `documents`).

import type { DBCore, DBCoreTable } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { metaOf } from '../../src/core/domain/documents';
import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import type { Document, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { type AppDb, createDb } from '../../src/core/store/db';
import type { ExportBundle, Repository } from '../../src/core/store/repository';
import { documentLoad } from '../../src/core/store/seed';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { coldStartReport, resetPerfMarks } from '../../src/dev/perfMarks';
import { getRepository, setRepositoryForTests, useAppStore, writesSettled } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const week = isoWeekOf('2026-10-09');
const state = () => useAppStore.getState();
/** Conflict-copy label at the fixed test time (Friday 9 October 2026, 12:00). */
const LABEL = 'dieses Gerät, 2026-10-09 12:00';

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function startStore(repo: Repository): Promise<Repository> {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  return repo;
}

const freshStore = () => startStore(createRepository(createDb(`docs-${n++}`)));

/** A new start on the same database (page reload): new undo stack from the log, no redo, index from document_meta. */
const reload = () => startStore(getRepository());

async function twoItems(): Promise<[Item, Item]> {
  const col = state().columns[0];
  const a = await state().createItem({ title: 'A', columnId: col.id, week });
  const b = await state().createItem({ title: 'B', columnId: col.id, week });
  return [a, b];
}

async function allDocs(): Promise<Document[]> {
  return (JSON.parse(await getRepository().exportJson()) as ExportBundle).documents;
}

/** Index in memory = index in the database = metaOf over every stored document. */
async function expectIndexInStep(): Promise<void> {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const expected = (await allDocs()).map(metaOf).sort(byId);
  expect([...state().docIndex.values()].sort(byId)).toEqual(expected);
  expect([...(await getRepository().documents.list())].sort(byId)).toEqual(expected);
}

/** Links in memory = links in the database (per item, in order). */
async function expectLinksInStep(): Promise<void> {
  const stored = await getRepository().documents.linksAll();
  const mem = [...state().docLinks.values()].flat();
  const key = (l: { itemId: string; documentId: string }) => `${l.itemId}|${l.documentId}`;
  expect(mem.map((l) => [key(l), l.sort]).sort()).toEqual(stored.map((l) => [key(l), l.sort]).sort());
}

const emptyDiff = (): SyncDataDiff => {
  const table = () => ({ put: [], remove: [] });
  return { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 };
};

describe('document actions with undo and redo (sections documents and documentLinks)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('createDocument with a link: index and links at once, one entry; undo removes both, redo brings both back', async () => {
    const [a] = await twoItems();
    const id = (await state().createDocument({ kind: 'note', markdown: '# Einkauf\n- Äpfel', colorKey: 'green', linkTo: a.id }))!;
    expect(state().docIndex.get(id)).toMatchObject({ title: 'Einkauf', kind: 'note', colorKey: 'green' });
    expect(state().docLinks.get(a.id)?.map((l) => l.documentId)).toEqual([id]);
    expect(state().toast).toMatchObject({ text: 'Notiz angelegt', canUndo: true });
    const log = await getRepository().undo.all();
    expect(log.at(-1)).toMatchObject({ label: 'Notiz angelegt', patches: [] });
    expect(log.at(-1)?.documents?.[0]).toMatchObject({ id, before: null });
    await expectIndexInStep();
    await expectLinksInStep();
    await state().undo();
    expect(state().docIndex.has(id)).toBe(false);
    expect(state().docLinks.get(a.id)).toBeUndefined();
    expect(await getRepository().documents.get(id)).toBeUndefined();
    await expectIndexInStep();
    await expectLinksInStep();
    await state().redo();
    expect((await getRepository().documents.get(id))?.markdown).toBe('# Einkauf\n- Äpfel');
    expect(state().docLinks.get(a.id)?.map((l) => l.documentId)).toEqual([id]);
    await expectIndexInStep();
    await expectLinksInStep();
    // rejected: unknown kind, too large, an item that does not exist – nothing written
    expect(await state().createDocument({ kind: 'zettel' as never })).toBeUndefined();
    expect(await state().createDocument({ kind: 'document', markdown: 'x'.repeat(200_001) })).toBeUndefined();
    expect(state().toast?.text).toBe('Nicht gespeichert: Dokument zu groß (höchstens 200 kB)');
    expect(await state().createDocument({ kind: 'document', linkTo: 'weg' })).toBeUndefined();
    expect(state().docIndex.size).toBe(1);
  });

  it('undo of „created“ takes the document as it is now: redo brings back the text typed since, not the empty snapshot', async () => {
    const id = (await state().createDocument({ kind: 'document' }))!;
    const base = state().docIndex.get(id)!.updatedAt;
    expect(await state().saveDocumentText(id, 'getippt nach dem Anlegen', base)).toEqual({ ok: true });
    await state().undo();
    expect(await getRepository().documents.get(id)).toBeUndefined();
    await state().redo();
    expect((await getRepository().documents.get(id))?.markdown).toBe('getippt nach dem Anlegen');
    await reload(); // the entry in the log carries it too
    await state().undo();
    await state().redo(); // redo lives in memory: after the reload's undo it is there again
    expect((await getRepository().documents.get(id))?.markdown).toBe('getippt nach dem Anlegen');
    await expectIndexInStep();
  });

  it('rename and colour: undo and redo set only their field – a text saved after the rename survives its undo', async () => {
    const id = (await state().createDocument({ kind: 'note', title: 'Alt', markdown: 'Text', colorKey: 'blue' }))!;
    expect(await state().renameDocument(id, '  Neu  ')).toBe(true);
    expect(state().docIndex.get(id)?.title).toBe('Neu');
    expect(await state().setDocumentColor(id, 'red')).toBe(true);
    const base = state().docIndex.get(id)!.updatedAt;
    expect(await state().saveDocumentText(id, 'Text danach', base)).toEqual({ ok: true });
    await state().undo(); // colour back
    await state().undo(); // title back
    const doc = (await getRepository().documents.get(id))!;
    expect(doc).toMatchObject({ title: 'Alt', colorKey: 'blue', markdown: 'Text danach', kind: 'note' });
    await state().redo();
    expect((await getRepository().documents.get(id))!).toMatchObject({ title: 'Neu', colorKey: 'blue', markdown: 'Text danach' });
    await expectIndexInStep();
    // emptied title: the display title comes from the text
    expect(await state().renameDocument(id, '')).toBe(true);
    expect(state().docIndex.get(id)?.title).toBe('Text danach');
    expect(await state().setDocumentColor(id, undefined)).toBe(true);
    expect(state().docIndex.get(id)).not.toHaveProperty('colorKey');
    expect(await state().renameDocument(id, '')).toBe(false); // no change, no entry
    expect(await state().renameDocument('weg', 'x')).toBe(false);
    await expectIndexInStep();
  });

  it('link, unlink and reorder: one entry each, undo and redo, memory and database in step', async () => {
    const [a, b] = await twoItems();
    const d1 = (await state().createDocument({ kind: 'document', markdown: 'eins' }))!;
    const d2 = (await state().createDocument({ kind: 'document', markdown: 'zwei' }))!;
    const d3 = (await state().createDocument({ kind: 'document', markdown: 'drei' }))!;
    for (const d of [d1, d2, d3]) expect(await state().linkDocument(a.id, d)).toBe(true);
    expect(await state().linkDocument(b.id, d1)).toBe(true); // n:m
    expect(await state().linkDocument(a.id, d1)).toBe(false); // already linked
    expect(state().docLinks.get(a.id)?.map((l) => [l.documentId, l.sort])).toEqual([
      [d1, 0],
      [d2, 1],
      [d3, 2],
    ]);
    expect(await state().reorderItemDocuments(a.id, [d3, d1, d2])).toBe(true);
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d3, d1, d2]);
    expect(await state().reorderItemDocuments(a.id, [d3, d1])).toBe(false); // not exactly its documents
    expect(await state().unlinkDocument(a.id, d1)).toBe(true);
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d3, d2]);
    await expectLinksInStep();
    await state().undo(); // unlink
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d3, d1, d2]);
    await state().undo(); // reorder
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d1, d2, d3]);
    await expectLinksInStep();
    await state().redo();
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d3, d1, d2]);
    await expectLinksInStep();
  });

  it('r12c/p16b2 „verschieben“ (Alt): lösen + verknüpfen in ONE entry; undo puts it back on the source, redo moves again – also after a reload', async () => {
    const [a, b] = await twoItems();
    const d1 = (await state().createDocument({ kind: 'document', markdown: 'eins', linkTo: a.id }))!;
    const d2 = (await state().createDocument({ kind: 'note', markdown: 'zwei', linkTo: a.id }))!;
    const d3 = (await state().createDocument({ kind: 'document', markdown: 'drei', linkTo: b.id }))!;
    const stack = (await getRepository().undo.all()).length;
    expect(await state().moveDocument(a.id, b.id, d1)).toBe(true);
    expect(state().toast).toMatchObject({ text: 'Dokument verschoben', canUndo: true });
    expect((await getRepository().undo.all()).length).toBe(stack + 1);
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d2]);
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d3, d1]);
    expect(state().docCountByItem.get(a.id)).toBe(1);
    expect(state().docCountByItem.get(b.id)).toBe(2);
    await expectLinksInStep();
    // nothing to move: the target carries it already, the same task, not on the source – no entry
    expect(await state().moveDocument(a.id, b.id, d3)).toBe(false);
    expect(await state().moveDocument(b.id, b.id, d1)).toBe(false);
    expect((await getRepository().undo.all()).length).toBe(stack + 1);

    await reload(); // the entry comes from the log with both link edits (C-E12 (2))
    await state().undo();
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d1, d2]); // back in its place on the source
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d3]);
    await expectLinksInStep();
    await state().redo();
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d2]);
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d3, d1]);
    await expectLinksInStep();
  });

  it('r12c/p16b2 Shift-drop: adoptDocuments links every document of the source the target lacks, one entry, no copies; undo and redo', async () => {
    const [a, b] = await twoItems();
    const d1 = (await state().createDocument({ kind: 'document', markdown: 'eins', linkTo: a.id }))!;
    const d2 = (await state().createDocument({ kind: 'document', markdown: 'zwei', linkTo: a.id }))!;
    const d3 = (await state().createDocument({ kind: 'document', markdown: 'drei', linkTo: a.id }))!;
    expect(await state().linkDocument(b.id, d2)).toBe(true); // b carries one of them already
    const docsBefore = (await allDocs()).length;
    expect(await state().adoptDocuments(a.id, b.id)).toBe(true);
    expect(state().toast).toMatchObject({ text: '2 Dokumente übernommen', canUndo: true });
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d2, d1, d3]);
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d1, d2, d3]); // the source keeps them (n:m)
    expect((await allDocs()).length).toBe(docsBefore); // no copies
    expect(state().docCountByItem.get(b.id)).toBe(3);
    await expectLinksInStep();
    expect(await state().adoptDocuments(a.id, b.id)).toBe(false); // nothing left to take
    await state().undo();
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d2]);
    expect(state().docCountByItem.get(b.id)).toBe(1);
    await expectLinksInStep();
    await state().redo();
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([d2, d1, d3]);
    await expectLinksInStep();
    // one document: the toast names its kind
    const [c] = await twoItems();
    const n = (await state().createDocument({ kind: 'note', markdown: 'Notiz', linkTo: c.id }))!;
    expect(await state().adoptDocuments(c.id, a.id)).toBe(true);
    expect(state().toast).toMatchObject({ text: 'Notiz übernommen' });
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([d1, d2, d3, n]);
  });

  it('(c) deleting a document: undo brings back the document, its links and their order – also after a reload', async () => {
    const [a, b] = await twoItems();
    const keep = (await state().createDocument({ kind: 'document', markdown: 'bleibt', linkTo: a.id }))!;
    const id = (await state().createDocument({ kind: 'document', title: 'Plan', markdown: '# Plan\n- [ ] x', linkTo: a.id }))!;
    expect(await state().linkDocument(b.id, id)).toBe(true);
    const before = await getRepository().documents.get(id);
    const linksBefore = await getRepository().documents.linksAll();
    expect(await state().deleteDocument(id)).toBe(true);
    expect(state().toast).toMatchObject({ text: 'Dokument gelöscht', canUndo: true });
    expect(state().docIndex.has(id)).toBe(false);
    expect(await getRepository().documents.itemsFor(id)).toEqual([]);
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([keep]);
    await expectIndexInStep();
    await expectLinksInStep();

    await reload(); // the entry comes from the log (persisted with its sections, C-E12 (2))
    expect(state().canUndo).toBe(true);
    expect(state().docIndex.has(id)).toBe(false);
    await state().undo();
    expect(await getRepository().documents.get(id)).toEqual(before);
    expect((await getRepository().documents.linksAll()).sort((x, y) => (x.itemId + x.documentId < y.itemId + y.documentId ? -1 : 1))).toEqual(
      linksBefore.sort((x, y) => (x.itemId + x.documentId < y.itemId + y.documentId ? -1 : 1)),
    );
    expect((await state().documentsFor(a.id)).map((d) => d.id)).toEqual([keep, id]);
    expect((await state().documentsFor(b.id)).map((d) => d.id)).toEqual([id]);
    await expectIndexInStep();
    await expectLinksInStep();
    await state().redo();
    expect(await getRepository().documents.get(id)).toBeUndefined();
    await expectIndexInStep();
    await expectLinksInStep();
  });

  it('deleting an item leaves its documents in the library; links in memory follow, undo brings them back', async () => {
    const [a, b] = await twoItems();
    const id = (await state().createDocument({ kind: 'document', markdown: 'x', linkTo: a.id }))!;
    await state().linkDocument(b.id, id);
    await state().deleteItem(a.id);
    expect(state().docIndex.has(id)).toBe(true);
    expect(state().docLinks.has(a.id)).toBe(false);
    await expectLinksInStep();
    await state().undo();
    expect(state().docLinks.get(a.id)?.map((l) => l.documentId)).toEqual([id]);
    await expectLinksInStep();
  });
});

describe('r13-pw1 (V521): a load of the store while a text is read', () => {
  it('the read the load overtook reads the document again from the new data set – its text, never undefined', async () => {
    const repo = await freshStore();
    const id = (await state().createDocument({ kind: 'note', markdown: 'Erste Zeile\n\nZweite Zeile' }))!;
    await writesSettled();
    await reload(); // a new start: the preload store is empty, a text comes by a read
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const get = repo.documents.get.bind(repo.documents);
    const reads = vi.spyOn(repo.documents, 'get').mockImplementation(async (docId: string) => {
      await gate;
      return get(docId);
    });
    try {
      const read = state().preloadDocument(id);
      // the start's load once more while the read waits (as „Erneut versuchen“ runs it): the index is built anew
      await state().init();
      open();
      expect((await read)?.markdown).toBe('Erste Zeile\n\nZweite Zeile');
      expect(reads.mock.calls.filter(([docId]) => docId === id)).toHaveLength(2);
      expect(state().peekDocument(id)?.markdown, 'kept in the preload store of the new data set').toBe('Erste Zeile\n\nZweite Zeile');
    } finally {
      reads.mockRestore();
    }
  });
});

describe('(b) text saves: no link per autosave, one version per document', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('saveDocumentText writes only the text: no new link, the revision changes at once in the index', async () => {
    const [a] = await twoItems();
    const id = (await state().createDocument({ kind: 'document', title: 'Notiz', markdown: 'v0', linkTo: a.id }))!;
    const linkSpy = vi.spyOn(getRepository().documents, 'link');
    const base = state().docIndex.get(id)!.updatedAt;
    const pending = state().saveDocumentText(id, 'v1 mit Übung', base);
    const shown = state().docIndex.get(id)!;
    expect(shown.updatedAt).toBeGreaterThan(base); // synchronously, before the write
    expect(shown.preview).toBe('v1 mit Übung');
    expect(await pending).toEqual({ ok: true });
    expect(await state().saveDocumentText(id, 'v2', shown.updatedAt)).toEqual({ ok: true });
    expect(linkSpy).not.toHaveBeenCalled();
    expect(await getRepository().documents.linksAll()).toEqual([{ itemId: a.id, documentId: id, sort: 0 }]);
    expect(await getRepository().documents.get(id)).toMatchObject({ title: 'Notiz', markdown: 'v2', kind: 'document' });
    expect((await getRepository().undo.all()).map((e) => e.label)).toEqual(['Aufgabe angelegt', 'Aufgabe angelegt', 'Dokument angelegt']); // no entry per autosave
    await expectIndexInStep();
  });

  it('two writes of this app session on a stale base: no conflict copy (the second editor writes over the first)', async () => {
    const id = (await state().createDocument({ kind: 'document', markdown: 'Anfang' }))!;
    const base = state().docIndex.get(id)!.updatedAt;
    // two editors of the same document, both opened on `base`: one types, the other ticks a box on the old base
    expect(await state().saveDocumentText(id, 'Anfang\nvom ersten', base)).toEqual({ ok: true });
    expect(await state().saveDocumentText(id, '- [x] vom zweiten', base)).toEqual({ ok: true });
    const stored = (await getRepository().documents.get(id))!;
    expect(stored.markdown).toBe('- [x] vom zweiten');
    expect(stored.markdown).not.toContain('Konfliktkopie');
    expect(state().toast?.text).not.toContain('anderen Gerät');
  });

  it('a foreign version (sync) on a stale base: the stored text stays, the draft as conflict copy below; same text → nothing written', async () => {
    const id = (await state().createDocument({ kind: 'document', title: 'Notiz', markdown: '- [ ] a' }))!;
    const base = state().docIndex.get(id)!.updatedAt;
    const remote: Document = { ...(await getRepository().documents.get(id))!, markdown: '- [ ] a\n- [ ] von B', updatedAt: base + 10 };
    const diff = emptyDiff();
    diff.documents.put = [remote];
    diff.changes = 1;
    await state().applySyncDiff(diff);
    expect(state().docIndex.get(id)?.updatedAt).toBe(base + 10);
    await expectIndexInStep();
    expect(await state().saveDocumentText(id, '- [x] a', base)).toEqual({ ok: true });
    const merged = (await getRepository().documents.get(id))!;
    expect(merged.markdown).toBe(appendConflictCopy('- [ ] a\n- [ ] von B', '- [x] a', LABEL));
    expect(state().docIndex.get(id)?.updatedAt).toBe(merged.updatedAt); // open editors follow (r12c/p15b requirement 4 (a))
    expect(state().toast?.text).toBe('Dokument auf einem anderen Gerät geändert – dein Entwurf steht als Konfliktkopie darunter');
    await expectIndexInStep();
    // on the current version (the conflict copy is ours): written normally
    expect(await state().saveDocumentText(id, 'aufgeräumt', merged.updatedAt)).toEqual({ ok: true });
    expect((await getRepository().documents.get(id))!.markdown).toBe('aufgeräumt');
    await expectIndexInStep();
    // a foreign version with the same text as the draft: nothing written, the index shows the foreign revision
    const ours = state().docIndex.get(id)!.updatedAt;
    const same: Document = { ...(await getRepository().documents.get(id))!, markdown: 'gleich', updatedAt: ours + 50 };
    const again = emptyDiff();
    again.documents.put = [same];
    again.changes = 1;
    await state().applySyncDiff(again);
    expect(await state().saveDocumentText(id, 'gleich', ours)).toEqual({ ok: true });
    expect(await getRepository().documents.get(id)).toEqual(same);
    expect(state().docIndex.get(id)?.updatedAt).toBe(same.updatedAt);
    await expectIndexInStep();
  });

  it('the error path: the write fails → ok false „write“, the index shows the stored row again; too large → „size“; gone → „missing“', async () => {
    const id = (await state().createDocument({ kind: 'document', markdown: 'sicher' }))!;
    const row = state().docIndex.get(id)!;
    const repo = getRepository();
    const real = repo.applyChangeSet;
    repo.applyChangeSet = () => Promise.reject(new Error('Datenträger voll'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(await state().saveDocumentText(id, 'verloren?', row.updatedAt)).toEqual({ ok: false, reason: 'write' });
    } finally {
      repo.applyChangeSet = real;
      warn.mockRestore();
    }
    expect(state().docIndex.get(id)).toEqual(row);
    expect((await repo.documents.get(id))!.markdown).toBe('sicher');
    expect(await state().saveDocumentText(id, 'ä'.repeat(100_001), row.updatedAt)).toEqual({ ok: false, reason: 'size' });
    expect((await repo.documents.get(id))!.markdown).toBe('sicher');
    expect(await state().saveDocumentText('weg', 'x')).toEqual({ ok: false, reason: 'missing' });
    // and the next save goes through
    expect(await state().saveDocumentText(id, 'wieder da', row.updatedAt)).toEqual({ ok: true });
  });

  it('sync application keeps index and links in step: documents put and removed, links put and removed, items removed', async () => {
    const [a, b] = await twoItems();
    const id = (await state().createDocument({ kind: 'document', markdown: 'lokal', linkTo: a.id }))!;
    const diff = emptyDiff();
    diff.documents.put = [{ id: 'fremd', title: 'Fremd', markdown: '# von B', createdAt: 1, updatedAt: 2 }];
    diff.itemDocuments.put = [{ itemId: b.id, documentId: 'fremd', sort: 0 }];
    diff.changes = 2;
    await state().applySyncDiff(diff);
    expect(state().docIndex.get('fremd')).toMatchObject({ title: 'Fremd', kind: 'document' });
    await expectIndexInStep();
    await expectLinksInStep();
    const removal = emptyDiff();
    removal.documents.remove = [id];
    removal.items.remove = [b.id];
    removal.changes = 2;
    await state().applySyncDiff(removal);
    expect(state().docIndex.has(id)).toBe(false);
    expect(state().docLinks.size).toBe(0);
    await expectIndexInStep();
    await expectLinksInStep();
  });
});

/** A database whose reads of one table (default `documents`) are counted (Dexie DBCore middleware: requests that return values). */
function spiedDb(name: string, spied = 'documents'): { db: AppDb; reads: { count: number } } {
  const reads = { count: 0 };
  const db = createDb(name);
  db.use({
    stack: 'dbcore',
    name: 'documentReadSpy',
    create(down: DBCore): DBCore {
      return {
        ...down,
        table(tableName: string): DBCoreTable {
          const table = down.table(tableName);
          if (tableName !== spied) return table;
          return {
            ...table,
            get: (req) => {
              reads.count += 1;
              return table.get(req);
            },
            getMany: (req) => {
              reads.count += req.keys.length;
              return table.getMany(req);
            },
            query: (req) => {
              if (req.values) reads.count += 1;
              return table.query(req);
            },
            openCursor: (req) => {
              if (req.values) reads.count += 1;
              return table.openCursor(req);
            },
          };
        },
      };
    },
  });
  return { db, reads };
}

describe('(e) effort instead of time: 2000 documents of realistic size, no full scan', () => {
  it('start path, search after the plain-text index and an autosave read no document; building the index does (counter case)', async () => {
    const { db, reads } = spiedDb(`docs-effort-${n++}`);
    const repo = createRepository(db);
    await startStore(repo);
    const [a] = await twoItems();
    const load = documentLoad(2000, { now: Date.UTC(2026, 9, 1) });
    expect(load.filter((d) => d.markdown.length >= 50_000)).toHaveLength(20);
    const sizes = load.map((d) => d.markdown.length).sort((x, y) => x - y);
    expect(sizes[1000]).toBeGreaterThan(3000);
    expect(sizes[1000]).toBeLessThan(5000);
    await repo.applyChangeSet({ documents: load, documentLinks: load.slice(0, 50).map((d, i) => ({ itemId: a.id, documentId: d.id, sort: i })) });

    // start path: index rows and links only
    resetPerfMarks();
    reads.count = 0;
    await reload();
    expect(coldStartReport(false)).toMatchObject({ items: 2 }); // the start path ran (marks set)
    expect(reads.count).toBe(0);
    expect(state().docIndex.size).toBe(2000);
    expect(state().docLinks.get(a.id)).toHaveLength(50);

    // the search before the plain-text index: titles at once, the text still pending
    const early = state().searchDocuments('Kapitel');
    expect(early.contentPending).toBe(true);
    await state().loadDocTextIndex();
    expect(state().docTextStatus).toBe('ready');
    expect(reads.count).toBeGreaterThan(0); // counter case: building the index reads every document once

    // the search after the index: no read
    reads.count = 0;
    const hits = state().searchDocuments('ubung');
    expect(hits.contentPending).toBe(false);
    expect(hits.ids.length).toBeGreaterThan(100);
    expect(state().searchDocuments('load-00000').ids).toEqual([]); // ids are no text
    expect(state().searchDocuments('Größe prüfen').ids.length).toBeGreaterThan(0);
    expect(reads.count).toBe(0);

    // an autosave in the 50-kB document: no read of a document (the revision from the index row)
    const big = state().docIndex.get('load-00000')!;
    expect(big.size).toBeGreaterThanOrEqual(50_000);
    // the editor's load (requirement 4 (e)): one read into the preload store when the document is opened – not per autosave
    const opened = await state().preloadDocument('load-00000');
    const text = `${opened!.markdown}\nZebrastreifen`;
    reads.count = 0;
    expect(await state().saveDocumentText('load-00000', text, big.updatedAt)).toEqual({ ok: true });
    expect(await state().saveDocumentText('load-00000', `${text} zwei`, state().docIndex.get('load-00000')!.updatedAt)).toEqual({ ok: true });
    expect(reads.count).toBe(0);
    // the plain-text index follows the save (one document folded again), still without reading
    expect(state().searchDocuments('zebrastreifen zwei').ids).toEqual(['load-00000']);
    expect(reads.count).toBe(0);
  }, 120_000);

  it('the undo log with its text versions is read after the first frame, not on the way to it (P15B-B6)', async () => {
    const { db, reads } = spiedDb(`docs-undo-start-${n++}`, 'undo_log');
    await startStore(createRepository(db));
    const id = (await state().createDocument({ kind: 'document', markdown: 'a'.repeat(50_000) }))!;
    expect(await state().saveDocumentText(id, 'b'.repeat(50_000), state().docIndex.get(id)!.updatedAt)).toEqual({ ok: true });
    state().endTextSession(id, 'blur');
    await writesSettled();
    const log = await getRepository().undo.all();
    expect(log.map((e) => e.label.split(':')[0])).toEqual(['Dokument angelegt', 'Text bearbeitet']);
    reads.count = 0;
    let atReady = -1;
    const off = useAppStore.subscribe((s, prev) => {
      if (s.ready && !prev.ready) atReady = reads.count;
    });
    await reload();
    off();
    expect(atReady).toBe(0); // ready (the first frame) came before any read of the log
    expect(reads.count).toBeGreaterThan(0); // counter case: the start reads it right after
    expect(state().canUndo).toBe(true);
    await state().undo();
    expect((await getRepository().documents.get(id))?.markdown).toBe('a'.repeat(50_000));
  }, 60_000);
});

// r12c/p16c (Auftrag Paket 16c, Anforderung 1 und 2): the import of Markdown files and the text for an export.
describe('import of Markdown files and the document for an export (r12c/p16c)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  const two = [
    { title: 'Reiseplan', markdown: '# Reiseplan\n- [ ] Pass' },
    { title: 'einkauf', markdown: 'Milch' },
  ];

  it('(a) two files → two documents in ONE undo entry „2 Dokumente importiert“; undo takes both, redo brings both back – also after a reload', async () => {
    const ids = await state().importDocuments(two, '„riesig.md“ ist zu groß (höchstens 200 kB)');
    expect(ids).toHaveLength(2);
    expect(state().toast).toMatchObject({ text: '2 Dokumente importiert · „riesig.md“ ist zu groß (höchstens 200 kB)', canUndo: true });
    expect(state().docIndex.get(ids[0])).toMatchObject({ title: 'Reiseplan', kind: 'document' });
    expect(state().docIndex.get(ids[1])).toMatchObject({ title: 'einkauf', kind: 'document' });
    // the first file is the newest: the library lists it on top
    expect(state().docIndex.get(ids[0])!.updatedAt).toBeGreaterThan(state().docIndex.get(ids[1])!.updatedAt);
    expect(state().docLinks.size).toBe(0);
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ label: '2 Dokumente importiert', patches: [] });
    expect(log[0].documents?.map((e) => e.id)).toEqual(ids);
    await expectIndexInStep();

    await reload(); // the entry comes from the log with both documents
    await state().undo();
    expect(state().docIndex.size).toBe(0);
    expect(await allDocs()).toEqual([]);
    await expectIndexInStep();
    await state().redo();
    expect((await allDocs()).map((d) => d.markdown).sort()).toEqual(['# Reiseplan\n- [ ] Pass', 'Milch']);
    await expectIndexInStep();
  });

  it('one file: the toast says „1 Dokument importiert“; nothing to import → nothing written, no entry', async () => {
    const [id] = await state().importDocuments([two[0]]);
    expect(state().toast?.text).toBe('1 Dokument importiert');
    expect(state().docIndex.has(id)).toBe(true);
    expect(await state().importDocuments([])).toEqual([]);
    expect(await getRepository().undo.all()).toHaveLength(1);
  });

  it('a text over 200 kB refuses the whole call: nothing written, the toast says why', async () => {
    expect(await state().importDocuments([two[0], { title: 'groß', markdown: 'x'.repeat(200_001) }])).toEqual([]);
    expect(state().toast?.text).toBe('Nicht importiert: Dokument zu groß (höchstens 200 kB)');
    expect(state().docIndex.size).toBe(0);
    expect(await getRepository().undo.all()).toHaveLength(0);
  });

  it('imported documents are in the search and keep their text; the preload store holds the first one', async () => {
    const ids = await state().importDocuments(two);
    expect(state().peekDocument(ids[0])?.markdown).toBe('# Reiseplan\n- [ ] Pass');
    expect((await getRepository().documents.get(ids[1]))?.markdown).toBe('Milch');
    await state().loadDocTextIndex();
    expect(state().searchDocuments('milch').ids).toEqual([ids[1]]);
  });

  it('documentForExport: the title as shown and the newest text (a save still in the queue counts)', async () => {
    const id = (await state().createDocument({ kind: 'document', title: '', markdown: 'Erste Zeile\nzweite' }))!;
    expect(await state().documentForExport(id)).toEqual({ title: 'Erste Zeile', markdown: 'Erste Zeile\nzweite' });
    const base = state().docIndex.get(id)!.updatedAt;
    void state().saveDocumentText(id, 'neuer Text', base); // not awaited: the export waits behind the write
    expect(await state().documentForExport(id)).toEqual({ title: 'neuer Text', markdown: 'neuer Text' });
    await state().renameDocument(id, 'Mein Titel');
    expect((await state().documentForExport(id))?.title).toBe('Mein Titel');
    expect(await state().documentForExport('weg')).toBeUndefined();
  });
});
