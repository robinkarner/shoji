// Pinboard core (r12c/p17a requirements 1 and 3, early check (a)): coordinates and zoom about a fixed point (geometry.ts), which
// cards are mounted and when that is computed again (culling.ts), the deterministic card id and the grid (cardRules.ts), and the
// card invariants (validate.ts). Property tests with fast-check, a fixed seed per property; fixed cases for the edges.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CARD_SIZES } from '../../src/core/canvas/autoSize';
import { CANVAS_GRID, canvasCardId, cardIdMatches, DEFAULT_CANVAS_ID, defaultCanvas, newCard, snapToGrid, splitCanvasCardId, topZ } from '../../src/core/canvas/cardRules';
import { CULL_MAX, cullBasis, type CullBasis, type CullCard, cullCards, cullRect, needsRecull } from '../../src/core/canvas/culling';
import { type Camera, clampZoom, FIT_ISLANDS, FIT_PADDING, fitAll, panBy, type Rect, rectsMeet, screenToWorld, viewportRect, worldToScreen, ZOOM_MAX, ZOOM_MIN, zoomAt, zoomBy } from '../../src/core/canvas/geometry';
import type { CanvasCard } from '../../src/core/domain/types';
import { validateCanvas, validateCanvasCard } from '../../src/core/domain/validate';

const RUNS = 500;
const SEED = 20261023;
const opts = (n = RUNS) => ({ numRuns: n, seed: SEED });

const coord = fc.double({ min: -100_000, max: 100_000, noNaN: true, noDefaultInfinity: true });
const zoom = fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true, noDefaultInfinity: true });
const camera = fc.record({ x: coord, y: coord, zoom });
const size = fc.record({ width: fc.integer({ min: 200, max: 3000 }), height: fc.integer({ min: 200, max: 3000 }) });
const screenPoint = (s: { width: number; height: number }) => fc.record({ x: fc.double({ min: 0, max: s.width, noNaN: true }), y: fc.double({ min: 0, max: s.height, noNaN: true }) });

/** Equal up to the rounding of doubles at this magnitude. */
const close = (a: number, b: number, scale = 1) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b), scale);

describe('geometry: world ↔ screen, zoom about a fixed point (requirement 3)', () => {
  it('screen → world → screen is the identity', () => {
    fc.assert(
      fc.property(camera, coord, coord, (cam, x, y) => {
        const back = worldToScreen(cam, screenToWorld(cam, { x, y }));
        return close(back.x, x, Math.abs(cam.x) * cam.zoom) && close(back.y, y, Math.abs(cam.y) * cam.zoom);
      }),
      opts(),
    );
  });

  it('property: zooming about a screen point keeps the world point under it (the fixed point stays on screen)', () => {
    fc.assert(
      fc.property(camera, size.chain((s) => screenPoint(s)), fc.double({ min: 0.01, max: 100, noNaN: true }), (cam, p, target) => {
        const before = screenToWorld(cam, p);
        const next = zoomAt(cam, p, target);
        const after = screenToWorld(next, p);
        expect(next.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
        expect(next.zoom).toBeLessThanOrEqual(ZOOM_MAX);
        expect(close(after.x, before.x, Math.abs(cam.x))).toBe(true);
        expect(close(after.y, before.y, Math.abs(cam.y))).toBe(true);
        // and on screen: the world point is drawn where the fixed point is
        const drawn = worldToScreen(next, before);
        expect(Math.abs(drawn.x - p.x)).toBeLessThan(1e-6 * Math.max(1, Math.abs(cam.x) * next.zoom));
        expect(Math.abs(drawn.y - p.y)).toBeLessThan(1e-6 * Math.max(1, Math.abs(cam.y) * next.zoom));
      }),
      opts(),
    );
  });

  it('property: two zooms about the same point equal one zoom to the end value; zoomBy multiplies; deterministic', () => {
    fc.assert(
      fc.property(camera, screenPoint({ width: 1440, height: 900 }), zoom, zoom, (cam, p, z1, z2) => {
        const twice = zoomAt(zoomAt(cam, p, z1), p, z2);
        const once = zoomAt(cam, p, z2);
        expect(close(twice.x, once.x, Math.abs(cam.x) + 1e4)).toBe(true);
        expect(close(twice.y, once.y, Math.abs(cam.y) + 1e4)).toBe(true);
        expect(twice.zoom).toBe(once.zoom);
        expect(zoomAt(cam, p, z1)).toEqual(zoomAt(cam, p, z1));
        expect(zoomBy(cam, p, 2).zoom).toBe(clampZoom(cam.zoom * 2));
      }),
      opts(),
    );
  });

  it('the zoom is clamped to 0.25–4; at a limit nothing moves; a value that is not a number is 1', () => {
    expect([clampZoom(0.1), clampZoom(9), clampZoom(1.5), clampZoom(Number.NaN), clampZoom(Infinity)]).toEqual([0.25, 4, 1.5, 1, 1]);
    const cam: Camera = { x: 10, y: 20, zoom: 4 };
    expect(zoomAt(cam, { x: 300, y: 200 }, 8)).toBe(cam); // already at the limit: the same camera
    expect(zoomBy({ x: 0, y: 0, zoom: 0.25 }, { x: 50, y: 50 }, 0.5)).toEqual({ x: 0, y: 0, zoom: 0.25 });
    // zoom 1 → 2 about (100, 100): the world point (100, 100) stays there
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 100, y: 100 }, 2)).toEqual({ x: 50, y: 50, zoom: 2 });
  });

  it('pan follows the pointer and back is the start; the visible part of the world', () => {
    fc.assert(
      fc.property(camera, fc.double({ min: -5000, max: 5000, noNaN: true }), fc.double({ min: -5000, max: 5000, noNaN: true }), (cam, dx, dy) => {
        const moved = panBy(cam, dx, dy);
        // the world point under the pointer at the start is under the pointer after it moved by (dx, dy)
        const w = screenToWorld(cam, { x: 400, y: 300 });
        const s = worldToScreen(moved, w);
        expect(Math.abs(s.x - (400 + dx))).toBeLessThan(1e-6 * Math.max(1, Math.abs(cam.x) * cam.zoom));
        const back = panBy(moved, -dx, -dy);
        return close(back.x, cam.x, Math.abs(dx) / cam.zoom) && close(back.y, cam.y, Math.abs(dy) / cam.zoom) && back.zoom === cam.zoom;
      }),
      opts(),
    );
    expect(viewportRect({ x: -100, y: 50, zoom: 2 }, { width: 800, height: 600 })).toEqual({ x: -100, y: 50, width: 400, height: 300 });
  });

  const rect = fc.record({ x: fc.integer({ min: -20_000, max: 20_000 }), y: fc.integer({ min: -20_000, max: 20_000 }), width: fc.integer({ min: 1, max: 960 }), height: fc.integer({ min: 1, max: 1200 }) });

  it('property: fitAll shows every card inside the area with its padding, centred, never above zoom 1', () => {
    fc.assert(
      fc.property(fc.array(rect, { minLength: 1, maxLength: 40 }), size, (rects, s) => {
        const cam = fitAll(rects, s);
        expect(cam.zoom).toBeLessThanOrEqual(1);
        expect(cam.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
        const minX = Math.min(...rects.map((r) => r.x));
        const maxX = Math.max(...rects.map((r) => r.x + r.width));
        const minY = Math.min(...rects.map((r) => r.y));
        const maxY = Math.max(...rects.map((r) => r.y + r.height));
        const tl = worldToScreen(cam, { x: minX, y: minY });
        const br = worldToScreen(cam, { x: maxX, y: maxY });
        // centred
        expect(Math.abs(tl.x + br.x - s.width)).toBeLessThan(1e-6);
        expect(Math.abs(tl.y + br.y - s.height)).toBeLessThan(1e-6);
        // inside with the padding, unless the zoom limit forbids it
        if (cam.zoom > ZOOM_MIN) {
          expect(tl.x).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
          expect(tl.y).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
          expect(br.x).toBeLessThanOrEqual(s.width - FIT_PADDING + 1e-6);
          expect(br.y).toBeLessThanOrEqual(s.height - FIT_PADDING + 1e-6);
        }
        expect(fitAll(rects, s)).toEqual(cam);
      }),
      opts(),
    );
    expect(fitAll([], { width: 800, height: 600 })).toEqual({ x: 0, y: 0, zoom: 1 });
    // one small card: zoom 1, centred
    expect(fitAll([{ x: 0, y: 0, width: 240, height: 96 }], { width: 800, height: 600 })).toEqual({ x: -280, y: -252, zoom: 1 });
  });

  // r13-gk2 (N187, SPEZ §6.1): „Einpassen“ and „Alles zeigen“ keep 78 px free at the top and the bottom for the pinboard's islands
  it('property: fitAll with FIT_ISLANDS keeps 78 px free above and below the cards (no card under an island), the sides as before', () => {
    expect(FIT_ISLANDS).toEqual({ top: 78, bottom: 78 });
    fc.assert(
      fc.property(fc.array(rect, { minLength: 1, maxLength: 40 }), size, (rects, s) => {
        const cam = fitAll(rects, s, FIT_ISLANDS);
        expect(cam.zoom).toBeLessThanOrEqual(fitAll(rects, s).zoom + 1e-9);
        const minX = Math.min(...rects.map((r) => r.x));
        const maxX = Math.max(...rects.map((r) => r.x + r.width));
        const minY = Math.min(...rects.map((r) => r.y));
        const maxY = Math.max(...rects.map((r) => r.y + r.height));
        const tl = worldToScreen(cam, { x: minX, y: minY });
        const br = worldToScreen(cam, { x: maxX, y: maxY });
        expect(Math.abs(tl.x + br.x - s.width)).toBeLessThan(1e-6);
        expect(Math.abs(tl.y + br.y - s.height)).toBeLessThan(1e-6);
        if (cam.zoom > ZOOM_MIN) {
          expect(tl.x).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
          expect(br.x).toBeLessThanOrEqual(s.width - FIT_PADDING + 1e-6);
          expect(tl.y).toBeGreaterThanOrEqual(FIT_ISLANDS.top - 1e-6);
          expect(br.y).toBeLessThanOrEqual(s.height - FIT_ISLANDS.bottom + 1e-6);
        }
      }),
      opts(),
    );
    // uneven insets: the cards stand in the middle of the room between them
    const cam = fitAll([{ x: 0, y: 0, width: 240, height: 96 }], { width: 800, height: 600 }, { top: 100, bottom: 20 });
    expect(cam).toEqual({ x: -280, y: 48 - (100 + 480 / 2), zoom: 1 });
  });
});

describe('culling: cards in view ± one screen, at most 150, recomputed only beyond the reserve (requirement 3)', () => {
  const cards = (list: [number, number, number, number][]): CullCard[] => list.map(([x, y, w, h], i) => ({ id: `k${String(i).padStart(4, '0')}`, x, y, width: w, height: h }));
  const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const cardArb = fc.tuple(fc.integer({ min: -8000, max: 8000 }), fc.integer({ min: -8000, max: 8000 }), fc.integer({ min: 160, max: 960 }), fc.integer({ min: 60, max: 600 }));

  it('property: every card that meets the reserve area is mounted while ≤ max; nothing outside; order of the input', () => {
    fc.assert(
      fc.property(fc.array(cardArb, { maxLength: 200 }), camera, size, (list, cam, s) => {
        const all = cards(list);
        const area = cullRect(cam, s);
        const ids = cullCards(all, cam, s, 1000);
        expect(ids).toEqual(all.filter((c) => intersects(c, area)).map((c) => c.id));
        // the visible part lies inside the reserve area, one screen on every side
        const v = viewportRect(cam, s);
        expect(area.x).toBeCloseTo(v.x - v.width, 6);
        expect(area.width).toBeCloseTo(v.width * 3, 6);
      }),
      opts(200),
    );
  });

  it('property: above the limit the cards in view come first, then the reserve, each group nearest to the centre (ties by id), at most max', () => {
    fc.assert(
      fc.property(fc.array(cardArb, { minLength: 1, maxLength: 300 }), fc.integer({ min: 1, max: 40 }), (list, max) => {
        const cam: Camera = { x: -720, y: -450, zoom: 0.25 }; // a wide view: most cards are hits
        const s = { width: 1440, height: 900 };
        const all = cards(list);
        const area = cullRect(cam, s);
        const view = viewportRect(cam, s);
        const hits = all.filter((c) => intersects(c, area));
        const kept = new Set(cullCards(all, cam, s, max));
        expect(kept.size).toBe(Math.min(max, hits.length));
        const { cx, cy } = cullBasis(cam, s);
        const d = (c: CullCard) => (c.x + c.width / 2 - cx) ** 2 + (c.y + c.height / 2 - cy) ** 2;
        const inView = (c: CullCard) => intersects(c, view);
        // a card in view is left out only when every kept card is in view too
        if (hits.some((c) => inView(c) && !kept.has(c.id))) expect(hits.filter((c) => kept.has(c.id)).every(inView)).toBe(true);
        for (const group of [hits.filter(inView), hits.filter((c) => !inView(c))]) {
          const farthestKept = Math.max(...group.filter((c) => kept.has(c.id)).map(d), -Infinity);
          for (const c of group) if (!kept.has(c.id) && group.some((k) => kept.has(k.id))) expect(d(c)).toBeGreaterThanOrEqual(farthestKept);
        }
      }),
      opts(200),
    );
  });

  it('r12c/p17b: a corner of the view beats a nearer reserve card; the dragged card (keep) stays mounted even far outside', () => {
    const s = { width: 1000, height: 500 };
    const cam: Camera = { x: 0, y: 0, zoom: 1 }; // view 0..1000 × 0..500, centre (500, 250)
    const corner: CullCard = { id: 'corner', x: 960, y: 470, width: 32, height: 32 }; // in view, 531 px from the centre
    const above: CullCard = { id: 'above', x: 480, y: -300, width: 32, height: 32 }; // reserve, 534 px
    const nearReserve: CullCard = { id: 'near', x: 484, y: -180, width: 32, height: 32 }; // reserve, 414 px from the centre
    expect(cullCards([corner, above, nearReserve], cam, s, 1)).toEqual(['corner']);
    expect(cullCards([corner, above, nearReserve], cam, s, 2)).toEqual(['corner', 'near']);
    const far: CullCard = { id: 'far', x: 50_000, y: 50_000, width: 32, height: 32 };
    expect(cullCards([corner, far], cam, s, 1, 'far')).toEqual(['far']);
    expect(cullCards([corner, far], cam, s, CULL_MAX, 'far')).toEqual(['corner', 'far']);
    expect(cullCards([corner], cam, s, CULL_MAX, 'gone')).toEqual(['corner']);
  });

  it('the default limit is 150: 500 cards in view mount 150, the same ones every time', () => {
    const grid: [number, number, number, number][] = [];
    for (let i = 0; i < 500; i++) grid.push([(i % 25) * 40, Math.floor(i / 25) * 40, 32, 32]);
    const all = cards(grid);
    const cam: Camera = { x: 0, y: 0, zoom: 1 };
    const s = { width: 1000, height: 800 };
    const ids = cullCards(all, cam, s);
    expect(ids).toHaveLength(CULL_MAX);
    expect(cullCards([...all].reverse(), cam, s).sort()).toEqual([...ids].sort());
  });

  it('property: over any sequence of views, recomputing only when needsRecull says so keeps the view inside the last cull area', () => {
    const step = fc.record({ dx: fc.double({ min: -600, max: 600, noNaN: true }), dy: fc.double({ min: -600, max: 600, noNaN: true }), factor: fc.double({ min: 0.8, max: 1.25, noNaN: true }) });
    fc.assert(
      fc.property(camera, size, fc.array(step, { minLength: 1, maxLength: 120 }), (start, s, steps) => {
        let cam = start;
        let basis: CullBasis | undefined;
        let area: Rect | undefined;
        for (const st of steps) {
          cam = zoomBy(panBy(cam, st.dx, st.dy), { x: s.width / 2, y: s.height / 2 }, st.factor);
          if (needsRecull(basis, cam, s)) {
            basis = cullBasis(cam, s);
            area = cullRect(cam, s);
          }
          const v = viewportRect(cam, s);
          const eps = 1e-6 * Math.max(1, Math.abs(v.x), Math.abs(v.y));
          expect(v.x).toBeGreaterThanOrEqual(area!.x - eps);
          expect(v.y).toBeGreaterThanOrEqual(area!.y - eps);
          expect(v.x + v.width).toBeLessThanOrEqual(area!.x + area!.width + eps);
          expect(v.y + v.height).toBeLessThanOrEqual(area!.y + area!.height + eps);
        }
      }),
      opts(300),
    );
  });

  it('a slow pan recomputes once per half screen, not per frame; the 25 % rule of zooming', () => {
    const s = { width: 1000, height: 800 };
    let cam: Camera = { x: 0, y: 0, zoom: 1 };
    let basis: CullBasis | undefined;
    let reculls = 0;
    for (let frame = 0; frame < 30; frame++) {
      if (needsRecull(basis, cam, s)) {
        basis = cullBasis(cam, s);
        reculls += 1;
      }
      cam = panBy(cam, -100, 0); // a tenth of the screen to the right per frame
    }
    expect(reculls).toBe(5); // at the start, then after 6, 12, 18 and 24 frames (more than 500 px each)
    const at = cullBasis({ x: 0, y: 0, zoom: 1 }, s);
    expect(needsRecull(at, { x: 0, y: 0, zoom: 0.8 }, s)).toBe(false); // 1.25 × as wide: exactly 25 %
    expect(needsRecull(at, { x: 0, y: 0, zoom: 0.79 }, s)).toBe(true);
    expect(needsRecull(at, { x: 0, y: 0, zoom: 1.3 }, s)).toBe(false); // 0.77 ×: less than 25 % smaller
    expect(needsRecull(at, { x: 0, y: 0, zoom: 1.4 }, s)).toBe(true);
    expect(needsRecull(at, { x: 0, y: 0, zoom: 1 }, { width: 1300, height: 800 })).toBe(true); // the area grew (window)
    expect(needsRecull(undefined, { x: 0, y: 0, zoom: 1 }, s)).toBe(true);
  });
});

describe('cardRules: deterministic card id, grid, default pinboard (requirement 1)', () => {
  const idPart = fc.stringMatching(/^[A-Za-z0-9-]{1,40}$/);

  it('property: the id names pinboard, target and target id – notes and documents share the target „doc“; split gives them back', () => {
    fc.assert(
      fc.property(idPart, fc.string({ minLength: 1, maxLength: 60 }), fc.constantFrom('note', 'document', 'item' as const), (canvasId, refId, kind) => {
        const id = canvasCardId(canvasId, kind, refId);
        expect(id).toBe(`${canvasId}~${kind === 'item' ? 'item' : 'doc'}~${refId}`);
        expect(splitCanvasCardId(id)).toEqual({ canvasId, target: kind === 'item' ? 'item' : 'doc', refId });
        if (kind !== 'item') expect(canvasCardId(canvasId, kind === 'note' ? 'document' : 'note', refId)).toBe(id);
        else expect(canvasCardId(canvasId, 'note', refId)).not.toBe(id);
      }),
      opts(),
    );
    expect(['', 'a', 'a~b', '~doc~x', 'a~note~x', 'a~doc~', 'a~item~x~y'].map(splitCanvasCardId)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { canvasId: 'a', target: 'item', refId: 'x~y' },
    ]);
  });

  it('property: the grid snap is idempotent, a multiple of 8, at most 4 away', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), (v) => {
        const g = snapToGrid(v);
        expect(snapToGrid(g)).toBe(g);
        expect(Math.abs(g % CANVAS_GRID)).toBe(0);
        expect(Math.abs(g - v)).toBeLessThanOrEqual(CANVAS_GRID / 2);
        expect(Object.is(g, -0)).toBe(false);
      }),
      opts(),
    );
  });

  it('newCard: on the grid, the kind’s width, height from the content, above every other card; the default pinboard', () => {
    const others = [{ z: 'a0' }, { z: 'a5' }, { z: 'a2' }];
    const card = newCard({ canvasId: DEFAULT_CANVAS_ID, kind: 'note', refId: 'n1', x: 13, y: -3.9, at: 7, others });
    expect(card).toEqual({ id: 'canvas-allgemein~doc~n1', canvasId: 'canvas-allgemein', kind: 'note', refId: 'n1', x: 16, y: 0, width: 240, z: topZ(others), collapsed: false, createdAt: 7, updatedAt: 7 });
    expect(card.z > 'a5').toBe(true);
    expect(newCard({ canvasId: 'c', kind: 'document', refId: 'd', x: 0, y: 0, at: 1, others: [] }).width).toBe(CARD_SIZES.document.width);
    expect(newCard({ canvasId: 'c', kind: 'item', refId: 'i', x: 0, y: 0, at: 1, others: [] }).width).toBe(220);
    expect(defaultCanvas()).toEqual({ id: 'canvas-allgemein', title: 'Allgemein', order: 0, createdAt: 0, updatedAt: 0 }); // fixed stamps (P17A-B1)
  });
});

describe('validateCanvasCard: CANVAS_MISSING, CARD_REF_MISSING, CARD_SIZE, CARD_DUPLICATE (requirement 1)', () => {
  const base = (over: Partial<CanvasCard> = {}): CanvasCard => {
    const card: CanvasCard = { id: '', canvasId: 'cv', kind: 'note', refId: 'n1', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1, ...over };
    return { ...card, id: over.id ?? canvasCardId(card.canvasId, card.kind, card.refId) };
  };
  const ctx = { canvasIds: new Set(['cv', 'cv2']) };
  const codes = (card: CanvasCard, more: Partial<Parameters<typeof validateCanvasCard>[1]> = {}) => validateCanvasCard(card, { ...ctx, ...more }).map((e) => e.code);

  it('a valid card has no error; each invariant has its code', () => {
    expect(codes(base())).toEqual([]);
    expect(codes(base({ canvasId: 'weg' }))).toEqual(['CANVAS_MISSING']);
    expect(codes(base({ id: 'cv~item~n1' }))).toEqual(['CARD_ID']);
    expect(cardIdMatches(base())).toBe(true);
    expect(codes(base({ width: 152 }))).toEqual(['CARD_SIZE']); // note at least 160
    // r14-pw (E28 (1), L-78): the read limit 4000 for every kind (überholt: „note at most 640“ – that is the write limit of today)
    expect(codes(base({ width: 648 }))).toEqual([]);
    expect(codes(base({ width: 4000 }))).toEqual([]);
    expect(codes(base({ width: 4008 }))).toEqual(['CARD_SIZE']);
    expect(codes(base({ kind: 'document', width: 960, height: 120 }))).toEqual([]);
    expect(codes(base({ kind: 'document', width: 360, height: 119 }))).toEqual(['CARD_SIZE']);
    expect(codes(base({ x: 0.5 }))).toEqual(['CARD_SIZE']);
    expect(codes(base({ kind: 'bild' as CanvasCard['kind'] }))).toEqual(['CARD_KIND']);
    expect(codes(base(), { refExists: () => false })).toEqual(['CARD_REF_MISSING']);
    expect(codes(base({ kind: 'item', refId: 'i1', width: 220 }), { refExists: (kind, id) => kind === 'item' && id === 'i1' })).toEqual([]);
  });

  it('CARD_DUPLICATE: the same target twice on one pinboard (a note and a document of the same id count as the same target); on another pinboard it is fine', () => {
    const note = base();
    const asDocument = { ...base({ kind: 'document', width: 360 }), id: 'cv~doc~n1-other' };
    expect(codes(note, { canvasCards: [note] })).toEqual([]); // itself is no duplicate
    expect(codes(note, { canvasCards: [{ id: 'x', kind: 'document', refId: 'n1' }] })).toEqual(['CARD_DUPLICATE']);
    expect(codes(note, { canvasCards: [{ id: 'x', kind: 'item', refId: 'n1' }] })).toEqual([]); // an item of the same id is another target
    expect(validateCanvasCard(asDocument, { ...ctx, canvasCards: [note] }).map((e) => [e.code, e.message])).toContainEqual(['CARD_DUPLICATE', 'liegt schon hier']);
  });

  it('a pinboard needs a name of 1–120 characters', () => {
    expect(validateCanvas({ title: 'Allgemein' })).toEqual([]);
    expect(validateCanvas({ title: '  ' }).map((e) => e.code)).toEqual(['CANVAS_TITLE']);
    expect(validateCanvas({ title: 'x'.repeat(121) }).map((e) => e.code)).toEqual(['CANVAS_TITLE']);
  });
});

// r13-h6: the one rectsMeet of culling (cullCards), the marquee (cardsInRect), a connection's hull (edgeMeets) and the sketch of
// the surface (CanvasSurface)
describe('rectsMeet: two rectangles share area', () => {
  const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
  it('overlap, containment and a crossing count; edges that only touch, a gap and an empty rectangle on an edge do not', () => {
    expect(rectsMeet(r(0, 0, 100, 50), r(90, 40, 100, 50))).toBe(true);
    expect(rectsMeet(r(0, 0, 100, 100), r(10, 10, 5, 5))).toBe(true);
    expect(rectsMeet(r(10, 10, 5, 5), r(0, 0, 100, 100))).toBe(true);
    expect(rectsMeet(r(0, 40, 200, 10), r(90, 0, 10, 200))).toBe(true);
    expect(rectsMeet(r(-50, -50, 60, 60), r(0, 0, 10, 10))).toBe(true);
    expect(rectsMeet(r(0, 0, 100, 50), r(100, 0, 100, 50))).toBe(false);
    expect(rectsMeet(r(0, 0, 100, 50), r(0, 50, 100, 50))).toBe(false);
    expect(rectsMeet(r(0, 0, 100, 50), r(101, 51, 10, 10))).toBe(false);
    expect(rectsMeet(r(0, 0, 100, 50), r(100, 10, 0, 0))).toBe(false);
  });

  it('is symmetric (fixed seed)', () => {
    const rect = fc.record({ x: fc.integer({ min: -500, max: 500 }), y: fc.integer({ min: -500, max: 500 }), width: fc.integer({ min: 0, max: 300 }), height: fc.integer({ min: 0, max: 300 }) });
    fc.assert(fc.property(rect, rect, (a, b) => rectsMeet(a, b) === rectsMeet(b, a)), { seed: 1306, numRuns: 500 });
  });

  it('culling mounts exactly the cards that meet the cull rectangle', () => {
    const camera: Camera = { x: 0, y: 0, zoom: 1 };
    const size = { width: 400, height: 300 };
    const area = cullRect(camera, size);
    const cards: CullCard[] = [
      { id: 'in', x: 10, y: 10, width: 100, height: 60 },
      { id: 'edge', x: area.x + area.width, y: 0, width: 50, height: 50 },
      { id: 'far', x: 5000, y: 5000, width: 50, height: 50 },
    ];
    expect(cullCards(cards, camera, size)).toEqual(cards.filter((c) => rectsMeet(c, area)).map((c) => c.id));
    expect(cullCards(cards, camera, size)).toEqual(['in']);
  });
});
