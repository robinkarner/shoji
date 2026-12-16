// Pinboard actions in the store, the rest of r12c/p17a requirement 4 (C-E12, C-E13): every card and pinboard action is ONE undo
// entry – placing (never a second card of one target, CARD_DUPLICATE), moving with z in the same entry (a click leaves none),
// size, stacking, collapsing, removing, pinboards, notes from text, duplicate, paste; deleting a document or an item takes its
// cards along in the same entry, one removed by a sync leaves a placeholder (orphanCards); and the seed (requirement 5).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasCardId, DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { CategoryColorKey } from '../../src/core/domain/types';
import { validateCanvasCard } from '../../src/core/domain/validate';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const state = () => useAppStore.getState();
const T0 = new Date(2026, 9, 23, 10, 0, 0).getTime();
const week = isoWeekOf(todayLocal(new Date(T0)));

beforeEach(async () => {
  vi.setSystemTime(T0);
  await startStore(createRepository(createDb(`canvas-actions-${n++}`)));
});
afterEach(() => {
  vi.useRealTimers();
});

async function startStore(repo: Repository): Promise<void> {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
}

/** A new start on the same database (page reload): new undo stack from the log, no redo. */
const reload = () => startStore(getRepository());
const log = () => getRepository().undo.all();
const cardOf = (id: string) => [...state().canvasCards.values()].map((m) => m.get(id)).find(Boolean);
const newDoc = async (kind: 'note' | 'document', markdown: string, over: { title?: string; colorKey?: CategoryColorKey } = {}) =>
  (await state().createDocument({ kind, markdown, ...over }))!;
const newItem = (title: string, columnId = state().columns[0].id) => state().createItem({ title, columnId, week });

/** Memory = repository: pinboards and cards. */
async function expectInStep(): Promise<void> {
  const r = getRepository();
  expect(state().canvases).toEqual(await r.canvas.list());
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const stored = [...(await r.canvas.cards())].sort(byId);
  const mem = [...state().canvasCards.values()].flatMap((m) => [...m.values()]).sort(byId);
  expect(mem).toEqual(stored);
}

function emptyDiff(): SyncDataDiff {
  const table = () => ({ put: [], remove: [] });
  return { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 };
}

describe('placing documents, notes and items: one entry, never a second card of one target (CARD_DUPLICATE)', () => {
  it('placeDocumentOnCanvas and placeItemOnCanvas: ONE entry each; the kind follows the document; undo takes the card, the target stays', async () => {
    const docId = await newDoc('document', '# Plan');
    const noteId = await newDoc('note', 'Milch');
    const item = await newItem('Laufen');
    const before = (await log()).length;
    const doc = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 10, 10))!;
    const note = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, noteId, 300, 10))!;
    const it = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 600, 10))!;
    expect([doc, note, it]).toEqual([
      { cardId: canvasCardId(DEFAULT_CANVAS_ID, 'document', docId), existing: false },
      { cardId: canvasCardId(DEFAULT_CANVAS_ID, 'note', noteId), existing: false },
      { cardId: canvasCardId(DEFAULT_CANVAS_ID, 'item', item.id), existing: false },
    ]);
    expect([cardOf(doc.cardId)?.kind, cardOf(note.cardId)?.kind, cardOf(it.cardId)?.kind]).toEqual(['document', 'note', 'item']);
    expect([cardOf(doc.cardId)?.width, cardOf(it.cardId)?.width]).toEqual([360, 220]);
    expect(state().toast).toMatchObject({ text: 'Element auf die Pinnwand gelegt', canUndo: true });
    expect((await log()).length).toBe(before + 3);
    expect((await log()).at(-1)).toMatchObject({ label: 'Element auf die Pinnwand gelegt', canvasCards: [{ id: it.cardId, before: null }] });
    await state().undo();
    expect(cardOf(it.cardId)).toBeUndefined();
    expect(state().items[item.id]).toBeDefined(); // the item stays
    await expectInStep();
  });

  it('the same target again: „liegt schon hier“, no entry, the existing card – also a note offered as a document', async () => {
    const docId = await newDoc('note', 'Milch');
    const first = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 0, 0))!;
    const before = (await log()).length;
    expect(await state().addCard(DEFAULT_CANVAS_ID, 'document', docId, 500, 500)).toEqual({ cardId: first.cardId, existing: true });
    expect(state().toast).toMatchObject({ text: 'liegt schon hier' });
    expect((await log()).length).toBe(before);
    expect(cardOf(first.cardId)).toMatchObject({ x: 0, y: 0 });
    // on another pinboard the same document gets its own card
    const other = (await state().createCanvas('Projekt'))!;
    expect((await state().placeDocumentOnCanvas(other, docId, 0, 0))?.existing).toBe(false);
    // a target or pinboard that does not exist: nothing
    expect(await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, 'gibt-es-nicht', 0, 0)).toBeUndefined();
    expect(await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, 'gibt-es-nicht', 0, 0)).toBeUndefined();
    expect(await state().placeDocumentOnCanvas('gibt-es-nicht', docId, 0, 0)).toBeUndefined();
    await expectInStep();
  });

  it('R13-U3-B9 createItemDocumentOnCanvas: a new document of the item, its link and its card beside – ONE entry; undo takes all three, redo brings them back, also after a reload', async () => {
    const item = await newItem('Laufen');
    const itemCard = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 0, 0))!.cardId;
    const before = (await log()).length;
    const made = (await state().createItemDocumentOnCanvas(itemCard, 248, 0))!;
    expect(made.cardId).toBe(canvasCardId(DEFAULT_CANVAS_ID, 'document', made.documentId));
    expect(cardOf(made.cardId)).toMatchObject({ kind: 'document', refId: made.documentId, x: 248, y: 0 });
    expect(state().docIndex.get(made.documentId)).toMatchObject({ kind: 'document' });
    expect(state().docLinks.get(item.id)?.map((l) => l.documentId)).toEqual([made.documentId]);
    expect(state().toast).toMatchObject({ text: 'Dokument angelegt', canUndo: true });
    const entries = await log();
    expect(entries.length).toBe(before + 1);
    expect(entries.at(-1)).toMatchObject({ label: 'Dokument angelegt', documents: [{ id: made.documentId, before: null }], documentLinks: [{ before: null, after: { itemId: item.id, documentId: made.documentId } }], canvasCards: [{ id: made.cardId, before: null }] });
    expect(await getRepository().documents.linksFor([item.id])).toEqual([expect.objectContaining({ documentId: made.documentId })]);
    await expectInStep();
    await state().undo();
    expect(cardOf(made.cardId)).toBeUndefined();
    expect(state().docIndex.has(made.documentId)).toBe(false);
    expect(state().docLinks.get(item.id) ?? []).toEqual([]);
    expect(await getRepository().documents.get(made.documentId)).toBeUndefined();
    await state().redo();
    expect(cardOf(made.cardId)).toBeDefined();
    expect(state().docLinks.get(item.id)?.map((l) => l.documentId)).toEqual([made.documentId]);
    await reload();
    expect(cardOf(made.cardId)).toBeDefined();
    expect(state().docLinks.get(item.id)?.map((l) => l.documentId)).toEqual([made.documentId]);
    await expectInStep();
    // only an item card makes one
    const noteId = await newDoc('note', 'Milch');
    const note = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, noteId, 600, 0))!.cardId;
    expect(await state().createItemDocumentOnCanvas(note, 0, 300)).toBeUndefined();
    expect(await state().createItemDocumentOnCanvas('gibt-es-nicht', 0, 300)).toBeUndefined();
  });
});

describe('moving, size, stacking, collapsing, removing: one entry each, z in the same entry as the move', () => {
  let ids: string[];
  beforeEach(async () => {
    ids = [];
    for (const x of [0, 300, 600]) ids.push((await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, x, 0))!.cardId);
  });

  it('moveCards: the cards move and lie on top – ONE entry with place and z; undo puts back place and z together', async () => {
    const [a, b, c] = ids.map((id) => cardOf(id)!);
    const before = (await log()).length;
    expect(await state().moveCards([a.id, b.id], { x: 40, y: 24 })).toBe(true);
    const entries = await log();
    expect(entries).toHaveLength(before + 1);
    const entry = entries.at(-1)!;
    expect(entry.label).toBe('2 Karten verschoben');
    expect(entry.canvasCards?.map((e) => [e.id, e.after?.x, e.after?.y])).toEqual([
      [a.id, 40, 24],
      [b.id, 344, 24], // b lay at 304 (300 on the grid)
    ]);
    expect(entry.canvasCards!.every((e) => e.after!.z > c.z)).toBe(true); // to the front in the same entry
    expect(cardOf(a.id)!.z > c.z && cardOf(b.id)!.z > cardOf(a.id)!.z).toBe(true);
    await state().undo();
    expect([cardOf(a.id), cardOf(b.id)].map((x) => [x!.x, x!.y, x!.z])).toEqual([
      [a.x, a.y, a.z],
      [b.x, b.y, b.z],
    ]);
    await state().redo();
    expect(cardOf(a.id)).toMatchObject({ x: 40, y: 24 });
    await expectInStep();
  });

  it('a click without movement changes neither place nor z and leaves no entry', async () => {
    const before = await log();
    const cards = ids.map((id) => cardOf(id));
    expect(await state().moveCards([ids[0]], { x: 0, y: 0 })).toBe(false);
    expect(await state().moveCards([ids[0]], { x: 0.4, y: -0.3 })).toBe(false);
    expect(ids.map((id) => cardOf(id))).toEqual(cards);
    expect(await log()).toEqual(before);
  });

  it('„Nach vorn“ / „Nach hinten“ are entries of their own; none for the card that lies there already', async () => {
    expect(await state().bringToFront([ids[2]])).toBe(false);
    expect(await state().bringToFront([ids[0]])).toBe(true);
    expect(state().toast?.text).toBe('Nach vorn geholt');
    expect(cardOf(ids[0])!.z > cardOf(ids[2])!.z).toBe(true);
    expect(await state().sendToBack([ids[0]])).toBe(true);
    expect((await log()).at(-1)?.label).toBe('Nach hinten gelegt');
    expect(cardOf(ids[0])!.z < cardOf(ids[1])!.z).toBe(true);
    await state().undo();
    expect(cardOf(ids[0])!.z > cardOf(ids[2])!.z).toBe(true);
    await state().undo();
    expect(cardOf(ids[0])!.z < cardOf(ids[1])!.z).toBe(true); // back where it was
    await expectInStep();
  });

  it('resizeCard, setCardCollapsed, removeCards: one entry each, undo restores; removing keeps the note', async () => {
    const note = cardOf(ids[0])!;
    expect(await state().resizeCard(note.id, { width: 333, height: 250 })).toBe(true);
    expect(cardOf(note.id)).toMatchObject({ width: 336, height: 250 });
    expect(await state().resizeCard(note.id, { width: 336 })).toBe(false); // unchanged
    expect(await state().resizeCard(note.id, { height: null })).toBe(true);
    expect(cardOf(note.id)?.height).toBeUndefined();
    expect(await state().setCardCollapsed([note.id, ids[1]], true)).toBe(true);
    expect((await log()).at(-1)?.label).toBe('2 Karten eingeklappt');
    expect(await state().setCardCollapsed([note.id], true)).toBe(false);
    expect(await state().removeCards([note.id])).toBe(true);
    expect(state().toast?.text).toBe('Karte entfernt · Notiz bleibt unter „Markdown“');
    expect(cardOf(note.id)).toBeUndefined();
    expect(state().docIndex.has(note.refId)).toBe(true); // the note stays (in the library)
    await state().undo();
    expect(cardOf(note.id)).toMatchObject({ collapsed: true, width: 336 });
    await state().undo();
    await state().undo();
    expect(cardOf(note.id)).toMatchObject({ collapsed: false, width: 336, height: 250 });
    await expectInStep();
  });
});

describe('pinboards: create, rename, delete with its cards (one entry each); the last one stays', () => {
  it('createCanvas after the others, renameCanvas, deleteCanvas takes its cards; undo brings pinboard and cards back', async () => {
    const id = (await state().createCanvas('  Projekt  '))!;
    expect(state().canvases.map((c) => [c.title, c.order])).toEqual([
      ['Allgemein', 0],
      ['Projekt', 1],
    ]);
    expect(await state().createCanvas('   ')).toBeUndefined();
    expect(await state().renameCanvas(id, 'Umzug')).toBe(true);
    expect(await state().renameCanvas(id, 'Umzug')).toBe(false);
    const { documentId, cardId } = (await state().createNoteOnCanvas(id, 0, 0))!;
    const before = (await log()).length;
    expect(await state().deleteCanvas(id)).toBe(true);
    expect((await log()).length).toBe(before + 1);
    expect((await log()).at(-1)).toMatchObject({ label: 'Pinnwand gelöscht', canvases: [{ id, after: null }], canvasCards: [{ id: cardId, after: null }] });
    expect(state().canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(state().canvasCards.has(id)).toBe(false);
    expect(state().docIndex.has(documentId)).toBe(true); // the note stays
    await expectInStep();
    await state().undo();
    expect(state().canvases.find((c) => c.id === id)?.title).toBe('Umzug');
    expect(cardOf(cardId)).toBeDefined();
    await state().redo();
    expect(cardOf(cardId)).toBeUndefined();
    await expectInStep();
  });

  it('the last pinboard cannot be deleted', async () => {
    expect(await state().deleteCanvas(DEFAULT_CANVAS_ID)).toBe(false);
    expect(state().toast?.text).toBe('Die letzte Pinnwand bleibt');
    expect(state().canvases).toHaveLength(1);
  });
});

describe('notes from text, duplicate, paste: one entry each', () => {
  it('createNoteFromText: the text as the note, line breaks normalised; an empty text makes nothing', async () => {
    const created = (await state().createNoteFromText(DEFAULT_CANVAS_ID, '﻿Zeile 1\r\nZeile 2', 8, 8))!;
    expect((await getRepository().documents.get(created.documentId))?.markdown).toBe('Zeile 1\nZeile 2');
    expect((await log()).at(-1)).toMatchObject({ label: 'Notiz angelegt', documents: [{ id: created.documentId, before: null }], canvasCards: [{ id: created.cardId, before: null }] });
    expect(await state().createNoteFromText(DEFAULT_CANVAS_ID, '  \n ', 0, 0)).toBeUndefined();
    await state().undo();
    expect(await getRepository().documents.get(created.documentId)).toBeUndefined();
    expect(cardOf(created.cardId)).toBeUndefined();
  });

  it('duplicateCards: a note → a new note with the same text and colour, a document → „Kopie“ as a new document; 16 px offset, on top; item cards not; ONE entry', async () => {
    const noteId = await newDoc('note', 'Milch, Brot', { colorKey: 'green' });
    const docId = await newDoc('document', '# Plan\n\nText', { title: 'Plan' });
    const item = await newItem('Laufen');
    const nId = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, noteId, 0, 0))!.cardId;
    const dId = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 400, 0))!.cardId;
    const iId = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 800, 0))!.cardId;
    const before = (await log()).length;
    const copies = await state().duplicateCards([nId, dId, iId]);
    expect(copies).toHaveLength(2);
    expect((await log()).length).toBe(before + 1);
    expect((await log()).at(-1)?.label).toBe('2 Karten dupliziert');
    const [noteCopy, docCopy] = copies.map((id) => cardOf(id)!);
    expect(noteCopy).toMatchObject({ kind: 'note', x: 16, y: 16 });
    expect(docCopy).toMatchObject({ kind: 'document', x: 416, y: 16 });
    expect(noteCopy.z > cardOf(iId)!.z).toBe(true);
    expect(noteCopy.refId).not.toBe(noteId);
    expect(await getRepository().documents.get(noteCopy.refId)).toMatchObject({ kind: 'note', markdown: 'Milch, Brot', colorKey: 'green' });
    expect(await getRepository().documents.get(docCopy.refId)).toMatchObject({ kind: 'document', title: 'Plan (Kopie)', markdown: '# Plan\n\nText' });
    expect(await state().duplicateCards([iId])).toEqual([]); // item cards are not duplicated
    await state().undo(); // one undo takes both copies, documents and cards
    expect(copies.map(cardOf)).toEqual([undefined, undefined]);
    expect(await getRepository().documents.get(noteCopy.refId)).toBeUndefined();
    await expectInStep();
  });

  it('pasteCards: notes become new notes; a document already here → „liegt schon hier“ and the existing card; on another pinboard it is placed', async () => {
    const noteId = await newDoc('note', 'Idee');
    const docId = await newDoc('document', '# Plan');
    const nId = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, noteId, 100, 100))!.cardId;
    const dId = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 400, 160))!.cardId;
    const copied = [cardOf(nId)!, cardOf(dId)!];
    // the same pinboard: the note again (a new one), the document lies here already
    const before = (await log()).length;
    const here = await state().pasteCards(DEFAULT_CANVAS_ID, copied, { x: 1000, y: 1000 });
    expect(here.existing).toEqual([dId]);
    expect(here.created).toHaveLength(1);
    expect(cardOf(here.created[0])).toMatchObject({ kind: 'note', x: 1000, y: 1000 });
    expect(state().toast?.text).toBe('Karte eingefügt · 1 Karte liegt schon hier');
    expect((await log()).length).toBe(before + 1);
    // only the document: nothing placed, the toast says why, no entry
    expect(await state().pasteCards(DEFAULT_CANVAS_ID, [cardOf(dId)!], { x: 0, y: 0 })).toEqual({ created: [], existing: [dId] });
    expect(state().toast?.text).toBe('liegt schon hier');
    expect((await log()).length).toBe(before + 1);
    // another pinboard: both placed, the arrangement kept
    const other = (await state().createCanvas('Projekt'))!;
    const there = await state().pasteCards(other, copied, { x: 0, y: 0 });
    expect(there.existing).toEqual([]);
    expect(there.created.map((id) => [cardOf(id)!.kind, cardOf(id)!.x, cardOf(id)!.y])).toEqual([
      ['note', 0, 0],
      ['document', 296, 56], // the note lay at 104 (100 on the grid), the document 296 and 56 from it
    ]);
    expect(cardOf(there.created[1])!.refId).toBe(docId);
    await state().undo();
    expect(state().canvasCards.has(other)).toBe(false);
    await expectInStep();
  });
});

describe('a target goes: its cards go in the same entry; one removed by a sync leaves a placeholder (orphanCards)', () => {
  it('deleting a document takes its cards on every pinboard in the SAME entry; undo brings document and cards back', async () => {
    const docId = await newDoc('document', '# Plan');
    const other = (await state().createCanvas('Projekt'))!;
    const a = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 0, 0))!.cardId;
    const b = (await state().placeDocumentOnCanvas(other, docId, 0, 0))!.cardId;
    const before = (await log()).length;
    expect(await state().deleteDocument(docId)).toBe(true);
    expect((await log()).length).toBe(before + 1);
    expect((await log()).at(-1)?.canvasCards?.map((e) => [e.id, e.after]).sort()).toEqual([
      [a, null],
      [b, null],
    ].sort());
    expect([cardOf(a), cardOf(b)]).toEqual([undefined, undefined]);
    expect(await getRepository().canvas.cards()).toEqual([]);
    await state().undo();
    expect(state().docIndex.has(docId)).toBe(true);
    expect([cardOf(a), cardOf(b)].every(Boolean)).toBe(true);
    await state().redo();
    expect([cardOf(a), cardOf(b)]).toEqual([undefined, undefined]);
    await expectInStep();
  });

  it('deleting an item takes its cards in the SAME entry and transaction; undo brings the item, then its cards – also after a reload', async () => {
    const item = await newItem('Laufen');
    const cardId = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 0, 0))!.cardId;
    const before = (await log()).length;
    const spy = vi.spyOn(getRepository(), 'applyChangeSet');
    await state().deleteItem(item.id);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual({ deleteItemIds: [item.id], deleteCanvasCardIds: [cardId] });
    spy.mockRestore();
    expect((await log()).length).toBe(before + 1);
    expect((await log()).at(-1)).toMatchObject({ kind: 'delete', items: [{ id: item.id }], canvasCards: [{ id: cardId, after: null }] });
    expect(cardOf(cardId)).toBeUndefined();
    expect(await getRepository().canvas.cards()).toEqual([]);
    await state().undo();
    expect(state().items[item.id]).toBeDefined();
    expect(cardOf(cardId)).toMatchObject({ kind: 'item', refId: item.id });
    await state().redo();
    expect(state().items[item.id]).toBeUndefined();
    expect(cardOf(cardId)).toBeUndefined();
    await reload();
    await state().undo();
    expect(state().items[item.id]).toBeDefined();
    expect(cardOf(cardId)).toBeDefined();
    await expectInStep();
  });

  it('an item without cards is deleted as before (no pinboard section in its entry)', async () => {
    const item = await newItem('Lesen');
    await state().deleteItem(item.id);
    expect((await log()).at(-1)).not.toHaveProperty('canvasCards');
    await state().undo();
    expect(state().items[item.id]).toBeDefined();
  });

  it('deleting a column with its items takes their cards in the same entry; undo brings column, items and cards', async () => {
    const column = state().columns[1];
    const item = await newItem('Arzt', column.id);
    const cardId = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 0, 0))!.cardId;
    await state().deleteColumn(column.id);
    expect(cardOf(cardId)).toBeUndefined();
    expect((await log()).at(-1)).toMatchObject({ label: 'Spalte gelöscht', canvasCards: [{ id: cardId, after: null }] });
    await state().undo();
    expect(state().columns.some((c) => c.id === column.id)).toBe(true);
    expect(state().items[item.id]).toBeDefined();
    expect(cardOf(cardId)).toBeDefined();
    await state().redo();
    expect(cardOf(cardId)).toBeUndefined();
    await expectInStep();
  });

  it('orphanCards: a card whose document a sync removed stays as a placeholder; „Alle entfernen“ is one entry', async () => {
    const docId = await newDoc('document', '# Weg');
    const keep = await newDoc('note', 'Bleibt');
    const gone = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 0, 0))!.cardId;
    await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, keep, 400, 0);
    expect(state().orphanCards(DEFAULT_CANVAS_ID)).toEqual([]);
    await state().applySyncDiff({ ...emptyDiff(), documents: { put: [], remove: [docId] }, changes: 1 });
    expect(cardOf(gone)).toBeDefined(); // never removed silently
    expect(state().orphanCards(DEFAULT_CANVAS_ID).map((c) => c.id)).toEqual([gone]);
    const before = (await log()).length;
    expect(await state().removeCards(state().orphanCards(DEFAULT_CANVAS_ID).map((c) => c.id))).toBe(true);
    expect((await log()).length).toBe(before + 1);
    expect(state().orphanCards(DEFAULT_CANVAS_ID)).toEqual([]);
    expect(state().orphanCards('gibt-es-nicht')).toEqual([]);
    await expectInStep();
  });
});

describe('seed (requirement 5): 12 cards by default, `canvas` cards as the load of 17b', () => {
  const valid = () => {
    const s = state();
    const cards = [...s.canvasCards.values()].flatMap((m) => [...m.values()]);
    for (const c of cards) {
      const errors = validateCanvasCard(c, {
        canvasIds: new Set(s.canvases.map((x) => x.id)),
        canvasCards: cards.filter((o) => o.canvasId === c.canvasId),
        refExists: (kind, id) => (kind === 'item' ? !!s.items[id] : s.docIndex.has(id)),
      });
      expect(errors, c.id).toEqual([]);
    }
    return cards;
  };

  it('the default seed lays 12 cards on „Allgemein“: notes, documents and items, every target there, each once', async () => {
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 4 });
    expect(state().canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    const cards = valid();
    expect(cards).toHaveLength(12);
    expect(cards.map((c) => c.kind).sort()).toEqual([...Array(3).fill('document'), ...Array(3).fill('item'), ...Array(6).fill('note')]);
  });

  it('canvas=40 lays 40 cards (notes, documents, items mixed), deterministic; the items stay as without it', async () => {
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 4 });
    const items = Object.keys(state().items).sort();
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 4, canvas: 40 });
    expect(Object.keys(state().items).sort()).toEqual(items);
    const cards = valid();
    expect(cards).toHaveLength(40);
    const kinds: Record<string, number> = {};
    for (const c of cards) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    expect(kinds).toEqual({ note: 20, document: 10, item: 10 });
    expect(state().settings.seedQuery).toBe('seed=42&weeks=2&cols=2&perCell=4&canvas=40');
    const first = cards.map((c) => [c.id, c.x, c.y]).sort();
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 4, canvas: 40 });
    expect(valid().map((c) => [c.id, c.x, c.y]).sort()).toEqual(first);
  });
});
