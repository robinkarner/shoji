// Pinboard L3 – connecting with tasks and files (r12c/p17c): the core rows of „Als Aufgabe anlegen …“ (noteToItemPlan,
// noteTaskTitle), where a card laid from another view lands (placementOrigin), the cards per document (docCardCounts); and in the
// store: „Als Aufgabe anlegen …“ as ONE composed undo entry (existence patch of the item, sections documents, documentLinks,
// canvasCards) in one transaction – undo and redo, also after a reload, a failing write rolls back; „Auf Pinnwand legen …“ with
// its toasts (CARD_DUPLICATE: no second card, „Liegt schon auf …“ with „Anzeigen“).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CARD_SIZES } from '../../src/core/canvas/autoSize';
import { canvasCardId, DEFAULT_CANVAS_ID, docCardCounts } from '../../src/core/canvas/cardRules';
import { fitAll } from '../../src/core/canvas/geometry';
import { noteTaskTitle, noteToItemPlan } from '../../src/core/canvas/noteToItem';
import { placementOrigin, viewCentre } from '../../src/core/canvas/placement';
import { deserializeUndoPayload, serializeUndoPayload } from '../../src/core/store/undo';
import type { CanvasCard, Document, Item, UndoEntry } from '../../src/core/domain/types';
import { validateCanvasCard } from '../../src/core/domain/validate';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const T0 = new Date(2026, 9, 23, 10, 0, 0).getTime();

const note = (over: Partial<Document> = {}): Document => ({ id: 'n1', title: '', markdown: '# Einkauf\n- Milch\n- Brot', kind: 'note', colorKey: 'green', createdAt: 1, updatedAt: 5, ...over });
const card = (over: Partial<CanvasCard> = {}): CanvasCard => ({ id: `${DEFAULT_CANVAS_ID}~doc~n1`, canvasId: DEFAULT_CANVAS_ID, kind: 'note', refId: 'n1', x: 96, y: 208, width: 240, z: 'a3', collapsed: false, createdAt: 1, updatedAt: 2, ...over });
const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Einkauf', columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T0, updatedAt: T0, ...over });

describe('noteTaskTitle', () => {
  it('the own title, else the first non-empty line as plain text; whitespace collapsed; cut at max characters', () => {
    expect(noteTaskTitle({ title: '  Mein   Titel ', markdown: 'x' }, 120)).toBe('Mein Titel');
    expect(noteTaskTitle({ title: '', markdown: '\n\n## Einkauf  **heute**\n- Milch' }, 120)).toBe('Einkauf heute');
    expect(noteTaskTitle({ title: '', markdown: '- [ ] Arzt anrufen' }, 120)).toBe('Arzt anrufen');
    expect(noteTaskTitle({ title: '', markdown: 'äöü'.repeat(50) }, 10)).toBe('äöüäöüäöüä');
    expect(noteTaskTitle({ title: '', markdown: '' }, 120)).toBe('');
    expect(noteTaskTitle({ title: '', markdown: '   \n  ' }, 120)).toBe('');
  });
});

describe('noteToItemPlan (requirement 2)', () => {
  /** r14-pw (E28 (2)): the write limit of an item card comes in – here the limit of today. */
  const ITEM_MAX = CARD_SIZES.item.maxWidth;
  it('the note becomes a document titled like the task, text unchanged, linked; the item card takes the note card’s place, z and fold', () => {
    const plan = noteToItemPlan({ note: note(), noteCard: card({ collapsed: true }), otherCards: [], item: item(), linkSort: 0, at: T0, maxWidth: ITEM_MAX });
    expect(plan.document).toEqual({ ...note(), kind: 'document', title: 'Einkauf', updatedAt: T0 });
    expect(plan.documentEdit).toEqual({
      id: 'n1',
      before: { id: 'n1', title: '', kind: 'note', colorKey: 'green', createdAt: 1, updatedAt: 5 },
      after: { id: 'n1', title: 'Einkauf', kind: 'document', colorKey: 'green', createdAt: 1, updatedAt: T0 },
    });
    expect('markdown' in plan.documentEdit.after!).toBe(false);
    expect(plan.link).toEqual({ itemId: 'i1', documentId: 'n1', sort: 0 });
    expect(plan.itemCard).toEqual({ id: `${DEFAULT_CANVAS_ID}~item~i1`, canvasId: DEFAULT_CANVAS_ID, kind: 'item', refId: 'i1', x: 96, y: 208, width: 240, z: 'a3', collapsed: true, createdAt: T0, updatedAt: T0 });
    expect(plan.cardEdits).toEqual([
      { id: card().id, before: card({ collapsed: true }), after: null },
      { id: plan.itemCard.id, before: null, after: plan.itemCard },
    ]);
  });

  it('the item card’s width stays within the item card’s limits (the write limit, r14-pw E28); no fixed height', () => {
    const wide = noteToItemPlan({ note: note(), noteCard: card({ width: 640, height: 300 }), otherCards: [], item: item(), linkSort: 0, at: T0, maxWidth: ITEM_MAX });
    expect(wide.itemCard.width).toBe(CARD_SIZES.item.maxWidth);
    expect(wide.itemCard.height).toBeUndefined();
    const narrow = noteToItemPlan({ note: note(), noteCard: card({ width: 160 }), otherCards: [], item: item(), linkSort: 0, at: T0, maxWidth: ITEM_MAX });
    expect(narrow.itemCard.width).toBe(160);
    // every device reads wide cards: the note's 640 stays
    expect(noteToItemPlan({ note: note(), noteCard: card({ width: 640 }), otherCards: [], item: item(), linkSort: 0, at: T0, maxWidth: 4000 }).itemCard.width).toBe(640);
  });

  it('the note’s cards on other pinboards stay (same id) and become document cards in the same entry', () => {
    const other = card({ id: 'cv2~doc~n1', canvasId: 'cv2', updatedAt: T0 + 7 });
    const plan = noteToItemPlan({ note: note(), noteCard: card(), otherCards: [other], item: item(), linkSort: 0, at: T0, maxWidth: ITEM_MAX });
    expect(plan.cardEdits[2]).toEqual({ id: 'cv2~doc~n1', before: other, after: { ...other, kind: 'document', updatedAt: T0 + 8 } });
  });

  it('a revision older than the note’s own is never written (the document’s revision rises)', () => {
    const plan = noteToItemPlan({ note: note({ updatedAt: T0 + 50 }), noteCard: card(), otherCards: [], item: item(), linkSort: 0, at: T0, maxWidth: ITEM_MAX });
    expect(plan.document.updatedAt).toBe(T0 + 51);
  });
});

describe('placementOrigin (requirement 1: in the middle of the remembered view, else of „Einpassen“)', () => {
  const size = { width: 1200, height: 800 };
  it('centred in the remembered view, the top-left corner on the grid', () => {
    const cam = { x: 100, y: 40, zoom: 2 };
    expect(viewCentre(cam, size)).toEqual({ x: 400, y: 240 });
    // 400 − 360 / 2 = 220 and 240 − 120 / 2 = 180, each to the nearest 8 (a tie goes up)
    expect(placementOrigin('document', cam, [], size)).toEqual({ x: 224, y: 184 });
    const item = placementOrigin('item', cam, [], size);
    expect(item.x % 8).toBe(0);
    expect(item.y % 8).toBe(0);
  });

  it('without a remembered view: the middle of the fit over the cards; without cards the origin’s view at 100 %', () => {
    const rects = [{ x: 0, y: 0, width: 200, height: 100 }, { x: 1000, y: 600, width: 200, height: 100 }];
    const fit = fitAll(rects, size);
    const c = viewCentre(fit, size);
    expect(c).toEqual({ x: 600, y: 350 });
    expect(placementOrigin('note', undefined, rects, size)).toEqual({ x: 600 - 120, y: 352 - 24 });
    expect(placementOrigin('note', undefined, [], size)).toEqual({ x: 600 - 120, y: 400 - 24 });
  });
});

describe('docCardCounts (requirement 4)', () => {
  it('cards per document (notes and documents), items not counted', () => {
    const counts = docCardCounts([
      { kind: 'note', refId: 'a' },
      { kind: 'document', refId: 'a' },
      { kind: 'document', refId: 'b' },
      { kind: 'item', refId: 'a' },
    ]);
    expect([...counts]).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });
});

// ── store ──

let n = 0;
const state = () => useAppStore.getState();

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
const freshStore = () => startStore(createRepository(createDb(`canvas-connect-${n++}`)));
const reload = () => startStore(getRepository());
const cardsOf = (canvasId = DEFAULT_CANVAS_ID) => [...(state().canvasCards.get(canvasId)?.values() ?? [])];

/** Memory = repository for items, links, documents and cards. */
async function expectInStep(): Promise<void> {
  const r = getRepository();
  const stored = [...(await r.canvas.cards())].sort((a, b) => (a.id < b.id ? -1 : 1));
  const mem = [...state().canvasCards.values()].flatMap((m) => [...m.values()]).sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(mem).toEqual(stored);
  const items = Object.values(state().items).sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(items.map((i) => i.id)).toEqual((await r.allItems()).map((i) => i.id).sort());
  const links = [...state().docLinks.values()].flat().map((l) => `${l.itemId}|${l.documentId}`).sort();
  expect(links).toEqual((await r.documents.linksAll()).map((l) => `${l.itemId}|${l.documentId}`).sort());
  for (const [id, meta] of state().docIndex) {
    const doc = await r.documents.get(id);
    expect(doc?.kind, id).toBe(meta.kind);
    expect(doc?.title, id).toBe(meta.ownTitle);
  }
}

/** A note with text on the default pinboard: its document id and card id. */
async function noteWith(text: string, x = 96, y = 208) {
  const made = (await state().createNoteFromText(DEFAULT_CANVAS_ID, text, x, y))!;
  return made;
}

describe('noteToItem: „Als Aufgabe anlegen …“ as ONE composed undo entry (requirement 2, rough criterion (a))', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('creates the item in the current week, makes the note its document and replaces the card at the same place – one entry, one write', async () => {
    const { documentId, cardId } = await noteWith('Einkauf\n- Milch');
    const col = state().columns[1];
    const repo = getRepository();
    const spy = vi.spyOn(repo, 'applyChangeSet');
    const before = cardsOf().find((c) => c.id === cardId)!;
    const made = (await state().noteToItem(cardId, col.id))!;
    expect(made).toBeDefined();
    expect(spy).toHaveBeenCalledTimes(1);
    const [cs, entry] = spy.mock.calls[0] as [unknown, UndoEntry];
    expect(cs).toMatchObject({ items: [expect.objectContaining({ id: made.itemId })], documents: [expect.objectContaining({ id: documentId, kind: 'document' })], deleteCanvasCardIds: [cardId] });
    expect(entry.label).toBe('Als Aufgabe angelegt');
    expect(entry.patches).toHaveLength(1);
    expect(entry.patches[0]).toMatchObject({ itemId: made.itemId, before: { id: undefined } });
    expect(entry.documents).toHaveLength(1);
    expect(entry.documentLinks).toHaveLength(1);
    expect(entry.canvasCards).toHaveLength(2);
    spy.mockRestore();
    const it = state().items[made.itemId];
    expect(it).toMatchObject({ title: 'Einkauf', columnId: col.id, week: state().currentWeek });
    expect(state().docIndex.get(documentId)).toMatchObject({ kind: 'document', title: 'Einkauf', ownTitle: 'Einkauf' });
    expect((await repo.documents.get(documentId))?.markdown).toBe('Einkauf\n- Milch');
    expect(state().docLinks.get(made.itemId)?.map((l) => l.documentId)).toEqual([documentId]);
    expect(cardsOf().map((c) => c.id)).toEqual([made.cardId]);
    expect(cardsOf()[0]).toMatchObject({ kind: 'item', refId: made.itemId, x: before.x, y: before.y, z: before.z });
    expect(state().toast?.text).toBe(`Als Aufgabe angelegt · ${col.name}, KW 43`);
    expect(state().toast?.canUndo).toBe(true);
    await expectInStep();
  });

  it('ONE undo takes item, link and item card away and makes the note a note again with its card; redo does it all again', async () => {
    const { documentId, cardId } = await noteWith('Arzt anrufen');
    const col = state().columns[0];
    const made = (await state().noteToItem(cardId, col.id))!;
    await state().undo();
    expect(state().items[made.itemId]).toBeUndefined();
    expect(state().docLinks.get(made.itemId)).toBeUndefined();
    expect(state().docIndex.get(documentId)).toMatchObject({ kind: 'note', ownTitle: '' });
    expect(cardsOf().map((c) => c.id)).toEqual([cardId]);
    expect(cardsOf()[0].kind).toBe('note');
    await expectInStep();
    await state().redo();
    expect(state().items[made.itemId]).toMatchObject({ title: 'Arzt anrufen', columnId: col.id });
    expect(state().docLinks.get(made.itemId)?.map((l) => l.documentId)).toEqual([documentId]);
    expect(state().docIndex.get(documentId)?.kind).toBe('document');
    expect(cardsOf().map((c) => c.id)).toEqual([made.cardId]);
    await expectInStep();
  });

  it('after a reload the entry from the log does the same: undo, then redo', async () => {
    const { documentId, cardId } = await noteWith('Steuer');
    const made = (await state().noteToItem(cardId, state().columns[0].id))!;
    await reload();
    expect(state().undoTop).toMatchObject({ label: 'Als Aufgabe angelegt' });
    await state().undo();
    expect(state().items[made.itemId]).toBeUndefined();
    expect((await getRepository().allItems()).some((i) => i.id === made.itemId)).toBe(false);
    expect((await getRepository().documents.get(documentId))?.kind).toBe('note');
    expect(cardsOf().map((c) => c.id)).toEqual([cardId]);
    await expectInStep();
    await state().redo();
    expect(state().items[made.itemId]).toBeDefined();
    expect(cardsOf().map((c) => c.id)).toEqual([made.cardId]);
    await expectInStep();
    // and the next undo takes the note's creation back as before (the chain stays linear)
    await state().undo();
    await state().undo();
    expect(await getRepository().documents.get(documentId)).toBeUndefined();
    expect(cardsOf()).toEqual([]);
    await expectInStep();
  });

  it('the composed entry survives serialize → deserialize whole', async () => {
    const { cardId } = await noteWith('Packen');
    const repo = getRepository();
    const spy = vi.spyOn(repo, 'applyChangeSet');
    await state().noteToItem(cardId, state().columns[0].id);
    const entry = spy.mock.calls[0][1] as UndoEntry;
    spy.mockRestore();
    const back = deserializeUndoPayload(serializeUndoPayload(entry));
    expect(back.documents).toEqual(entry.documents);
    expect(back.documentLinks).toEqual(entry.documentLinks);
    expect(back.canvasCards).toEqual(entry.canvasCards);
    expect(back.patches[0].after).toEqual(entry.patches[0].after);
    expect(back.patches[0].before).toEqual({ id: null });
  });

  it('a failing write of the undo changes nothing: the task stays, the entry stays on the stack (one transaction)', async () => {
    const { cardId } = await noteWith('Fahrrad');
    const made = (await state().noteToItem(cardId, state().columns[0].id))!;
    const repo = getRepository();
    const spy = vi.spyOn(repo, 'applyChangeSet').mockRejectedValueOnce(new Error('IndexedDB voll'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await state().undo();
    expect(state().toast?.text).toBe('Rückgängig fehlgeschlagen');
    expect(state().items[made.itemId]).toBeDefined();
    expect(cardsOf().map((c) => c.id)).toEqual([made.cardId]);
    expect(state().canUndo).toBe(true);
    spy.mockRestore();
    warn.mockRestore();
    await expectInStep();
    await state().undo();
    expect(state().items[made.itemId]).toBeUndefined();
    await expectInStep();
  });

  it('the note’s card on another pinboard stays and shows a document; undo makes it a note card again', async () => {
    const cv2 = (await state().createCanvas('Projekt'))!;
    const { documentId, cardId } = await noteWith('Angebot schreiben');
    await state().placeDocumentOnCanvas(cv2, documentId, 0, 0);
    const other = canvasCardId(cv2, 'note', documentId);
    expect(cardsOf(cv2).map((c) => [c.id, c.kind])).toEqual([[other, 'note']]);
    await state().noteToItem(cardId, state().columns[0].id);
    expect(cardsOf(cv2).map((c) => [c.id, c.kind])).toEqual([[other, 'document']]);
    await state().undo();
    expect(cardsOf(cv2).map((c) => [c.id, c.kind])).toEqual([[other, 'note']]);
    await expectInStep();
  });

  it('an empty note, a document card or an unknown column write nothing (the toast says why)', async () => {
    const empty = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 0))!;
    expect(await state().noteToItem(empty.cardId, state().columns[0].id)).toBeUndefined();
    expect(state().toast?.text).toBe('Nicht angelegt: Die Notiz ist leer');
    const { cardId } = await noteWith('Text');
    expect(await state().noteToItem(cardId, 'keine-spalte')).toBeUndefined();
    expect(state().toast?.text).toMatch(/^Nicht angelegt: /);
    expect(state().undoTop?.label).toBe('Notiz angelegt'); // no entry of the refused actions
    expect(Object.values(state().items).some((i) => i.title === 'Text')).toBe(false);
    await expectInStep();
  });
});

describe('„Auf Pinnwand legen …“: the toasts of a placement from another view (requirement 1, rough criterion (b))', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('a new card: the notice’s toast with undo and the second action; the same target again: no second card (CARD_DUPLICATE)', async () => {
    const col = state().columns[0];
    const it = await state().createItem({ title: 'Zahnarzt', columnId: col.id, week: state().currentWeek });
    const run = vi.fn();
    const notice = { placed: 'Auf „Allgemein“ gelegt', existing: 'Liegt schon auf „Allgemein“', action: { label: 'Anzeigen', run } };
    const first = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, it.id, 400, 300, notice))!;
    expect(first).toEqual({ cardId: canvasCardId(DEFAULT_CANVAS_ID, 'item', it.id), existing: false });
    expect(state().toast).toMatchObject({ text: 'Auf „Allgemein“ gelegt', canUndo: true, action: { label: 'Anzeigen' } });
    const count = cardsOf().length;
    const second = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, it.id, 0, 0, notice))!;
    expect(second).toEqual({ cardId: first.cardId, existing: true });
    expect(cardsOf()).toHaveLength(count);
    expect(state().toast).toMatchObject({ text: 'Liegt schon auf „Allgemein“', canUndo: false, action: { label: 'Anzeigen' } });
    // the validator names the same refusal
    const dup = { ...cardsOf().find((c) => c.id === first.cardId)!, id: 'x' };
    expect(validateCanvasCard(dup, { canvasIds: new Set([DEFAULT_CANVAS_ID]), canvasCards: cardsOf() }).map((e) => e.code)).toContain('CARD_DUPLICATE');
    // undo of the placement takes the card off, the item stays
    await state().undo();
    expect(cardsOf().some((c) => c.id === first.cardId)).toBe(false);
    expect(state().items[it.id]).toBeDefined();
  });

  it('a document of the library: its card kind follows the document', async () => {
    const id = (await state().createDocument({ kind: 'document', title: 'Plan', markdown: '# Plan' }))!;
    const placed = (await state().placeDocumentOnCanvas(DEFAULT_CANVAS_ID, id, 0, 0))!;
    expect(placed.cardId).toBe(canvasCardId(DEFAULT_CANVAS_ID, 'document', id));
    expect(cardsOf().find((c) => c.id === placed.cardId)?.kind).toBe('document');
  });
});
