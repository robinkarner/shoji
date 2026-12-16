// r12fs/fs10 requirements 4 and 5 (analysis vorschau-pinnwand.md (b), (c)): the default seed's pinboard in order (notes in one
// row aligned at the top, the documents below, the items at the side, 24 between neighbours across, all on the 8-px grid, no
// overlap) and the
// start view of a first visit (startCamera: „Einpassen“ while it stays readable, else 100 % on the phone and 80 % from 768 px at
// the cards' top-left corner).

import { describe, expect, it } from 'vitest';

import { CARD_SIZES, DOCUMENT_PREVIEW_MAX, estimateContentHeight } from '../../src/core/canvas/autoSize';
import { START_FIT_MIN, START_MARGIN, START_TOP, START_ZOOM, startCamera } from '../../src/core/canvas/camera';
import { boundsOf, FIT_ISLANDS, fitAll, type Rect, worldToScreen } from '../../src/core/canvas/geometry';
import { buildSeed, DEFAULT_SEED } from '../../src/core/store/seed';

const seed = buildSeed({ ...DEFAULT_SEED, currentWeek: '2026-W41', now: 0 });

/** The seed cards' rectangles: a note as high as its estimated text, a document at its largest preview, an item its least height. */
function seedRects(): (Rect & { id: string; kind: string })[] {
  const text = new Map(seed.documents.map((d) => [d.id, d.markdown]));
  return seed.canvasCards.map((c) => {
    const height =
      c.kind === 'note'
        ? Math.max(CARD_SIZES.note.minHeight, estimateContentHeight(text.get(c.refId) ?? '', c.width))
        : c.kind === 'document'
          ? DOCUMENT_PREVIEW_MAX
          : CARD_SIZES.item.minHeight;
    return { id: c.id, kind: c.kind, x: c.x, y: c.y, width: c.width, height };
  });
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('the default seed pinboard in order (requirement 4)', () => {
  it('12 cards: notes x = 48 + i·264 at y 48, documents at 48/432/816 at y 192, items at x 1200 from y 192 by 88; on the 8-px grid', () => {
    const cards = seed.canvasCards;
    expect(cards).toHaveLength(12);
    const notes = cards.filter((c) => c.kind === 'note');
    const docs = cards.filter((c) => c.kind === 'document');
    const items = cards.filter((c) => c.kind === 'item');
    expect(notes.map((c) => [c.x, c.y])).toEqual([0, 1, 2, 3, 4, 5].map((i) => [48 + i * 264, 48]));
    expect(docs.map((c) => [c.x, c.y])).toEqual([[48, 192], [432, 192], [816, 192]]);
    expect(items.map((c) => [c.x, c.y])).toEqual([0, 1, 2].map((i) => [1200, 192 + i * 88]));
    for (const c of cards) expect([c.x % 8, c.y % 8]).toEqual([0, 0]);
    // the whole stays 1560 wide (the start view's numbers of the analysis hold)
    expect(boundsOf(seedRects())?.width).toBe(1560);
  });

  it('no two cards overlap; between the note row and the documents at least the gap of 24', () => {
    const rects = seedRects();
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i], rects[j]), `${rects[i].id} × ${rects[j].id}`).toBe(false);
    const noteBottom = Math.max(...rects.filter((r) => r.kind === 'note').map((r) => r.y + r.height));
    expect(192 - noteBottom).toBeGreaterThanOrEqual(24);
  });

  it('a one-line note is 48 high (its text and padding, ≥ 44 px to touch at 100 %), no longer padded up to 96', () => {
    expect(CARD_SIZES.note.minHeight).toBe(48);
    expect(Math.max(CARD_SIZES.note.minHeight, estimateContentHeight('Milch, Brot, Kaffee', 240))).toBe(48);
  });
});

describe('startCamera: the start view of a first visit (requirement 5)', () => {
  const rects = seedRects();
  const corner = boundsOf(rects)!;

  it('1440: „Einpassen“ reaches 0.67 – the start view is the fit itself (86 %)', () => {
    const size = { width: 1440, height: 852 };
    const cam = startCamera(rects, size);
    // r13-gk2: the fit of the command „Einpassen“ – between the pinboard's islands
    expect(cam).toEqual(fitAll(rects, size, FIT_ISLANDS));
    expect(cam.zoom).toBeGreaterThanOrEqual(START_FIT_MIN.wide);
    expect(Math.round(cam.zoom * 100)).toBe(86);
  });

  it('390 (phone): 100 % at the cards’ top-left corner, 16 px from the edge', () => {
    const cam = startCamera(rects, { width: 390, height: 700 });
    expect(cam.zoom).toBe(START_ZOOM.phone);
    expect(worldToScreen(cam, { x: corner.x, y: corner.y })).toEqual({ x: START_MARGIN.phone, y: START_MARGIN.phone });
  });

  it('820 and 1024: 80 % at the corner, 48 px from the left edge and 78 px below the top (the fit would be 46 % and 60 %)', () => {
    for (const width of [820, 1024]) {
      const size = { width, height: 1000 };
      expect(fitAll(rects, size, FIT_ISLANDS).zoom).toBeLessThan(START_FIT_MIN.wide);
      const cam = startCamera(rects, size);
      expect(cam.zoom).toBe(START_ZOOM.wide);
      const p = worldToScreen(cam, { x: corner.x, y: corner.y });
      expect(p.x).toBeCloseTo(START_MARGIN.wide, 9);
      // r13-gk2: the first card starts below the island of the pinboards (top left of the area, 16 + 54 high at touch)
      expect(p.y).toBeCloseTo(START_TOP.wide, 9);
      expect(START_TOP.wide).toBe(FIT_ISLANDS.top);
    }
  });

  // R14-FO-B2 (r14-fo, E11): the iPhone across (844 × 390) has the phone's operation – the islands stand at the bottom, none at the
  // top-left corner: the cards begin at the phone's margins (before: 70 px below the top for an island that is not there); the
  // zoom stays the width's (80 % from 768 px)
  it('844 × 390 in the phone`s operation: the zoom of the width, the phone`s margins at the corner', () => {
    const size = { width: 844, height: 390 };
    const cam = startCamera(rects, size, true);
    expect(cam.zoom).toBe(START_ZOOM.wide);
    const p = worldToScreen(cam, { x: corner.x, y: corner.y });
    expect(p.x).toBeCloseTo(START_MARGIN.phone, 9);
    expect(p.y).toBeCloseTo(START_TOP.phone, 9);
    // without the operation's word: the width's rule as before (the island's room at the top)
    expect(worldToScreen(startCamera(rects, size), { x: corner.x, y: corner.y }).y).toBeCloseTo(START_TOP.wide, 9);
    // the phone upright is unchanged with or without the word
    expect(startCamera(rects, { width: 390, height: 700 }, true)).toEqual(startCamera(rects, { width: 390, height: 700 }));
  });

  it('without cards: the origin at 100 % (as fitAll)', () => {
    expect(startCamera([], { width: 390, height: 700 })).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('exactly at START_FIT_MIN the fit stays; a hair below it the start zoom', () => {
    // phone 384 wide: room 288 – a 320 wide card fits at exactly 0.9
    const size = { width: 384, height: 2000 };
    const at = [{ x: 100, y: 100, width: 320, height: 50 }];
    expect(startCamera(at, size)).toEqual(fitAll(at, size, FIT_ISLANDS));
    expect(startCamera(at, size).zoom).toBeCloseTo(0.9, 12);
    const wider = [{ x: 100, y: 100, width: 321, height: 50 }];
    expect(startCamera(wider, size).zoom).toBe(1);
    // from 768: 0.67 holds the fit
    const wide = { width: 768, height: 2000 };
    const fitsAt = [{ x: 0, y: 0, width: (768 - 96) / 0.67, height: 50 }];
    expect(startCamera(fitsAt, wide)).toEqual(fitAll(fitsAt, wide, FIT_ISLANDS));
  });

  it('a few small cards on the phone: the fit reaches 0.9 – they are shown fitted (never blown up above 100 %)', () => {
    const few = [{ x: 0, y: 0, width: 200, height: 60 }, { x: 0, y: 100, width: 120, height: 48 }];
    const size = { width: 390, height: 700 };
    expect(startCamera(few, size)).toEqual(fitAll(few, size, FIT_ISLANDS));
    expect(startCamera(few, size).zoom).toBe(1);
  });
});
