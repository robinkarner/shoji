// Cards onto another pinboard (r14-pt, Auftrag runde14-1.0.2-teil-d Paket PT, E61, Abnahme (a)): what goes, where it lands, what
// happens to the connections, and that a copy or a move is ONE undo entry – the rules (core/canvas/transfer.ts) and the store action
// (canvasSlice transferCards) on the real repository.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasCardId, canvasEdgeId, DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import type { Rect } from '../../src/core/canvas/geometry';
import { freePlace, movePlan, TRANSFER_GAP, transferOrigin, transferSplit } from '../../src/core/canvas/transfer';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { ACTION_NAMES, transferAllThere, transferLabel, transferRowName, transferTitle, transferToast } from '../../src/core/domain/menuText';
import type { Asset, CanvasCard, CanvasEdge } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const OTHER = 'canvas-urlaub';

function card(kind: CanvasCard['kind'], refId: string, patch: Partial<CanvasCard> = {}): CanvasCard {
  const canvasId = patch.canvasId ?? DEFAULT_CANVAS_ID;
  return { id: canvasCardId(canvasId, kind, refId), canvasId, kind, refId, x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1, ...patch };
}

describe('the words (E61, menuText)', () => {
  it('rows, heading, entry and toast say the same thing', () => {
    expect([ACTION_NAMES.copyToCanvas, ACTION_NAMES.moveToCanvas, ACTION_NAMES.chooseAll]).toEqual(['Auf Pinnwand kopieren …', 'Auf Pinnwand verschieben …', 'Alle auswählen']);
    expect([transferTitle('copy'), transferTitle('move')]).toEqual(['Auf Pinnwand kopieren', 'Auf Pinnwand verschieben']);
    expect(transferRowName('move', 'Urlaub')).toBe('Auf „Urlaub“ verschieben');
    expect(transferLabel('move', 1, 'Urlaub')).toBe('Karte auf „Urlaub“ verschoben');
    expect(transferLabel('copy', 3, 'Urlaub')).toBe('3 Karten auf „Urlaub“ kopiert');
    expect(transferToast('move', 2, 0, 'Urlaub')).toBe('2 Karten auf „Urlaub“ verschoben');
    expect(transferToast('move', 2, 1, 'Urlaub')).toBe('2 Karten auf „Urlaub“ verschoben · 1 Karte liegt schon dort');
    expect(transferToast('copy', 1, 2, 'Urlaub')).toBe('Karte auf „Urlaub“ kopiert · 2 Karten liegen schon dort');
    expect([transferAllThere(1, 'Urlaub'), transferAllThere(2, 'Urlaub')]).toEqual(['Liegt schon auf „Urlaub“', 'Liegen schon auf „Urlaub“']);
  });
});

describe('transferSplit: which cards go', () => {
  const exists = () => true;

  it('from the bottom of the stack to its top; a card without its target never goes', () => {
    const low = card('note', 'n1', { z: 'a1' });
    const high = card('document', 'd1', { z: 'a5' });
    const lost = card('item', 'gone', { z: 'a3' });
    expect(transferSplit([high, lost, low], [], 'move', (_t, id) => id !== 'gone')).toEqual({ go: [low, high], existing: [] });
  });

  it('a target that lies there already is not laid there again – a copied note is a new note and always goes', () => {
    const note = card('note', 'n1', { z: 'a1' });
    const doc = card('document', 'd1', { z: 'a2' });
    const image = card('image', 'p1', { z: 'a3' });
    const there = [card('note', 'n1', { canvasId: OTHER }), card('document', 'd1', { canvasId: OTHER }), card('image', 'p1', { canvasId: OTHER })];
    expect(transferSplit([note, doc, image], there, 'move', exists)).toEqual({ go: [], existing: there });
    expect(transferSplit([note, doc, image], there, 'copy', exists)).toEqual({ go: [note], existing: [there[1], there[2]] });
    // a note card there shows the same document as a document card here: one target
    expect(transferSplit([card('document', 'n1')], [there[0]], 'move', exists).existing).toEqual([there[0]]);
  });
});

describe('where the cards land (transferOrigin, freePlace)', () => {
  const area = { width: 1000, height: 800 };

  it('the middle of the group in the middle of the remembered view, its corner on the grid', () => {
    const at = transferOrigin([{ x: 50, y: 50, width: 240, height: 100 }, { x: 400, y: 250, width: 240, height: 100 }], [], { x: 2000, y: 1000, zoom: 0.5 }, area);
    // the view's middle 2000 + 500 / 0.5 = 3000, 1000 + 400 / 0.5 = 1800; the group is 590 × 300: 2705 → 2704, 1650 → 1648
    expect(at).toEqual({ x: 2704, y: 1648 });
  });

  it('without a remembered view the middle of „Einpassen“; on an empty pinboard the middle of its first view', () => {
    const there: Rect[] = [{ x: 0, y: 0, width: 200, height: 100 }, { x: 1800, y: 0, width: 200, height: 100 }];
    const at = transferOrigin([{ x: 0, y: 0, width: 240, height: 100 }], there, undefined, area);
    expect(at).toEqual({ x: 880, y: 0 });
    expect(transferOrigin([{ x: 0, y: 0, width: 240, height: 100 }], [], undefined, area)).toEqual({ x: 384, y: 352 });
  });

  it('on free ground: the nearest place that keeps the gap to every card', () => {
    const taken: Rect[] = [{ x: 0, y: 0, width: 300, height: 1000 }];
    const size = { width: 240, height: 100 };
    const at = freePlace({ x: 80, y: 400 }, size, taken);
    // right of the card (from x 80: 244 to the gap) is nearer than left of it (344)
    expect(at.y).toBe(400);
    expect(at.x).toBeGreaterThanOrEqual(300 + TRANSFER_GAP);
    expect(at.x).toBeLessThan(300 + TRANSFER_GAP + 24);
    expect(at.x % 8).toBe(0);
    // free ground stays where it is wanted
    expect(freePlace({ x: 800, y: 400 }, size, taken)).toEqual({ x: 800, y: 400 });
    // enclosed on every side: the gap to all cards is kept
    const crowd: Rect[] = [];
    for (let x = -400; x <= 400; x += 200) for (let y = -400; y <= 400; y += 200) crowd.push({ x, y, width: 180, height: 180 });
    const out = freePlace({ x: 0, y: 0 }, size, crowd);
    for (const r of crowd) {
      const apart = out.x >= r.x + r.width + TRANSFER_GAP || out.x + size.width + TRANSFER_GAP <= r.x || out.y >= r.y + r.height + TRANSFER_GAP || out.y + size.height + TRANSFER_GAP <= r.y;
      expect(apart, JSON.stringify(r)).toBe(true);
    }
  });
});

describe('movePlan: the edits of a move', () => {
  const edge = (from: string, to: string, patch: Partial<CanvasEdge> = {}): CanvasEdge => ({ id: canvasEdgeId(DEFAULT_CANVAS_ID, from, to), canvasId: DEFAULT_CANVAS_ID, fromCardId: from, toCardId: to, ends: 'end', createdAt: 1, updatedAt: 1, ...patch });

  it('each card leaves here and stands there – arrangement, size, fold, shape and stack kept, above the cards there', () => {
    const a = card('note', 'a', { x: 100, y: 100, height: 160, z: 'a1', collapsed: true, shape: 'ellipse' });
    const b = card('item', 'b', { x: 404, y: 190, width: 222, z: 'a2' });
    const there = [card('note', 'x', { canvasId: OTHER, z: 'a7' })];
    const plan = movePlan({ go: [a, b], edges: [], canvasId: OTHER, there, thereEdges: [], point: { x: 800, y: 400 }, at: 50, maxWidth: () => 640 });
    const [na, nb] = [plan.cardEdits[1].after!, plan.cardEdits[3].after!];
    expect(plan.cardEdits.map((e) => [e.id, !!e.before, !!e.after])).toEqual([[a.id, true, false], [na.id, false, true], [b.id, true, false], [nb.id, false, true]]);
    expect(na).toMatchObject({ id: canvasCardId(OTHER, 'note', 'a'), canvasId: OTHER, refId: 'a', x: 800, y: 400, width: 240, height: 160, collapsed: true, shape: 'ellipse' });
    expect(nb).toMatchObject({ canvasId: OTHER, x: 1104, y: 490, width: 222 });
    expect('a7' < na.z && na.z < nb.z).toBe(true);
    expect(plan.ids).toEqual([na.id, nb.id]);
    // a card read wider than this version writes keeps its width
    expect(movePlan({ go: [card('note', 'w', { width: 1200 })], edges: [], canvasId: OTHER, there: [], thereEdges: [], point: { x: 0, y: 0 }, at: 50, maxWidth: () => 640 }).cardEdits[1].after).toMatchObject({ width: 1200 });
  });

  it('a connection between two moved cards goes with them, one to a card that stays goes away', () => {
    const a = card('note', 'a', { z: 'a1' });
    const b = card('note', 'b', { z: 'a2' });
    const c = card('note', 'c', { z: 'a3' });
    const d = card('note', 'd', { z: 'a4' });
    const inner = edge(b.id, a.id, { ends: 'both', label: 'danach', colorKey: 'green' });
    const outer = edge(a.id, c.id);
    const foreign = edge(c.id, d.id);
    const plan = movePlan({ go: [a, b], edges: [inner, outer, foreign], canvasId: OTHER, there: [], thereEdges: [], point: { x: 0, y: 0 }, at: 50, maxWidth: () => 640 });
    const na = canvasCardId(OTHER, 'note', 'a');
    const nb = canvasCardId(OTHER, 'note', 'b');
    expect(plan.edgeEdits).toEqual([
      { id: inner.id, before: inner, after: null },
      { id: canvasEdgeId(OTHER, na, nb), before: null, after: { ...inner, id: canvasEdgeId(OTHER, na, nb), canvasId: OTHER, fromCardId: nb, toCardId: na, createdAt: 50, updatedAt: 50 } },
      { id: outer.id, before: outer, after: null },
    ]);
  });

  it('a connection a sync left on the other pinboard without its cards is replaced, its row stays in the entry for undo', () => {
    const a = card('note', 'a', { z: 'a1' });
    const b = card('note', 'b', { z: 'a2' });
    const id = canvasEdgeId(OTHER, canvasCardId(OTHER, 'note', 'a'), canvasCardId(OTHER, 'note', 'b'));
    const left: CanvasEdge = { ...edge(canvasCardId(OTHER, 'note', 'a'), canvasCardId(OTHER, 'note', 'b')), id, canvasId: OTHER, updatedAt: 90 };
    const plan = movePlan({ go: [a, b], edges: [edge(a.id, b.id)], canvasId: OTHER, there: [], thereEdges: [left], point: { x: 0, y: 0 }, at: 50, maxWidth: () => 640 });
    expect(plan.edgeEdits[1]).toMatchObject({ id, before: left, after: { updatedAt: 91 } });
  });
});

// ── the store ──

let n = 0;
const state = () => useAppStore.getState();
const T0 = new Date(2026, 9, 23, 10, 0, 0).getTime();
const week = isoWeekOf(todayLocal(new Date(T0)));
const log = () => getRepository().undo.all();
const cardsOf = (canvasId: string) => [...(state().canvasCards.get(canvasId)?.values() ?? [])];
const edgesOf = (canvasId: string) => [...(state().canvasEdges.get(canvasId)?.values() ?? [])];
const cardOf = (id: string) => [...state().canvasCards.values()].map((m) => m.get(id)).find(Boolean);

async function startStore(repo: Repository): Promise<void> {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
}
const reload = () => startStore(getRepository());

/** Memory = repository: pinboards, cards and connections. */
async function expectInStep(): Promise<void> {
  const r = getRepository();
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  expect(state().canvases).toEqual(await r.canvas.list());
  expect([...state().canvasCards.values()].flatMap((m) => [...m.values()]).sort(byId)).toEqual([...(await r.canvas.cards())].sort(byId));
  expect([...state().canvasEdges.values()].flatMap((m) => [...m.values()]).sort(byId)).toEqual([...(await r.canvasEdges.list())].sort(byId));
}

const PICTURE: Asset = { id: 'sha256-1', kind: 'image', source: 'picker', mime: 'image/png', width: 320, height: 200, size: 100, createdAt: 1, updatedAt: 1 } as unknown as Asset;

/** A card of every kind on „Allgemein“: an element, a note, a document and an image; a second pinboard „Urlaub“. */
async function everyKind(): Promise<{ other: string; item: string; note: string; doc: string; image: string }> {
  useAppStore.setState({ assets: new Map([[PICTURE.id, PICTURE]]) });
  const s = state();
  const itemId = (await s.createItem({ title: 'Tickets buchen', columnId: s.columns[0].id, week })).id;
  const noteId = (await s.createDocument({ kind: 'note', markdown: 'Idee' }))!;
  const docId = (await s.createDocument({ kind: 'document', markdown: '# Plan' }))!;
  const item = (await s.placeItemOnCanvas(DEFAULT_CANVAS_ID, itemId, 0, 0))!.cardId;
  const note = (await s.placeDocumentOnCanvas(DEFAULT_CANVAS_ID, noteId, 400, 0))!.cardId;
  const doc = (await s.placeDocumentOnCanvas(DEFAULT_CANVAS_ID, docId, 0, 400))!.cardId;
  const [image] = await s.placeImages(DEFAULT_CANVAS_ID, [{ assetId: PICTURE.id, x: 400, y: 400 }]);
  const other = (await s.createCanvas('Urlaub'))!;
  return { other, item, note, doc, image };
}

describe('transferCards in the store: one action, one undo entry, one toast (E61, requirement 1)', () => {
  beforeEach(async () => {
    vi.setSystemTime(T0);
    await startStore(createRepository(createDb(`canvas-transfer-${n++}`)));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moving a choice with connections: cards and the connection between them go, the outer one falls away – ONE entry; undo and redo in one step, also after a reload', async () => {
    const k = await everyKind();
    await state().connectCards(k.item, k.note);
    const inner = edgesOf(DEFAULT_CANVAS_ID)[0];
    await state().setEdgeLabel(inner.id, 'davor');
    await state().connectCards(k.note, k.doc); // stays behind: k.doc does not move
    const cardsBefore = cardsOf(DEFAULT_CANVAS_ID);
    const edgesBefore = edgesOf(DEFAULT_CANVAS_ID);
    const before = (await log()).length;
    const opened: string[][] = [];
    const moved = await state().transferCards([k.item, k.note, k.image], k.other, 'move', { x: 800, y: 80 }, (ids) => ({ label: 'Öffnen', run: () => opened.push(ids) }));
    expect(moved.existing).toEqual([]);
    expect(moved.created).toHaveLength(3);
    expect(cardsOf(DEFAULT_CANVAS_ID).map((c) => c.id)).toEqual([k.doc]);
    expect(cardsOf(k.other).map((c) => [c.kind, c.x, c.y])).toEqual([
      ['item', 800, 80],
      ['note', 1200, 80],
      ['image', 1200, 480],
    ]);
    // the connection between two moved cards, with its label; the one to the document card is gone
    expect(edgesOf(DEFAULT_CANVAS_ID)).toEqual([]);
    expect(edgesOf(k.other)).toEqual([expect.objectContaining({ fromCardId: moved.created[0], toCardId: moved.created[1], label: 'davor', canvasId: k.other })]);
    const entries = await log();
    expect(entries).toHaveLength(before + 1);
    expect(entries.at(-1)).toMatchObject({ label: '3 Karten auf „Urlaub“ verschoben', patches: [] });
    expect(state().toast).toMatchObject({ text: '3 Karten auf „Urlaub“ verschoben', canUndo: true, action: { label: 'Öffnen' } });
    state().toast?.action?.run();
    expect(opened).toEqual([moved.created]);
    await expectInStep();

    const same = (a: { id: string }[]) => a.map((x) => ({ ...x, updatedAt: 0 })).sort((x, y) => (x.id < y.id ? -1 : 1));
    await state().undo();
    expect(same(cardsOf(DEFAULT_CANVAS_ID))).toEqual(same(cardsBefore));
    expect(same(edgesOf(DEFAULT_CANVAS_ID))).toEqual(same(edgesBefore));
    expect(cardsOf(k.other)).toEqual([]);
    expect(edgesOf(k.other)).toEqual([]);
    await expectInStep();

    await state().redo();
    expect(cardsOf(k.other).map((c) => c.id).sort()).toEqual([...moved.created].sort());
    expect(edgesOf(k.other)).toHaveLength(1);
    expect(edgesOf(DEFAULT_CANVAS_ID)).toEqual([]);
    await expectInStep();

    await reload();
    useAppStore.setState({ assets: new Map([[PICTURE.id, PICTURE]]) });
    expect(state().undoTop?.label).toBe('3 Karten auf „Urlaub“ verschoben');
    await state().undo();
    expect(same(cardsOf(DEFAULT_CANVAS_ID))).toEqual(same(cardsBefore));
    expect(same(edgesOf(DEFAULT_CANVAS_ID))).toEqual(same(edgesBefore));
    await expectInStep();
  });

  it.each(['item', 'note', 'doc', 'image'] as const)('a single card of every kind moves (%s): same target, the document or element itself untouched', async (which) => {
    const k = await everyKind();
    const source = cardOf(k[which])!;
    const before = (await log()).length;
    const moved = await state().transferCards([k[which]], k.other, 'move', { x: 0, y: 0 });
    expect(moved.created).toEqual([canvasCardId(k.other, source.kind, source.refId)]);
    expect(cardOf(k[which])).toBeUndefined();
    expect(cardOf(moved.created[0])).toMatchObject({ kind: source.kind, refId: source.refId, width: source.width, x: 0, y: 0 });
    expect(state().toast?.text).toBe('Karte auf „Urlaub“ verschoben');
    expect((await log()).length).toBe(before + 1);
    await expectInStep();
    await state().undo();
    expect(cardOf(k[which])).toMatchObject({ x: source.x, y: source.y, z: source.z });
    expect(cardsOf(k.other)).toEqual([]);
    await expectInStep();
  });

  it('copying every kind: the note becomes a new note with its text, the others a second card of their target; no connection goes along; ONE entry', async () => {
    const k = await everyKind();
    await state().connectCards(k.item, k.note);
    const ids = [k.item, k.note, k.doc, k.image];
    const before = (await log()).length;
    const edgesBefore = edgesOf(DEFAULT_CANVAS_ID);
    const copied = await state().transferCards(ids, k.other, 'copy', { x: 0, y: 0 });
    expect(copied.existing).toEqual([]);
    expect(cardsOf(k.other).map((c) => [c.kind, c.x, c.y])).toEqual([
      ['item', 0, 0],
      ['note', 400, 0],
      ['document', 0, 400],
      ['image', 400, 400],
    ]);
    const note = cardsOf(k.other).find((c) => c.kind === 'note')!;
    expect(note.refId).not.toBe(cardOf(k.note)!.refId);
    expect((await getRepository().documents.get(note.refId))?.markdown).toBe('Idee');
    expect(cardsOf(k.other).find((c) => c.kind === 'document')!.refId).toBe(cardOf(k.doc)!.refId);
    // the originals and their connection stay
    expect(ids.every((id) => !!cardOf(id))).toBe(true);
    expect(edgesOf(DEFAULT_CANVAS_ID)).toEqual(edgesBefore);
    expect(edgesOf(k.other)).toEqual([]);
    expect((await log()).length).toBe(before + 1);
    expect(state().toast).toMatchObject({ text: '4 Karten auf „Urlaub“ kopiert', canUndo: true });
    await expectInStep();
    await state().undo();
    expect(cardsOf(k.other)).toEqual([]);
    expect(await getRepository().documents.get(note.refId)).toBeUndefined();
    await expectInStep();
  });

  it('what lies there already is not laid there again: moving leaves it here, the toast says so; all there: nothing is written', async () => {
    const k = await everyKind();
    const docId = cardOf(k.doc)!.refId;
    const itemId = cardOf(k.item)!.refId;
    const known = (await state().placeDocumentOnCanvas(k.other, docId, 0, 0))!.cardId;
    await state().connectCards(k.doc, k.item);
    const before = (await log()).length;
    const moved = await state().transferCards([k.doc, k.item], k.other, 'move', { x: 600, y: 0 }, () => ({ label: 'Öffnen', run: () => undefined }));
    expect(moved).toEqual({ created: [canvasCardId(k.other, 'item', itemId)], existing: [known] });
    expect(cardOf(k.doc)).toBeDefined(); // it stays here
    expect(edgesOf(DEFAULT_CANVAS_ID)).toEqual([]); // the element left it
    expect(state().toast?.text).toBe('Karte auf „Urlaub“ verschoben · 1 Karte liegt schon dort');
    expect((await log()).length).toBe(before + 1);
    // only what lies there: the toast with „Öffnen“, no entry
    expect(await state().transferCards([k.doc], k.other, 'move', { x: 0, y: 0 }, () => ({ label: 'Öffnen', run: () => undefined }))).toEqual({ created: [], existing: [known] });
    expect(state().toast).toMatchObject({ text: 'Liegt schon auf „Urlaub“', canUndo: false, action: { label: 'Öffnen' } });
    expect(await state().transferCards([k.doc], k.other, 'copy', { x: 0, y: 0 })).toEqual({ created: [], existing: [known] });
    expect((await log()).length).toBe(before + 1);
    await expectInStep();
  });

  it('the pinboard the cards lie on, one that is gone and an unknown card change nothing', async () => {
    const k = await everyKind();
    const before = (await log()).length;
    expect(await state().transferCards([k.note], DEFAULT_CANVAS_ID, 'move', { x: 0, y: 0 })).toEqual({ created: [], existing: [] });
    expect(await state().transferCards([k.note], 'canvas-weg', 'copy', { x: 0, y: 0 })).toEqual({ created: [], existing: [] });
    expect(await state().transferCards(['weg'], k.other, 'move', { x: 0, y: 0 })).toEqual({ created: [], existing: [] });
    expect((await log()).length).toBe(before);
    expect(cardsOf(DEFAULT_CANVAS_ID)).toHaveLength(4);
  });
});
