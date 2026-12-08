// Pinboard core, the rest of r12c/p17a requirement 3: aligning a dragged card (snapping.ts – property: idempotent), the stacking
// order (zOrder.ts), the size rules and semantic zoom (autoSize.ts), and the edits of the card actions (cardRules.ts: move with z
// in the same edit, size, collapse, remove, place without duplicates, paste and duplicate positions, orphans). Property tests
// with fast-check, a fixed seed per property; fixed cases for the edges.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CARD_MAX_HEIGHT,
  CARD_SIZES,
  cardDetail,
  cardHeight,
  clampCardHeight,
  clampCardWidth,
  COLLAPSED_HEIGHT,
  DOCUMENT_PREVIEW_MAX,
  estimateContentHeight,
  estimateRowsHeight,
  type RowMetrics,
} from '../../src/core/canvas/autoSize';
import {
  arrangedAt,
  canvasCardId,
  cardOfTarget,
  collapseEdits,
  copiedCard,
  DUPLICATE_OFFSET,
  moveCardsEdits,
  newCard,
  orphanCardsOf,
  placeCard,
  removeCardsEdits,
  resizeCardEdit,
  restackEdits,
  snapToGrid,
} from '../../src/core/canvas/cardRules';
import type { Rect } from '../../src/core/canvas/geometry';
import { SNAP_DISTANCE_PX, SNAP_GAP, snapPosition } from '../../src/core/canvas/snapping';
import { bottomZ, byZ, isZKey, restackKeys, topKeys, topZ } from '../../src/core/canvas/zOrder';
import type { PreviewRow } from '../../src/core/domain/markdownPreview';
import type { CanvasCard, CanvasCardKind } from '../../src/core/domain/types';
import { validateCanvasCard } from '../../src/core/domain/validate';

const RUNS = 400;
const SEED = 20261023;
const opts = (n = RUNS) => ({ numRuns: n, seed: SEED });

const card = (refId: string, over: Partial<CanvasCard> = {}): CanvasCard => {
  const c: CanvasCard = { id: '', canvasId: 'cv', kind: 'note', refId, x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1, ...over };
  return { ...c, id: canvasCardId(c.canvasId, c.kind, c.refId) };
};

describe('snapping: edges of other cards within 6 px, 16-px gaps, Alt off; else the grid (requirement 3)', () => {
  const rect = (x: number, y: number, width = 240, height = 120): Rect => ({ x, y, width, height });
  const whole = fc.integer({ min: -4000, max: 4000 });
  const other = fc.record({ x: whole, y: whole, width: fc.integer({ min: 40, max: 960 }), height: fc.integer({ min: 32, max: 800 }) });
  const moving = fc.record({
    x: fc.double({ min: -4000, max: 4000, noNaN: true }),
    y: fc.double({ min: -4000, max: 4000, noNaN: true }),
    width: fc.integer({ min: 160, max: 960 }),
    height: fc.double({ min: 32, max: 800, noNaN: true }),
  });
  const zoom = fc.double({ min: 0.25, max: 4, noNaN: true });

  it('property: snapping is idempotent – a position it returns comes back unchanged, with the same guides', () => {
    fc.assert(
      fc.property(moving, fc.array(other, { maxLength: 12 }), zoom, fc.boolean(), (m, others, z, alt) => {
        const first = snapPosition(m, others, z, alt);
        const again = snapPosition({ ...m, x: first.x, y: first.y }, others, z, alt);
        expect(again).toEqual(first);
      }),
      opts(),
    );
  });

  it('property: the result is whole; caught = near the raw position or near its grid point; else on the grid, at most 4 away', () => {
    fc.assert(
      fc.property(moving, fc.array(other, { maxLength: 12 }), zoom, (m, others, z) => {
        const s = snapPosition(m, others, z);
        const reach = SNAP_DISTANCE_PX / z;
        for (const [at, raw, caught] of [
          [s.x, m.x, s.caughtX],
          [s.y, m.y, s.caughtY],
        ] as const) {
          expect(Number.isInteger(at)).toBe(true);
          if (caught) expect(Math.min(Math.abs(at - raw), Math.abs(at - snapToGrid(raw)))).toBeLessThanOrEqual(reach + 1e-9);
          else {
            expect(at % 8 === 0).toBe(true);
            expect(Math.abs(at - raw)).toBeLessThanOrEqual(4);
          }
        }
        if (!s.caughtX && !s.caughtY) expect(s.guides).toEqual([]);
      }),
      opts(),
    );
  });

  it('edges in line and meeting edges catch within 6 screen px, with a guide on the shared edge', () => {
    const neighbour = rect(100, 400, 220, 100); // an item card: its right edge 320 lies off the grid
    const left = snapPosition(rect(105.5, 0), [neighbour], 1);
    expect(left).toMatchObject({ x: 100, caughtX: true, caughtY: false, y: 0 });
    expect(left.guides).toEqual([{ axis: 'x', at: 100, from: 0, to: 500, kind: 'edge' }]);
    // right edges in line: 320 − 240 = 80
    expect(snapPosition(rect(84, 0), [neighbour], 1)).toMatchObject({ x: 80, caughtX: true });
    expect(snapPosition(rect(84, 0), [neighbour], 1).guides[0]).toMatchObject({ axis: 'x', at: 320 });
    // the moving card's left edge meets the neighbour's right edge
    expect(snapPosition(rect(325, 0), [neighbour], 1)).toMatchObject({ x: 320, caughtX: true });
    // top edges in line on the y axis
    expect(snapPosition(rect(2000, 397), [neighbour], 1)).toMatchObject({ y: 400, caughtY: true, x: 2000 });
  });

  it('the reach is 6 px on the screen: twice as far in the world at 50 %, half at 200 %', () => {
    const neighbour = rect(1000, 0, 240, 120);
    // 1011 is 11 world units from 1000: caught at zoom 0.5 (reach 12), not at zoom 1
    expect(snapPosition(rect(1011, 4000), [neighbour], 0.5)).toMatchObject({ x: 1000, caughtX: true });
    expect(snapPosition(rect(1011, 4000), [neighbour], 1)).toMatchObject({ x: 1008, caughtX: false });
    // 1003.5 is 3.5 away: caught at zoom 1, not at zoom 2 (reach 3) – there the grid (1000) catches it again
    expect(snapPosition(rect(1003.5, 4000), [neighbour], 1)).toMatchObject({ x: 1000, caughtX: true });
    expect(snapPosition(rect(1013, 4000), [neighbour], 2)).toMatchObject({ x: 1016, caughtX: false });
  });

  it('a 16-px gap next to a neighbour catches, with a guide in the middle of the gap', () => {
    const neighbour = rect(0, 0, 240, 120);
    const s = snapPosition(rect(240 + SNAP_GAP - 3, 0), [neighbour], 1);
    expect(s).toMatchObject({ x: 256, caughtX: true });
    expect(s.guides).toContainEqual({ axis: 'x', at: 248, from: 0, to: 120, kind: 'gap' });
    // below a neighbour: top = bottom + 16
    expect(snapPosition(rect(600, 134), [neighbour], 1)).toMatchObject({ y: 136, caughtY: true });
  });

  it('Alt (disabled) catches nothing: the grid only, no guides; no other cards: the grid', () => {
    const neighbour = rect(100, 0, 240, 120);
    expect(snapPosition(rect(102, 1), [neighbour], 1, true)).toEqual({ x: 104, y: 0, caughtX: false, caughtY: false, guides: [] });
    expect(snapPosition(rect(13, -13), [], 1)).toEqual({ x: 16, y: -16, caughtX: false, caughtY: false, guides: [] });
  });

  it('two candidates at the same distance: the smaller one; a nearer one wins', () => {
    const a = rect(100, 0, 240, 120);
    const b = rect(104, 900, 240, 120);
    expect(snapPosition(rect(102, 4000), [a, b], 1).x).toBe(100);
    expect(snapPosition(rect(103, 4000), [a, b], 1).x).toBe(104);
  });
});

describe('zOrder: fractional keys, front and back, broken keys heal (requirement 3)', () => {
  const stack = (...zs: string[]) => zs.map((z, i) => card(`n${i}`, { z }));
  const order = (cards: CanvasCard[], keys: Map<string, string>) => cards.map((c) => ({ ...c, z: keys.get(c.id) ?? c.z })).sort(byZ).map((c) => c.refId);

  it('front keeps the order of the moved cards above the rest; back below; none when they lie there already', () => {
    const cards = stack('a0', 'a1', 'a2', 'a3');
    const front = restackKeys(cards, [cards[0].id, cards[2].id], true);
    expect([...front.keys()]).toEqual([cards[0].id, cards[2].id]);
    expect(order(cards, front)).toEqual(['n1', 'n3', 'n0', 'n2']);
    const back = restackKeys(cards, [cards[3].id, cards[1].id], false);
    expect(order(cards, back)).toEqual(['n1', 'n3', 'n0', 'n2']);
    expect(restackKeys(cards, [cards[2].id, cards[3].id], true).size).toBe(0); // on top already, in order
    expect(restackKeys(cards, [cards[0].id], false).size).toBe(0);
    expect(restackKeys(cards, ['unknown'], true).size).toBe(0);
  });

  it('property: after „nach vorn“ the painting order is the rest in its order, then the moved cards in theirs', () => {
    const keys = fc.uniqueArray(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 12 });
    fc.assert(
      fc.property(keys, fc.array(fc.nat(), { maxLength: 6 }), fc.boolean(), (ns, picks, front) => {
        const sortedKeys = topKeys([], ns.length);
        const cards = ns.map((n, i) => card(`n${String(n).padStart(4, '0')}`, { z: sortedKeys[i] }));
        const ids = picks.map((p) => cards[p % cards.length].id);
        const map = restackKeys(cards, ids, front);
        const before = [...cards].sort(byZ).map((c) => c.id);
        const moved = before.filter((id) => ids.includes(id));
        const rest = before.filter((id) => !ids.includes(id));
        const after = cards.map((c) => ({ ...c, z: map.get(c.id) ?? c.z })).sort(byZ).map((c) => c.id);
        expect(after).toEqual(front ? [...rest, ...moved] : [...moved, ...rest]);
        for (const z of map.values()) expect(isZKey(z)).toBe(true);
      }),
      opts(),
    );
  });

  it('a broken key (an import) renumbers the pinboard in its order, the moved cards on top', () => {
    const cards = stack('a0', 'kaputt!', 'a2');
    expect(isZKey('kaputt!')).toBe(false);
    expect(isZKey('a0')).toBe(true);
    const keys = restackKeys(cards, [cards[0].id], true);
    expect(keys.size).toBe(3);
    expect(order(cards, keys)).toEqual(['n2', 'n1', 'n0']);
    for (const z of keys.values()) expect(isZKey(z)).toBe(true);
  });

  it('topZ above, bottomZ below every valid key; topKeys ascending above all; ties paint by id', () => {
    const cards = stack('a1', 'a5', 'a3');
    expect(topZ(cards) > 'a5').toBe(true);
    expect(bottomZ(cards) < 'a1').toBe(true);
    const keys = topKeys(cards, 3);
    expect(keys).toEqual([...keys].sort());
    expect(keys[0] > 'a5').toBe(true);
    expect(topKeys(cards, 0)).toEqual([]);
    expect(topZ([])).toBe('a0');
    expect(byZ({ id: 'b', z: 'a0' }, { id: 'a', z: 'a0' })).toBe(1);
  });
});

describe('autoSize: width by the user, height from the content, semantic zoom (requirement 3)', () => {
  it('semantic zoom: below 40 % title, 40–90 % preview, from 90 % full', () => {
    expect([0.25, 0.39, 0.4, 0.89, 0.9, 4, Number.NaN].map(cardDetail)).toEqual(['title', 'title', 'preview', 'preview', 'full', 'full', 'title']);
  });

  it('a width on the grid within the kind’s limits; a fixed height whole within its limits', () => {
    // r14-pw (E28 (2)): the most comes in (the write limit) – here the kind's limit of today
    const most = (kind: CanvasCardKind) => CARD_SIZES[kind].maxWidth;
    expect(clampCardWidth('note', 251, most('note'))).toBe(248);
    expect(clampCardWidth('note', 100, most('note'))).toBe(160);
    expect(clampCardWidth('note', 9999, most('note'))).toBe(640);
    expect(clampCardWidth('note', 9999, 4000), 'the read limit when every device reads it').toBe(4000);
    expect(clampCardWidth('document', Number.NaN, most('document'))).toBe(CARD_SIZES.document.width);
    expect(clampCardWidth('item', 221, most('item'))).toBe(224);
    expect(clampCardHeight('note', 10)).toBe(48);
    expect(clampCardHeight('document', 300.6)).toBe(301);
    expect(clampCardHeight('item', 1e9)).toBe(CARD_MAX_HEIGHT);
    expect(clampCardHeight('item', Number.NaN)).toBe(60);
  });

  it('property: the estimate grows with the text and shrinks with the width; one line for an empty note', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.string({ minLength: 1, maxLength: 200 }), fc.integer({ min: 160, max: 640 }), (text, more, width) => {
        expect(estimateContentHeight(text + more, width)).toBeGreaterThanOrEqual(estimateContentHeight(text, width));
        expect(estimateContentHeight(text, width + 80)).toBeLessThanOrEqual(estimateContentHeight(text, width));
      }),
      opts(200),
    );
    expect(estimateContentHeight('', 240)).toBe(44);
    expect(estimateContentHeight('a\nb\nc', 240)).toBe(84);
  });

  describe('FS10-PINNWAND-B4: a note estimated from its preview rows as the reader lays them out', () => {
    // a counter like the canvas: 6 px per character, 7 for a heading; the widths it was asked for
    const asked: { text: string; width: number; heading: boolean }[] = [];
    const metrics: RowMetrics = {
      lines: (text, width, heading) => {
        asked.push({ text, width, heading });
        return Math.max(1, Math.ceil((Array.from(text).length * (heading ? 7 : 6)) / width));
      },
      markWidth: 16,
      indent: 12,
      listGap: 4,
      blockGap: 10,
    };
    const row = (mark: PreviewRow['mark'], text: string, depth: PreviewRow['depth'] = 0): PreviewRow => ({ mark, text, depth });

    it('one paragraph: its lines counted at the inner width (no character width of its own) – 30 characters on one line', () => {
      asked.length = 0;
      // „Zitat: „Weniger, aber besser.““: 30 characters, 180 px on 216 – one line (the old estimate of 29 per line made two)
      expect(estimateRowsHeight([row('text', 'Zitat: „Weniger, aber besser.“')], 240, metrics)).toBe(24 + 20);
      expect(asked).toEqual([{ text: 'Zitat: „Weniger, aber besser.“', width: 216, heading: false }]);
      expect(estimateRowsHeight([row('text', 'x'.repeat(37))], 240, metrics)).toBe(24 + 40);
      // no rows: one line („Leere Notiz“)
      expect(estimateRowsHeight([], 240, metrics)).toBe(44);
    });

    it('a list: each item after its mark field and indent, 4 between items; 10 where a paragraph meets a list or a table', () => {
      asked.length = 0;
      expect(estimateRowsHeight([row('open', 'Fahrrad zur Werkstatt'), row('done', 'Reifen prüfen', 1)], 240, metrics)).toBe(24 + 20 + 4 + 20);
      expect(asked.map((a) => a.width)).toEqual([216 - 16, 216 - 16 - 12]);
      expect(estimateRowsHeight([row('heading', 'Einkauf'), row('bullet', 'Milch'), row('bullet', 'Brot'), row('text', 'Danach')], 240, metrics)).toBe(24 + 20 + 10 + 20 + 4 + 20 + 10 + 20);
      expect(asked.some((a) => a.heading && a.text === 'Einkauf')).toBe(true);
      // a table row takes one line; two paragraphs in a row: no gap (the preview cannot tell lines of one paragraph from two)
      expect(estimateRowsHeight([row('table', 'a · b'), row('text', 'eins'), row('text', 'zwei')], 240, metrics)).toBe(24 + 20 + 10 + 20 + 20);
    });

    it('property: never below one line per row, grows with a row, shrinks with the width', () => {
      const marks: PreviewRow['mark'][] = ['text', 'heading', 'bullet', 'number', 'open', 'done', 'table'];
      const rowArb = fc.record({ mark: fc.constantFrom(...marks), text: fc.string({ maxLength: 160 }), depth: fc.constantFrom<PreviewRow['depth']>(0, 1, 2) });
      fc.assert(
        fc.property(fc.array(rowArb, { maxLength: 8 }), rowArb, fc.integer({ min: 160, max: 560 }), (rows, more, width) => {
          const h = estimateRowsHeight(rows, width, metrics);
          expect(h).toBeGreaterThanOrEqual(24 + 20 * Math.max(1, rows.length));
          // (no rows already take the one line of „Leere Notiz“)
          if (rows.length) expect(estimateRowsHeight([...rows, more], width, metrics)).toBeGreaterThan(h);
          else expect(estimateRowsHeight([more], width, metrics)).toBeGreaterThanOrEqual(h);
          expect(estimateRowsHeight(rows, width + 80, metrics)).toBeLessThanOrEqual(h);
        }),
        opts(200),
      );
    });
  });

  it('the height on the pinboard: collapsed = title row (32 / 44), fixed when set, else the content, at least the least height; a document preview up to 480', () => {
    const note = card('n', { kind: 'note' });
    expect(cardHeight({ ...note, collapsed: true }, 500, { density: 'compact' })).toBe(COLLAPSED_HEIGHT.compact);
    expect(cardHeight({ ...note, collapsed: true }, 500, { density: 'comfortable' })).toBe(44);
    expect(cardHeight({ ...note, height: 300 }, 50, { density: 'compact' })).toBe(300);
    // r12fs/fs10: a note's least height 48 (one line and its padding)
    expect(cardHeight(note, 40, { density: 'compact' })).toBe(48);
    expect(cardHeight(note, 50, { density: 'compact' })).toBe(50);
    expect(cardHeight(note, 200.2, { density: 'compact' })).toBe(201);
    const doc = { kind: 'document' as const, collapsed: false };
    expect(cardHeight(doc, 2000, { density: 'compact' })).toBe(DOCUMENT_PREVIEW_MAX);
    expect(cardHeight(doc, 2000, { density: 'compact', full: true })).toBe(2000);
    expect(cardHeight({ kind: 'item', collapsed: false }, Number.NaN, { density: 'compact' })).toBe(60);
  });
});

describe('cardRules: the edits of the card actions (requirement 3 and 4)', () => {
  const at = 99;
  const board = () => [card('a', { x: 0, y: 0, z: 'a0' }), card('b', { x: 300, y: 0, z: 'a1' }), card('c', { kind: 'document', x: 0, y: 300, width: 360, z: 'a2' })];

  it('moving: whole numbers, the arrangement kept, and to the front in the SAME edits; a zero move gives nothing', () => {
    const cards = board();
    const edits = moveCardsEdits(cards, [cards[0].id, cards[1].id], { x: 16.4, y: -7.6 }, at);
    expect(edits.map((e) => [e.id, e.after?.x, e.after?.y])).toEqual([
      [cards[0].id, 16, -8],
      [cards[1].id, 316, -8],
    ]);
    for (const e of edits) {
      expect(e.before).toEqual(cards.find((c) => c.id === e.id));
      expect(e.after!.z > 'a2').toBe(true);
      expect(e.after!.updatedAt).toBe(at);
    }
    expect(edits[0].after!.z < edits[1].after!.z).toBe(true); // their order kept
    expect(moveCardsEdits(cards, [cards[0].id], { x: 0.3, y: -0.4 }, at)).toEqual([]); // a click: neither place nor z
    expect(moveCardsEdits(cards, ['unknown'], { x: 8, y: 8 }, at)).toEqual([]);
    // the top card moved: only its place changes, its z stays
    expect(moveCardsEdits(cards, [cards[2].id], { x: 8, y: 0 }, at)).toEqual([{ id: cards[2].id, before: cards[2], after: { ...cards[2], x: 8, updatedAt: at } }]);
  });

  it('r13-pw1 (PW1-E2): a new note of a marquee keeps its corner off the grid and takes its width and a fixed height; without a size the grid and the default width', () => {
    const cards = board();
    const drawn = newCard({ canvasId: 'cv', kind: 'note', refId: 'n1', x: 101, y: 43, at, others: cards, size: { width: 300, height: 200 } });
    expect(drawn).toMatchObject({ id: canvasCardId('cv', 'note', 'n1'), x: 101, y: 43, width: 300, height: 200, collapsed: false, createdAt: at, updatedAt: at });
    expect(drawn.z > 'a2').toBe(true);
    expect(validateCanvasCard(drawn, { canvasIds: new Set(['cv']) })).toEqual([]);
    const plain = newCard({ canvasId: 'cv', kind: 'note', refId: 'n2', x: 101, y: 43, at, others: cards });
    expect(plain).toMatchObject({ x: 104, y: 40, width: CARD_SIZES.note.width });
    expect(plain.height).toBeUndefined();
  });

  it('„nach vorn“/„nach hinten“ change z only; none when there already', () => {
    const cards = board();
    const front = restackEdits(cards, [cards[0].id], true, at);
    expect(front).toHaveLength(1);
    expect(front[0].after).toEqual({ ...cards[0], z: front[0].after!.z, updatedAt: at });
    expect(restackEdits(cards, [cards[2].id], true, at)).toEqual([]);
    expect(restackEdits(cards, [cards[0].id], false, at)).toEqual([]);
    expect(restackEdits(cards, [cards[2].id], false, at)[0].after!.z < 'a0').toBe(true);
  });

  it('size: width on the grid within the limits, a fixed height clamped, null = from the content again; unchanged = none', () => {
    const c = card('a', { height: 200 });
    const NOTE = CARD_SIZES.note.maxWidth;
    expect(resizeCardEdit(c, { width: 333 }, at, NOTE)?.after).toMatchObject({ width: 336, height: 200 });
    expect(resizeCardEdit(c, { height: 20 }, at, NOTE)?.after?.height).toBe(48);
    const auto = resizeCardEdit(c, { height: null }, at, NOTE)!.after!;
    expect('height' in auto).toBe(false);
    expect(resizeCardEdit(c, { width: 240, height: 200 }, at, NOTE)).toBeUndefined();
    expect(resizeCardEdit(card('x'), { height: null }, at, NOTE)).toBeUndefined();
  });

  it('collapse only the cards that change; remove takes them off (after null)', () => {
    const cards = [card('a'), card('b', { collapsed: true })];
    expect(collapseEdits(cards, [cards[0].id, cards[1].id], true, at).map((e) => e.id)).toEqual([cards[0].id]);
    expect(removeCardsEdits(cards, [cards[1].id, 'unknown'])).toEqual([{ id: cards[1].id, before: cards[1], after: null }]);
  });

  it('placing: a new card above the others, or the card that shows the target already (a note and a document of one id are one target)', () => {
    const cards = board();
    const placed = placeCard(cards, { canvasId: 'cv', kind: 'item', refId: 'i1', x: 13, y: 13, at });
    expect(placed.card).toMatchObject({ id: 'cv~item~i1', x: 16, y: 16, width: 220 });
    expect(placed.card!.z > 'a2').toBe(true);
    expect(placeCard(cards, { canvasId: 'cv', kind: 'document', refId: 'a', x: 0, y: 0, at }).existing).toBe(cards[0]);
    expect(cardOfTarget(cards, 'item', 'a')).toBeUndefined();
  });

  it('paste and duplicate: the arrangement at the point (on the grid), the source’s width, height and collapsed state', () => {
    expect(arrangedAt([{ x: 100, y: 50 }, { x: 340, y: 10 }], { x: 13, y: 21 })).toEqual([
      { x: 16, y: 64 },
      { x: 256, y: 24 },
    ]);
    expect(arrangedAt([], { x: 0, y: 0 })).toEqual([]);
    const item = card('i', { kind: 'item', width: 220, height: 80, collapsed: true });
    const kinds: CanvasCardKind[] = ['item', 'document'];
    const [asItem, asDocument] = kinds.map((kind) => copiedCard(item, { canvasId: 'cv2', kind, refId: 'r', x: 8 + DUPLICATE_OFFSET, y: 8, z: 'b0', at, maxWidth: CARD_SIZES[kind].maxWidth }));
    expect(asItem).toEqual({ id: 'cv2~item~r', canvasId: 'cv2', kind: 'item', refId: 'r', x: 24, y: 8, width: 220, height: 80, z: 'b0', collapsed: true, createdAt: at, updatedAt: at });
    expect(asDocument).toMatchObject({ id: 'cv2~doc~r', width: 240, height: 120 }); // a width and height the document allows
  });

  it('orphans: cards whose target is gone', () => {
    const cards = [card('a'), card('i', { kind: 'item', width: 220 }), card('gone')];
    expect(orphanCardsOf(cards, (target, refId) => (target === 'item' ? refId === 'i' : refId === 'a')).map((c) => c.refId)).toEqual(['gone']);
  });
});
