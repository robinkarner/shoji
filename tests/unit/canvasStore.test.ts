// Pinboards in the store (r12c/p17a requirement 4, early check (c)): the default pinboard on loading, „Notiz anlegen“ as ONE undo
// entry with the note and its card (sections documents and canvasCards, C-E12) – undo takes card AND note away in one transaction,
// redo brings both back, also after a reload; a failing undo changes nothing; the pinboard part of a sync is applied to memory and
// repository.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasCardId, canvasEdgeId, DEFAULT_CANVAS_ID, defaultCanvas } from '../../src/core/canvas/cardRules';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { CanvasCard } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const state = () => useAppStore.getState();
const T0 = new Date(2026, 9, 23, 10, 0, 0).getTime();

beforeEach(() => {
  vi.setSystemTime(T0);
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

const freshStore = () => startStore(createRepository(createDb(`canvas-store-${n++}`)));
/** A new start on the same database (page reload): new undo stack from the log, no redo. */
const reload = () => startStore(getRepository());

const cardsOf = (canvasId = DEFAULT_CANVAS_ID) => [...(state().canvasCards.get(canvasId)?.values() ?? [])];

/** Memory = repository: pinboards, cards and the note documents. */
async function expectInStep(): Promise<void> {
  const r = getRepository();
  expect(state().canvases).toEqual(await r.canvas.list());
  const stored = [...(await r.canvas.cards())].sort((a, b) => (a.id < b.id ? -1 : 1));
  const mem = [...state().canvasCards.values()].flatMap((m) => [...m.values()]).sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(mem).toEqual(stored);
  for (const card of stored) expect(state().docIndex.has(card.refId), card.refId).toBe(!!(await r.documents.get(card.refId)));
}

describe('the default pinboard „Allgemein“ (requirement 1, C-E5 a)', () => {
  it('is created on the first start with its fixed id, once – a reload creates no second one', async () => {
    const repo = await freshStore();
    expect(state().canvases).toEqual([{ id: DEFAULT_CANVAS_ID, title: 'Allgemein', order: 0, createdAt: 0, updatedAt: 0 }]); // fixed stamps (P17A-B1)
    vi.setSystemTime(T0 + 60_000);
    await reload();
    expect(await repo.canvas.list()).toEqual([defaultCanvas()]);
    expect(await repo.undo.all()).toEqual([]); // no undo entry for it
  });
});

describe('createNoteOnCanvas: note and card in ONE undo entry (early check (c))', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('writes the note document and its card at once, one entry with both sections; the card on the grid above the others', async () => {
    const before = (await getRepository().undo.all()).length;
    const created = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 101, 43))!;
    expect(created.cardId).toBe(canvasCardId(DEFAULT_CANVAS_ID, 'note', created.documentId));
    const card = state().canvasCards.get(DEFAULT_CANVAS_ID)?.get(created.cardId);
    expect(card).toMatchObject({ kind: 'note', refId: created.documentId, x: 104, y: 40, width: 240, collapsed: false });
    expect(card?.height).toBeUndefined();
    expect(state().docIndex.get(created.documentId)).toMatchObject({ kind: 'note', title: 'Ohne Titel' });
    expect(state().toast).toMatchObject({ text: 'Notiz angelegt', canUndo: true });
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(before + 1);
    const entry = log.at(-1)!;
    expect(entry).toMatchObject({ label: 'Notiz angelegt', patches: [] });
    expect(entry.documents).toEqual([{ id: created.documentId, before: null, after: expect.objectContaining({ id: created.documentId, kind: 'note', markdown: '' }) }]);
    expect(entry.canvasCards).toEqual([{ id: created.cardId, before: null, after: card }]);
    await expectInStep();
    const second = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 400, 40))!;
    expect(state().canvasCards.get(DEFAULT_CANVAS_ID)!.get(second.cardId)!.z > card!.z).toBe(true);
    expect(await state().createNoteOnCanvas('gibt-es-nicht', 0, 0)).toBeUndefined();
    expect(await getRepository().undo.all()).toHaveLength(before + 2);
  });

  it('r13-pw1 (PW1-E2): with the size of a marquee – the corner off the grid, that width and a fixed height – in ONE entry; undo takes it away', async () => {
    const before = (await getRepository().undo.all()).length;
    const created = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 101, 43, { width: 300, height: 200 }))!;
    const card = state().canvasCards.get(DEFAULT_CANVAS_ID)?.get(created.cardId);
    expect(card).toMatchObject({ kind: 'note', refId: created.documentId, x: 101, y: 43, width: 300, height: 200 });
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(before + 1);
    expect(log.at(-1)).toMatchObject({ label: 'Notiz angelegt' });
    expect(log.at(-1)!.canvasCards).toEqual([{ id: created.cardId, before: null, after: card }]);
    await expectInStep();
    await state().undo();
    expect(cardsOf()).toEqual([]);
    expect(state().docIndex.has(created.documentId)).toBe(false);
    await expectInStep();
  });

  it('ONE undo takes card AND note away (memory and repository); redo brings both back', async () => {
    const { documentId, cardId } = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 0))!;
    const card = cardsOf()[0];
    await state().undo();
    expect(cardsOf()).toEqual([]);
    expect(state().docIndex.has(documentId)).toBe(false);
    expect(await getRepository().documents.get(documentId)).toBeUndefined();
    expect(await getRepository().canvas.cards()).toEqual([]);
    expect(state().canUndo).toBe(false); // nothing else on the stack: the one entry held both
    await expectInStep();
    await state().redo();
    expect(cardsOf().map((c) => c.id)).toEqual([cardId]);
    expect(cardsOf()[0]).toEqual({ ...card, updatedAt: cardsOf()[0].updatedAt });
    expect(state().docIndex.get(documentId)?.kind).toBe('note');
    expect((await getRepository().documents.get(documentId))?.kind).toBe('note');
    await expectInStep();
  });

  it('after a reload the entry from the log does the same: undo removes card and note, redo brings both', async () => {
    const { documentId, cardId } = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 64, 64))!;
    await reload();
    expect(cardsOf().map((c) => c.id)).toEqual([cardId]);
    expect(state().undoTop).toEqual({ label: 'Notiz angelegt', view: 'board' });
    await state().undo();
    expect(cardsOf()).toEqual([]);
    expect(await getRepository().documents.get(documentId)).toBeUndefined();
    await state().redo();
    expect(cardsOf().map((c) => c.id)).toEqual([cardId]);
    expect(await getRepository().documents.get(documentId)).toBeDefined();
    await expectInStep();
  });

  it('a failing undo writes nothing: card and note stay, the entry stays on the stack (one transaction)', async () => {
    const { documentId } = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 0))!;
    const repo = getRepository();
    const spy = vi.spyOn(repo, 'applyChangeSet').mockRejectedValueOnce(new Error('IndexedDB voll'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await state().undo();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ deleteDocumentIds: [documentId], deleteCanvasCardIds: [canvasCardId(DEFAULT_CANVAS_ID, 'note', documentId)] });
    expect(state().toast?.text).toBe('Rückgängig fehlgeschlagen');
    expect(cardsOf()).toHaveLength(1);
    expect(state().docIndex.has(documentId)).toBe(true);
    expect(state().canUndo).toBe(true);
    spy.mockRestore();
    warn.mockRestore();
    await state().undo();
    expect(cardsOf()).toEqual([]);
    await expectInStep();
  });

  it('undo of a card whose pinboard was removed meanwhile (sync) takes away the note and leaves no card behind', async () => {
    await state().applySyncDiff({ ...emptyDiff(), canvases: { put: [{ id: 'cv2', title: 'Projekt', order: 1, createdAt: T0, updatedAt: T0 }], remove: [] }, changes: 1 });
    const { documentId } = (await state().createNoteOnCanvas('cv2', 0, 0))!;
    await state().undo();
    await state().redo();
    expect(cardsOf('cv2')).toHaveLength(1);
    await state().applySyncDiff({ ...emptyDiff(), canvases: { put: [], remove: ['cv2'] }, canvasCards: { put: [], remove: [] }, changes: 1 });
    expect(state().canvasCards.has('cv2')).toBe(false);
    await state().undo(); // the note goes; there is no card to take
    expect(await getRepository().documents.get(documentId)).toBeUndefined();
    await state().redo(); // the note comes back, its card does not (the pinboard is gone)
    expect(await getRepository().documents.get(documentId)).toBeDefined();
    expect(await getRepository().canvas.cards()).toEqual([]);
    await expectInStep();
  });
});

function emptyDiff(): SyncDataDiff {
  const table = () => ({ put: [], remove: [] });
  return { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 };
}

describe('applySyncDiff: pinboards and cards of another device', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('puts and removes cards and pinboards in memory and repository, without an undo entry', async () => {
    const card: CanvasCard = { id: `${DEFAULT_CANVAS_ID}~doc~fremd`, canvasId: DEFAULT_CANVAS_ID, kind: 'document', refId: 'fremd', x: 8, y: 8, width: 360, z: 'a0', collapsed: true, createdAt: T0, updatedAt: T0 };
    const report = await state().applySyncDiff({ ...emptyDiff(), canvasCards: { put: [card], remove: [] }, changes: 1 });
    expect(report.skipped).toEqual([]);
    expect(cardsOf()).toEqual([card]); // a card whose target is not here (yet) stays: placeholder
    await expectInStep();
    await state().applySyncDiff({ ...emptyDiff(), canvasCards: { put: [], remove: [card.id] }, changes: 1 });
    expect(cardsOf()).toEqual([]);
    expect(await getRepository().undo.all()).toEqual([]);
    await expectInStep();
  });
});

// ── r13-z0 requirement 6 (Z-E5): the connections – one entry per action, undo and redo also after a reload ──

const edgesOf = (canvasId = DEFAULT_CANVAS_ID) => [...(state().canvasEdges.get(canvasId)?.values() ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1));

/** Memory = repository for the connections (and the rest, expectInStep). */
async function expectEdgesInStep(): Promise<void> {
  const stored = [...(await getRepository().canvasEdges.list())].sort((a, b) => (a.id < b.id ? -1 : 1));
  const mem = [...state().canvasEdges.values()].flatMap((m) => [...m.values()]).sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(mem).toEqual(stored);
  await expectInStep();
}

/** Three notes on „Allgemein“: a, b and c. */
async function threeNotes(): Promise<{ a: string; b: string; c: string }> {
  const a = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 0))!.cardId;
  const b = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 400, 0))!.cardId;
  const c = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 400))!.cardId;
  return { a, b, c };
}

describe('connections between cards (r13-z0 requirement 6, Z-E3 to Z-E5)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('connecting: ONE entry „Verbindung angelegt“ with the section canvasEdges; the pair once, either way round; never a card with itself', async () => {
    const { a, b } = await threeNotes();
    const before = (await getRepository().undo.all()).length;
    const made = await state().connectCards(a, b);
    expect(made).toEqual({ edgeId: canvasEdgeId(DEFAULT_CANVAS_ID, a, b), existing: false });
    expect(edgesOf()).toEqual([expect.objectContaining({ fromCardId: a, toCardId: b, ends: 'end' })]);
    expect(state().toast).toMatchObject({ text: 'Verbindung angelegt', canUndo: true });
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(before + 1);
    expect(log.at(-1)).toMatchObject({ label: 'Verbindung angelegt', canvasEdges: [{ id: made!.edgeId, before: null }] });
    // the pair is joined already (also the other way round): that connection, nothing written
    expect(await state().connectCards(b, a)).toEqual({ edgeId: made!.edgeId, existing: true });
    expect(await getRepository().undo.all()).toHaveLength(before + 1);
    expect(await state().connectCards(a, a)).toBeUndefined();
    expect(state().toast?.text).toMatch(/^Nicht verbunden: /);
    expect(await state().connectCards(a, 'missing')).toBeUndefined();
    await expectEdgesInStep();
  });

  it('undo takes the connection away, redo brings it – also after a reload from the log', async () => {
    const { a, b } = await threeNotes();
    const { edgeId } = (await state().connectCards(a, b))!;
    await state().undo();
    expect(edgesOf()).toEqual([]);
    await expectEdgesInStep();
    await state().redo();
    expect(edgesOf().map((e) => e.id)).toEqual([edgeId]);
    await reload();
    expect(edgesOf().map((e) => e.id)).toEqual([edgeId]);
    expect(state().undoTop?.label).toBe('Verbindung angelegt');
    await state().undo();
    expect(edgesOf()).toEqual([]);
    expect(await getRepository().canvasEdges.list()).toEqual([]);
    await expectEdgesInStep();
  });

  it('a pull onto free space: a new note there and its connection in ONE entry; undo takes note, card and connection, redo brings all', async () => {
    const { a } = await threeNotes();
    const made = (await state().connectToNewNote(a, 600, 200))!;
    expect(made.cardId).toBe(canvasCardId(DEFAULT_CANVAS_ID, 'note', made.documentId));
    expect(edgesOf()).toEqual([expect.objectContaining({ id: made.edgeId, fromCardId: a, toCardId: made.cardId })]);
    const entry = (await getRepository().undo.all()).at(-1)!;
    expect(entry.label).toBe('Notiz angelegt und verbunden');
    expect([entry.documents?.length, entry.canvasCards?.length, entry.canvasEdges?.length]).toEqual([1, 1, 1]);
    await state().undo();
    expect(edgesOf()).toEqual([]);
    expect(cardsOf().map((c) => c.id)).not.toContain(made.cardId);
    expect(await getRepository().documents.get(made.documentId)).toBeUndefined();
    await state().redo();
    expect(edgesOf().map((e) => e.id)).toEqual([made.edgeId]);
    expect(cardsOf().map((c) => c.id)).toContain(made.cardId);
    await expectEdgesInStep();
  });

  it('label, arrow heads, direction and colour: one entry each, undone in turn – also after a reload', async () => {
    const { a, b } = await threeNotes();
    const { edgeId } = (await state().connectCards(a, b))!;
    expect(await state().setEdgeLabel(edgeId, '  hängt\nab von  ')).toBe(true);
    expect(edgesOf()[0].label).toBe('hängt ab von');
    expect(await state().setEdgeLabel(edgeId, 'hängt ab von')).toBe(false); // nothing changes: no entry
    expect(await state().setEdgeEnds(edgeId, 'both')).toBe(true);
    expect(await state().reverseEdge(edgeId)).toBe(true);
    expect(await state().setEdgeColor(edgeId, 'green')).toBe(true);
    expect(edgesOf()[0]).toMatchObject({ id: edgeId, fromCardId: b, toCardId: a, ends: 'both', label: 'hängt ab von', colorKey: 'green' });
    const labels = (await getRepository().undo.all()).slice(-4).map((e) => e.label);
    expect(labels).toEqual(['Beschriftung geändert', 'Pfeilspitzen geändert', 'Richtung umgekehrt', 'Farbe der Verbindung geändert']);
    await reload();
    await state().undo(); // colour
    expect(edgesOf()[0].colorKey).toBeUndefined();
    await state().undo(); // direction
    expect([edgesOf()[0].fromCardId, edgesOf()[0].toCardId]).toEqual([a, b]);
    await state().undo(); // heads
    expect(edgesOf()[0].ends).toBe('end');
    await state().undo(); // label
    expect(edgesOf()[0].label).toBeUndefined();
    await expectEdgesInStep();
    // an empty label removes it
    await state().setEdgeLabel(edgeId, 'x');
    expect(await state().setEdgeLabel(edgeId, '   ')).toBe(true);
    expect(edgesOf()[0]).not.toHaveProperty('label');
    expect(state().toast?.text).toBe('Beschriftung entfernt');
  });

  it('removing a connection: no question, a toast with undo; undo brings it back', async () => {
    const { a, b, c } = await threeNotes();
    const ab = (await state().connectCards(a, b))!.edgeId;
    const ac = (await state().connectCards(a, c))!.edgeId;
    expect(await state().removeEdges([ab])).toBe(true);
    expect(state().toast).toMatchObject({ text: 'Verbindung gelöscht', canUndo: true });
    expect(edgesOf().map((e) => e.id)).toEqual([ac]);
    expect(await state().removeEdges(['missing'])).toBe(false);
    await state().undo();
    expect(edgesOf().map((e) => e.id).sort()).toEqual([ab, ac].sort());
    await expectEdgesInStep();
  });

  it('taking cards off the pinboard takes their connections in the SAME entry; undo brings both, redo takes both – also after a reload', async () => {
    const { a, b, c } = await threeNotes();
    const ab = (await state().connectCards(a, b))!.edgeId;
    const bc = (await state().connectCards(b, c))!.edgeId;
    const ac = (await state().connectCards(a, c))!.edgeId;
    expect(await state().removeCards([b])).toBe(true);
    expect(edgesOf().map((e) => e.id)).toEqual([ac]);
    const entry = (await getRepository().undo.all()).at(-1)!;
    expect(entry.canvasCards?.map((e) => e.id)).toEqual([b]);
    expect(entry.canvasEdges?.map((e) => e.id).sort()).toEqual([ab, bc].sort());
    await expectEdgesInStep();
    await reload();
    await state().undo();
    expect(cardsOf().map((x) => x.id)).toContain(b);
    expect(edgesOf().map((e) => e.id).sort()).toEqual([ab, ac, bc].sort());
    await state().redo();
    expect(cardsOf().map((x) => x.id)).not.toContain(b);
    expect(edgesOf().map((e) => e.id)).toEqual([ac]);
    await expectEdgesInStep();
    // several cards at once: one entry
    expect(await state().removeCards([a, c])).toBe(true);
    expect(edgesOf()).toEqual([]);
    expect((await getRepository().undo.all()).at(-1)?.canvasEdges?.map((e) => e.id)).toEqual([ac]);
  });

  it('deleting a pinboard takes its connections; undo brings pinboard, cards and connections back', async () => {
    const other = (await state().createCanvas('Projekt'))!;
    const x = (await state().createNoteOnCanvas(other, 0, 0))!.cardId;
    const y = (await state().createNoteOnCanvas(other, 400, 0))!.cardId;
    const xy = (await state().connectCards(x, y))!.edgeId;
    expect(await state().deleteCanvas(other)).toBe(true);
    expect(state().canvasEdges.has(other)).toBe(false);
    expect(await getRepository().canvasEdges.list()).toEqual([]);
    await state().undo();
    expect(edgesOf(other).map((e) => e.id)).toEqual([xy]);
    await expectEdgesInStep();
  });

  it('duplicating copies no connection (Z-E5); deleting a card’s document takes its card and connections in the SAME entry, undo brings both (R13-Z0-B7)', async () => {
    const { a, b, c } = await threeNotes();
    const ab = (await state().connectCards(a, b))!.edgeId;
    const ac = (await state().connectCards(a, c))!.edgeId;
    const copies = await state().duplicateCards([a, b]);
    expect(copies).toHaveLength(2);
    expect(edgesOf().map((e) => e.id).sort()).toEqual([ab, ac].sort());
    const docOfB = cardsOf().find((x) => x.id === b)!.refId;
    expect(await state().deleteDocument(docOfB)).toBe(true);
    expect(cardsOf().map((x) => x.id)).not.toContain(b);
    expect(edgesOf().map((e) => e.id)).toEqual([ac]); // never left behind unseen in the data
    const entry = (await getRepository().undo.all()).at(-1)!;
    expect([entry.documents?.length, entry.canvasCards?.map((e) => e.id), entry.canvasEdges?.map((e) => e.id)]).toEqual([1, [b], [ab]]);
    await expectEdgesInStep();
    await reload();
    await state().undo();
    expect(cardsOf().map((x) => x.id)).toContain(b);
    expect(edgesOf().map((e) => e.id).sort()).toEqual([ab, ac].sort());
    await expectEdgesInStep();
    await state().redo();
    expect(cardsOf().map((x) => x.id)).not.toContain(b);
    expect(edgesOf().map((e) => e.id)).toEqual([ac]);
    await expectEdgesInStep();
  });

  it('deleting an item takes its pinboard card and that card’s connections in the SAME entry; undo brings all, redo takes all (R13-Z0-B7)', async () => {
    const { a, b } = await threeNotes();
    const itemId = (await state().createItem({ title: 'Angebot schreiben', week: isoWeekOf(todayLocal(new Date(T0))), columnId: state().columns[0].id })).id;
    const itemCard = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, itemId, 0, 800))!.cardId;
    const ia = (await state().connectCards(itemCard, a))!.edgeId;
    const ab = (await state().connectCards(a, b))!.edgeId;
    await state().deleteItem(itemId);
    expect(cardsOf().map((x) => x.id)).not.toContain(itemCard);
    expect(edgesOf().map((e) => e.id)).toEqual([ab]);
    const entry = (await getRepository().undo.all()).at(-1)!;
    expect([entry.canvasCards?.map((e) => e.id), entry.canvasEdges?.map((e) => e.id)]).toEqual([[itemCard], [ia]]);
    await expectEdgesInStep();
    await state().undo();
    expect(state().items[itemId]).toBeDefined();
    expect(cardsOf().map((x) => x.id)).toContain(itemCard);
    expect(edgesOf().map((e) => e.id).sort()).toEqual([ab, ia].sort());
    await expectEdgesInStep();
    await state().redo();
    expect(edgesOf().map((e) => e.id)).toEqual([ab]);
    await expectEdgesInStep();
  });

  it('„Als Aufgabe anlegen …“ moves the note card’s connections to the item card in the same entry; undo puts them back', async () => {
    const note = (await state().createNoteFromText(DEFAULT_CANVAS_ID, 'Einkaufen gehen', 0, 0))!;
    const b = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 400, 0))!.cardId;
    const ab = (await state().connectCards(note.cardId, b))!.edgeId;
    const made = (await state().noteToItem(note.cardId, state().columns[0].id))!;
    expect(made).toBeDefined();
    const moved = edgesOf();
    expect(moved.map((e) => [e.fromCardId, e.toCardId])).toEqual([[made.cardId, b]]);
    expect(moved[0].id).toBe(canvasEdgeId(DEFAULT_CANVAS_ID, made.cardId, b));
    expect((await getRepository().undo.all()).at(-1)?.canvasEdges).toHaveLength(2);
    await expectEdgesInStep();
    await state().undo();
    expect(edgesOf().map((e) => e.id)).toEqual([ab]);
    await expectEdgesInStep();
  });
});
