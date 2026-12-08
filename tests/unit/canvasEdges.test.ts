// r13-z0 requirement 1 (Auftrag runde13-zeichnen, Paket Z0; Z-E2, Z-E4, Z-E6): the core of the connections between pinboard cards
// – facing sides, ends 6 world units before the sides' middles, angle and length, heads, label place, hits, the culling's
// rectangle, the connections of a set of cards, the split between the resting and the live layer – and the measuring load
// `?links=` (requirement 10).

import { describe, expect, it, vi } from 'vitest';

import { canvasEdgeId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import { ARROW_BOTTOM, ARROW_RIGHT, CARD_ROW, fieldChipPlace, GRIP_BAND, gripInset, onCardControls } from '@/core/canvas/cardTap';
import {
  canvasFileEnds,
  distanceToSegment,
  draftGeometry,
  EDGE_GAP,
  EDGE_HEAD,
  EDGE_HEAD_HALF,
  EDGE_MIN_GAP,
  edgeAccessibleName,
  edgeAt,
  edgeBetween,
  editedEdge,
  edgeGeometry,
  edgeHull,
  edgeLabelValue,
  edgeMeets,
  edgeRemovalEdits,
  edgesTouching,
  facingSides,
  newEdge,
  rectIndexAt,
  retargetedEdgeEdits,
  headAtEnd,
  headAtStart,
  headCorners,
  headLength,
  labelFits,
  labelWidth,
  liftedScale,
  LIVE_EDGES_MAX,
  liveEdges,
  restingEdges,
  scaledAbout,
  SIDE_BOTTOM,
  SIDE_LEFT,
  SIDE_NAMES,
  SIDE_RIGHT,
  SIDE_TOP,
  sideAnchor,
  trimmedLine,
} from '@/core/canvas/edges';
import type { Rect } from '@/core/canvas/geometry';
import type { CanvasEdge } from '@/core/domain/types';
import { validateCanvasEdge } from '@/core/domain/validate';
import { GESTURE } from '@/core/physics/springs';
import { buildSeed, DEFAULT_SEED, EDGE_KNOT_DEGREE, edgeLoad } from '@/core/store/seed';
import { edgesWith, groupEdges } from '@/ui/state/canvasSlice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const r = (x: number, y: number, width = 200, height = 100): Rect => ({ x, y, width, height });
const edge = (id: string, from: string, to: string, extra: Partial<CanvasEdge> = {}): CanvasEdge => ({ id, canvasId: 'c', fromCardId: from, toCardId: to, ends: 'end', createdAt: 0, updatedAt: 0, ...extra });

describe('facing sides (Z-E2)', () => {
  it('apart sideways: the right side of the left card faces the left side of the right card, both ways', () => {
    expect(facingSides(0, 0, 200, 100, 400, 0, 200, 100)).toEqual({ from: SIDE_RIGHT, to: SIDE_LEFT });
    expect(facingSides(400, 0, 200, 100, 0, 0, 200, 100)).toEqual({ from: SIDE_LEFT, to: SIDE_RIGHT });
  });

  it('apart up and down: bottom faces top, both ways', () => {
    expect(facingSides(0, 0, 200, 100, 0, 300, 200, 100)).toEqual({ from: SIDE_BOTTOM, to: SIDE_TOP });
    expect(facingSides(0, 300, 200, 100, 0, 0, 200, 100)).toEqual({ from: SIDE_TOP, to: SIDE_BOTTOM });
  });

  it('apart on both axes: the axis with the larger gap decides (diagonal below → bottom and top; far right → sideways)', () => {
    expect(facingSides(0, 0, 200, 100, 260, 400, 200, 100)).toEqual({ from: SIDE_BOTTOM, to: SIDE_TOP });
    expect(facingSides(0, 0, 200, 100, 700, 160, 200, 100)).toEqual({ from: SIDE_RIGHT, to: SIDE_LEFT });
    // equal gaps go to the sides
    expect(facingSides(0, 0, 100, 100, 150, 150, 100, 100)).toEqual({ from: SIDE_RIGHT, to: SIDE_LEFT });
  });

  it('overlapping: the axis on which the centres lie farther apart relative to the sizes', () => {
    expect(facingSides(0, 0, 200, 100, 150, 20, 200, 100)).toEqual({ from: SIDE_RIGHT, to: SIDE_LEFT });
    expect(facingSides(0, 0, 200, 100, 20, 80, 200, 100)).toEqual({ from: SIDE_BOTTOM, to: SIDE_TOP });
  });

  it('chosen anew from the places: moving one card round the other walks through all four pairs', () => {
    const seen = new Set<string>();
    for (const [x, y] of [[500, 0], [0, 400], [-500, 0], [0, -400]]) {
      const s = facingSides(0, 0, 200, 100, x, y, 200, 100);
      seen.add(`${SIDE_NAMES[s.from]}-${SIDE_NAMES[s.to]}`);
    }
    expect([...seen].sort()).toEqual(['bottom-top', 'left-right', 'right-left', 'top-bottom']);
  });
});

describe('ends and geometry (Z-E2)', () => {
  it('an end lies EDGE_GAP before the middle of its side', () => {
    expect(EDGE_GAP).toBe(6);
    const [x, y, w, h] = [100, 50, 200, 80];
    expect([sideAnchor(x, y, w, h, SIDE_TOP, 0), sideAnchor(x, y, w, h, SIDE_TOP, 1)]).toEqual([200, 44]);
    expect([sideAnchor(x, y, w, h, SIDE_RIGHT, 0), sideAnchor(x, y, w, h, SIDE_RIGHT, 1)]).toEqual([306, 90]);
    expect([sideAnchor(x, y, w, h, SIDE_BOTTOM, 0), sideAnchor(x, y, w, h, SIDE_BOTTOM, 1)]).toEqual([200, 136]);
    expect([sideAnchor(x, y, w, h, SIDE_LEFT, 0), sideAnchor(x, y, w, h, SIDE_LEFT, 1)]).toEqual([94, 90]);
  });

  it('angle, length and middle of a line', () => {
    const g = edgeBetween(r(0, 0), r(400, 0));
    expect(g).toMatchObject({ x1: 206, y1: 50, x2: 394, y2: 50, fromSide: SIDE_RIGHT, toSide: SIDE_LEFT, length: 188, mx: 300, my: 50 });
    expect(g.angle).toBeCloseTo(0, 12);
    const d = edgeGeometry(0, 0, 200, 100, 0, 400, 200, 100);
    expect(d.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(d.length).toBe(400 - 100 - 12);
  });

  it('deterministic: the same rectangles give the same geometry', () => {
    expect(edgeBetween(r(13, 7, 240, 96), r(-380, 610, 320, 48))).toEqual(edgeBetween(r(13, 7, 240, 96), r(-380, 610, 320, 48)));
  });

  it('the drawn scale of a moving card (one function with CanvasCardView) and a rectangle scaled about its centre', () => {
    expect(liftedScale(0, 0, 0)).toBe(1);
    expect(liftedScale(1, 0, 0)).toBeCloseTo(GESTURE.liftScale, 12);
    expect(liftedScale(1, 1, 0)).toBeCloseTo(GESTURE.liftScale * GESTURE.deleteHoverScale, 12);
    expect(liftedScale(0, 0, 1)).toBeCloseTo(GESTURE.vanishScale, 12);
    // 200 wide at x 100 scaled 1.03: 3 px more on each side
    expect(scaledAbout(100, 200, 1.03, 0)).toBeCloseTo(97, 12);
    expect(scaledAbout(100, 200, 1.03, 1)).toBeCloseTo(206, 12);
  });
});

describe('heads and the visible line', () => {
  it('ends: an arrow at the end by default, at both, none', () => {
    expect([headAtStart('end'), headAtEnd('end')]).toEqual([false, true]);
    expect([headAtStart('both'), headAtEnd('both')]).toEqual([true, true]);
    expect([headAtStart('none'), headAtEnd('none')]).toEqual([false, false]);
  });

  it('the line stops at the heads; a line shorter than its heads keeps its middle and no length', () => {
    const g = edgeBetween(r(0, 0), r(400, 0));
    expect(trimmedLine(g, false, true)).toEqual({ x1: 206, y1: 50, x2: 394 - EDGE_HEAD, y2: 50, length: 188 - EDGE_HEAD });
    expect(trimmedLine(g, true, true)).toMatchObject({ x1: 206 + EDGE_HEAD, x2: 394 - EDGE_HEAD, length: 188 - 2 * EDGE_HEAD });
    expect(trimmedLine(g, false, false)).toMatchObject({ x1: 206, x2: 394, length: 188 });
    const short = edgeBetween(r(0, 0), r(220, 0));
    expect(trimmedLine(short, true, true)).toEqual({ x1: short.mx, y1: short.my, x2: short.mx, y2: short.my, length: 0 });
  });

  it('heads shrink on a short line (two cards caught 16 apart leave 4): never longer than their share of the line', () => {
    expect(headLength(188, 1)).toBe(EDGE_HEAD);
    expect(headLength(188, 2)).toBe(EDGE_HEAD);
    expect(headLength(4, 1)).toBe(4);
    expect(headLength(8, 2)).toBe(4);
    expect(headLength(-3, 1)).toBe(0);
    expect(headLength(50, 0)).toBe(0);
    const g = edgeBetween(r(0, 0), r(216, 0));
    expect(g.length).toBe(4);
    expect(trimmedLine(g, false, true)).toMatchObject({ length: 0 });
    const [, , , ay] = headCorners(100, 50, 0, 4);
    expect(ay).toBeCloseTo(50 + (4 * EDGE_HEAD_HALF) / EDGE_HEAD, 12);
  });

  it('a label shows only where its line can hold it (Z-E2 pill, estimated width)', () => {
    expect(labelWidth(10)).toBeCloseTo(80, 6);
    expect(labelFits(80, 10)).toBe(true);
    expect(labelFits(79, 10)).toBe(false);
    expect(labelFits(500, 0)).toBe(false);
  });

  it('a head: tip, then the two corners of its base HEAD back and HALF aside', () => {
    const [tx, ty, ax, ay, bx, by] = headCorners(100, 50, 0);
    expect([tx, ty]).toEqual([100, 50]);
    expect(ax).toBeCloseTo(100 - EDGE_HEAD, 12);
    expect(bx).toBeCloseTo(100 - EDGE_HEAD, 12);
    expect(ay).toBeCloseTo(50 + EDGE_HEAD_HALF, 12);
    expect(by).toBeCloseTo(50 - EDGE_HEAD_HALF, 12);
  });
});

describe('hits and culling (Z-E4, Z-E6)', () => {
  it('distance of a point from the segment: beside it, beyond its ends, a segment of no length', () => {
    expect(distanceToSegment(50, 8, 0, 0, 100, 0)).toBe(8);
    expect(distanceToSegment(-3, 4, 0, 0, 100, 0)).toBe(5);
    expect(distanceToSegment(103, -4, 0, 0, 100, 0)).toBe(5);
    expect(distanceToSegment(3, 4, 0, 0, 0, 0)).toBe(5);
  });

  it('the rectangle around a line: both ends, half a head and the margin', () => {
    const g = edgeBetween(r(0, 0), r(400, 300));
    const hull = edgeHull(g, 10);
    expect(hull.x).toBe(Math.min(g.x1, g.x2) - EDGE_HEAD_HALF - 10);
    expect(hull.y).toBe(Math.min(g.y1, g.y2) - EDGE_HEAD_HALF - 10);
    expect(hull.width).toBe(Math.abs(g.x2 - g.x1) + 2 * (EDGE_HEAD_HALF + 10));
  });

  it('a line between two cards outside the area that crosses it is drawn (its hull, not the cards)', () => {
    const g = edgeBetween(r(-2000, 0), r(2000, 0));
    const area = r(-100, 0, 200, 200);
    expect(edgeMeets(g, area)).toBe(true);
    expect(edgeMeets(g, r(-100, 500, 200, 200))).toBe(false);
  });
});

describe('the connections of cards and the two layers', () => {
  const rects = new Map<string, Rect>([
    ['a', r(0, 0)],
    ['b', r(400, 0)],
    ['c', r(0, 400)],
    ['d', r(5000, 5000)],
  ]);
  const list = [edge('ab', 'a', 'b'), edge('ac', 'a', 'c'), edge('bc', 'b', 'c'), edge('ax', 'a', 'gone'), edge('cd', 'c', 'd')];
  const rectOf = (id: string) => rects.get(id);

  it('edgesTouching: the connections that touch a set of cards', () => {
    expect(edgesTouching(list, new Set(['a'])).map((e) => e.id)).toEqual(['ab', 'ac', 'ax']);
    expect(edgesTouching(list, new Set(['b', 'd'])).map((e) => e.id)).toEqual(['ab', 'bc', 'cd']);
    expect(edgesTouching(list, new Set())).toEqual([]);
  });

  it('resting: a connection whose card is missing is not drawn (EDGE_CARD_MISSING), live ones are left out, the area culls', () => {
    expect(restingEdges(list, rectOf, new Set()).map((d) => d.edge.id)).toEqual(['ab', 'ac', 'bc', 'cd']);
    expect(restingEdges(list, rectOf, new Set(['ab', 'ac'])).map((d) => d.edge.id)).toEqual(['bc', 'cd']);
    expect(restingEdges(list, rectOf, new Set(), r(-50, -50, 700, 300)).map((d) => d.edge.id)).toEqual(['ab', 'ac', 'bc']);
    expect(restingEdges([edge('self', 'a', 'a')], rectOf, new Set())).toEqual([]);
    const [ab] = restingEdges(list, rectOf, new Set());
    expect(ab.geometry).toEqual(edgeBetween(rects.get('a')!, rects.get('b')!));
  });

  it('live: the connections of the moving cards with both cards present, at most the limit; every line in exactly one layer', () => {
    const has = (id: string) => rects.has(id);
    expect(liveEdges(list, has, new Set())).toEqual([]);
    expect(liveEdges(list, has, new Set(['a'])).map((e) => e.id)).toEqual(['ab', 'ac']);
    expect(liveEdges(list, has, new Set(['a', 'b'])).map((e) => e.id)).toEqual(['ab', 'ac', 'bc']);
    expect(liveEdges(list, has, new Set(['a']), 1).map((e) => e.id)).toEqual(['ab']);
    expect(LIVE_EDGES_MAX).toBe(64);
    for (const moving of [new Set(['a']), new Set(['c']), new Set(['b', 'd'])]) {
      const live = liveEdges(list, has, moving);
      const resting = restingEdges(list, rectOf, new Set(live.map((e) => e.id)));
      const drawn = [...live.map((e) => e.id), ...resting.map((d) => d.edge.id)].sort();
      expect(drawn).toEqual(['ab', 'ac', 'bc', 'cd']);
    }
  });
});

describe('the connections in memory (canvasSlice)', () => {
  it('groupEdges per pinboard; edgesWith puts, removes, drops a removed pinboard and keeps the same map when nothing changes', () => {
    const e1 = { ...edge('e1', 'a', 'b'), canvasId: 'p' };
    const e2 = { ...edge('e2', 'a', 'c'), canvasId: 'p' };
    const e3 = { ...edge('e3', 'x', 'y'), canvasId: 'q' };
    const start = groupEdges([e1, e2, e3]);
    expect([...start.keys()]).toEqual(['p', 'q']);
    expect(edgesWith(start, {})).toBe(start);
    expect(edgesWith(start, { deleteCanvasIds: ['nope'] })).toBe(start);
    const removed = edgesWith(start, { deleteCanvasEdgeIds: ['e1'] });
    expect([...removed.get('p')!.keys()]).toEqual(['e2']);
    expect(removed.get('q')).toBe(start.get('q'));
    const put = edgesWith(start, { canvasEdges: [{ ...e3, label: 'neu' }] });
    expect(put.get('q')!.get('e3')!.label).toBe('neu');
    expect(put.get('p')).toBe(start.get('p'));
    const dropped = edgesWith(start, { deleteCanvasIds: ['p'] });
    expect([...dropped.keys()]).toEqual(['q']);
    expect(edgesWith(dropped, { deleteCanvasEdgeIds: ['e3'] }).has('q')).toBe(false);
  });
});

describe('the measuring load ?links= (requirement 10)', () => {
  const base = { ...DEFAULT_SEED, currentWeek: '2026-W44' as const, now: 1_700_000_000_000 };

  it('links on a load of 500 cards: a knot with 8 connections and `links` more between neighbours, deterministic, valid', () => {
    const bundle = buildSeed({ ...base, weeks: 2, cols: 2, perCell: 4, canvas: 500, links: 200 });
    const again = buildSeed({ ...base, weeks: 2, cols: 2, perCell: 4, canvas: 500, links: 200 });
    expect(bundle.canvasEdges).toEqual(again.canvasEdges);
    expect(bundle.canvasEdges).toHaveLength(200 + EDGE_KNOT_DEGREE);
    const ids = new Set(bundle.canvasEdges.map((e) => e.id));
    expect(ids.size).toBe(bundle.canvasEdges.length);
    const cards = new Map(bundle.canvasCards.map((c) => [c.id, c]));
    for (const e of bundle.canvasEdges) {
      expect(e.id).toBe(canvasEdgeId(DEFAULT_CANVAS_ID, e.fromCardId, e.toCardId));
      expect(validateCanvasEdge(e, { canvasIds: new Set([DEFAULT_CANVAS_ID]), cardCanvas: new Map([...cards.values()].map((c) => [c.id, c.canvasId])) })).toEqual([]);
    }
    const degree = new Map<string, number>();
    for (const e of bundle.canvasEdges) for (const id of [e.fromCardId, e.toCardId]) degree.set(id, (degree.get(id) ?? 0) + 1);
    const knot = bundle.canvasEdges[0].fromCardId;
    expect(bundle.canvasEdges.slice(0, EDGE_KNOT_DEGREE).every((e) => e.fromCardId === knot)).toBe(true);
    expect(degree.get(knot)).toBeGreaterThanOrEqual(EDGE_KNOT_DEGREE);
    // the knot lies in the middle of the load (the culling at „Einpassen“ mounts it)
    const k = cards.get(knot)!;
    expect(Math.abs(k.x - 4160)).toBeLessThan(1000);
    expect(Math.abs(k.y - 4000)).toBeLessThan(1000);
    // colours, labels and both ends are mixed in
    expect(bundle.canvasEdges.some((e) => e.colorKey)).toBe(true);
    expect(bundle.canvasEdges.some((e) => e.label)).toBe(true);
    expect(bundle.canvasEdges.some((e) => e.ends === 'both')).toBe(true);
    expect(bundle.canvasEdges.some((e) => e.ends === 'none')).toBe(true);
  });

  it('without links none; on the 12 cards of the default pinboard as many as there are neighbour pairs; 0 or one card none', () => {
    expect(buildSeed({ ...base, weeks: 2, cols: 2, perCell: 4 }).canvasEdges).toEqual([]);
    const small = buildSeed({ ...base, weeks: 2, cols: 2, perCell: 4, links: 12 });
    expect(small.canvasEdges).toHaveLength(12 + EDGE_KNOT_DEGREE);
    const many = buildSeed({ ...base, weeks: 2, cols: 2, perCell: 4, links: 1000 });
    expect(many.canvasEdges.length).toBeLessThan(12 * 4);
    expect(edgeLoad(5, { seed: 1, now: 0, cards: [] })).toEqual([]);
    expect(edgeLoad(5, { seed: 1, now: 0, cards: small.canvasCards.slice(0, 1) })).toEqual([]);
    expect(edgeLoad(0, { seed: 1, now: 0, cards: small.canvasCards }).length).toBe(EDGE_KNOT_DEGREE);
  });
});

describe('cards too close for a line (R13-Z0-B4)', () => {
  it('closer than EDGE_MIN_GAP on every axis – touching, overlapping, a lifted card grown to its neighbour – no line; 12 apart a line', () => {
    expect(EDGE_MIN_GAP).toBe(2 * EDGE_GAP);
    // 4 apart side by side: the ends would cross (x1 206 > x2 198) – length 0, nothing drawn, no hit
    const near = edgeBetween(r(0, 0), r(204, 0));
    expect(near.x1).toBeGreaterThan(near.x2);
    expect(near.length).toBe(0);
    expect(trimmedLine(near, false, true).length).toBe(0);
    expect(headLength(near.length, 1)).toBe(0);
    expect(labelFits(near.length, 1)).toBe(false);
    expect(edgeAt([{ edge: 'near', geometry: near }], near.mx, near.my, 50)).toBeUndefined();
    // overlapping: no line either
    expect(edgeBetween(r(0, 0), r(100, 50)).length).toBe(0);
    // exactly 12 apart: the ends meet (a line of no length); 16 apart (the snapping's gap) a line of 4
    expect(edgeBetween(r(0, 0), r(212, 0)).length).toBe(0);
    expect(edgeBetween(r(0, 0), r(216, 0)).length).toBe(4);
    // diagonal: the larger gap counts (24 below, 3 aside → bottom and top, shown)
    expect(edgeBetween(r(0, 0), r(203, 124)).length).toBeGreaterThan(0);
  });
});

describe('drawing a connection (requirement 4, Z-E3)', () => {
  it('the draft starts at the side that faces the pointer, 6 before its middle, and ends at the pointer', () => {
    expect(draftGeometry(0, 0, 200, 100, 500, 50)).toMatchObject({ x1: 206, y1: 50, x2: 500, y2: 50, length: 294 });
    expect(draftGeometry(0, 0, 200, 100, 100, -300)).toMatchObject({ x1: 100, y1: -6, x2: 100, y2: -300 });
    expect(draftGeometry(0, 0, 200, 100, -80, 60)).toMatchObject({ x1: -6, y1: 50 });
    const g = draftGeometry(0, 0, 200, 100, 100, 400);
    expect([g.x1, g.y1]).toEqual([100, 106]);
    expect(g.angle).toBeCloseTo(Math.PI / 2, 12);
  });

  it('the card under a point: the topmost in paint order (the last), -1 on free space; edges count as inside', () => {
    const list = [r(0, 0, 100, 100), r(50, 50, 100, 100)];
    expect(rectIndexAt(list, 75, 75)).toBe(1);
    expect(rectIndexAt(list, 10, 10)).toBe(0);
    expect(rectIndexAt(list, 150, 150)).toBe(1);
    expect(rectIndexAt(list, 400, 10)).toBe(-1);
    expect(rectIndexAt([], 0, 0)).toBe(-1);
  });

  it('a new connection: arrow at the end, no label, no colour, its id from the pinboard and the pair either way round', () => {
    const e = newEdge('cv', 'a', 'b', 42);
    expect(e).toEqual({ id: canvasEdgeId('cv', 'a', 'b'), canvasId: 'cv', fromCardId: 'a', toCardId: 'b', ends: 'end', createdAt: 42, updatedAt: 42 });
    expect(newEdge('cv', 'b', 'a', 1).id).toBe(e.id);
    expect(validateCanvasEdge(e)).toEqual([]);
  });

});

describe('choosing and changing a connection (requirement 5, Z-E4)', () => {
  it('a press hits the nearest line within the tolerance; beyond it, or past a short line, none', () => {
    const drawn = restingEdges([edge('ab', 'a', 'b'), edge('ac', 'a', 'c')], (id) => ({ a: r(0, 0), b: r(400, 0), c: r(0, 400) })[id], new Set());
    // ab runs at y 50 from x 206 to 394; ac at x 100 from y 106 to 394
    expect(edgeAt(drawn, 300, 57, 8)?.edge.id).toBe('ab');
    expect(edgeAt(drawn, 300, 59, 8)).toBeUndefined();
    expect(edgeAt(drawn, 300, 70, 22)?.edge.id).toBe('ab');
    expect(edgeAt(drawn, 104, 250, 8)?.edge.id).toBe('ac');
    expect(edgeAt(drawn, 420, 50, 8)).toBeUndefined();
    expect(edgeAt([], 0, 0, 100)).toBeUndefined();
  });

  // r14-pw (E27, L-78): the grips' bands of before GK4 again instead of the corner grip (überholt: r13-gk4 „ein Eckgriff, 24 px um
  // seine Mitte 10 px innen“); the free middle of a side with a connection is the arrow's (R13-GK4-B2)
  it('R13-Z0-B5 (r14-pw: the grips’ bands; R13-GK4-B2, -G1: the row above the card): a line never takes a press on a card’s own controls – its bands, its „⋯“ and an item card’s chip', () => {
    const a = r(0, 0);
    const drawn = restingEdges([edge('ab', 'a', 'b')], (id) => ({ a, b: r(400, 0) })[id], new Set());
    const mouse = { band: GRIP_BAND.mouse, heightGrip: true, arrows: 0, circle: false, menu: CARD_ROW.hit.mouse, chip: 0 };
    // the width band (12 px with a mouse, zoom 1): 6 px into the card and 6 px out – the line from a's right side (6 px out) lies
    // within a mouse's 8 px, but without a connection at that side the press is the grip's
    expect(edgeAt(drawn, 201, 50, 8)?.edge.id).toBe('ab');
    expect(onCardControls(201, 50, a, 1, mouse)).toBe(true);
    expect(onCardControls(205.9, 50, a, 1, mouse)).toBe(true);
    expect(onCardControls(207, 50, a, 1, mouse)).toBe(false);
    // the bottom band; R14-PW-B3 (L-78; überholt: „the corner beyond both is no grip“): the square below the bottom-right corner is
    // the width band's, with and without a bottom grip (to 6 px below the card with a mouse)
    expect(onCardControls(100, 105, a, 1, mouse)).toBe(true);
    expect(onCardControls(100, 107, a, 1, mouse)).toBe(false);
    expect(onCardControls(203, 98, a, 1, mouse)).toBe(true);
    expect([onCardControls(203, 105.9, a, 1, mouse), onCardControls(203, 106.1, a, 1, mouse)]).toEqual([true, false]);
    expect(onCardControls(203, 98, a, 1, { ...mouse, heightGrip: false })).toBe(true);
    expect(onCardControls(100, 105, a, 1, { ...mouse, heightGrip: false })).toBe(false);
    // a connection at the right side (E27): its middle ± 16 is the arrow's – the band in two pieces above and below
    const arrowRight = { ...mouse, arrows: ARROW_RIGHT };
    expect([onCardControls(201, 50, a, 1, arrowRight), onCardControls(201, 35, a, 1, arrowRight), onCardControls(201, 65, a, 1, arrowRight)]).toEqual([false, false, false]);
    expect([onCardControls(201, 33.9, a, 1, arrowRight), onCardControls(201, 66.1, a, 1, arrowRight), onCardControls(201, 93, a, 1, arrowRight)]).toEqual([true, true, true]);
    expect(onCardControls(100, 105, a, 1, arrowRight), 'the bottom band stays whole').toBe(true);
    // at the bottom side: the middle 84–116 free
    const arrowBottom = { ...mouse, arrows: ARROW_BOTTOM };
    expect([onCardControls(100, 100, a, 1, arrowBottom), onCardControls(83, 100, a, 1, arrowBottom), onCardControls(117, 100, a, 1, arrowBottom)]).toEqual([false, true, true]);
    // the „⋯“: its face 28 × 28 flush with the right edge, its bottom CARD_ROW.lift (7) above the card – the gap is the surface's
    expect(CARD_ROW.lift).toBe(7);
    expect(onCardControls(186, -7 - 14, a, 1, mouse)).toBe(true);
    expect(onCardControls(199.9, -34.9, a, 1, mouse)).toBe(true);
    expect([onCardControls(170, -21, a, 1, mouse), onCardControls(186, -5, a, 1, mouse), onCardControls(186, -36, a, 1, mouse), onCardControls(201, -21, a, 1, mouse)]).toEqual([false, false, false, false]);
    // an item card's chip (96 with its chevron) over the top-left corner on the same row; the middle of the top edge stays free
    const item = { ...mouse, chip: 96 };
    const wide = r(0, 0, 240);
    expect([onCardControls(2, -21, wide, 1, item), onCardControls(95.9, -21, wide, 1, item), onCardControls(100, -21, wide, 1, item)]).toEqual([true, true, false]);
    // touch at 50 %: the band 44 screen px (88 world), 22 px of it inside the card's right edge, a quarter of its 50-px height
    // inside the bottom (as before GK4)
    const touch = { band: GRIP_BAND.touch, heightGrip: true, arrows: 0, circle: false, menu: CARD_ROW.hit.touch, chip: 0 };
    expect([gripInset(GRIP_BAND.touch, 200 * 0.5), gripInset(GRIP_BAND.touch, 100 * 0.5), gripInset(GRIP_BAND.mouse, 20)]).toEqual([22, 12.5, 5]);
    expect([onCardControls(243, 40, a, 0.5, touch), onCardControls(245, 40, a, 0.5, touch)]).toEqual([true, false]);
    // R14-PW-B1: an item card's circle at its right – the band reaches in only 17 world units (8.5 px at 50 %) and 35.5 px out
    const circle = { ...touch, circle: true };
    expect([onCardControls(182, 40, a, 0.5, touch), onCardControls(182, 40, a, 0.5, circle), onCardControls(184, 40, a, 0.5, circle)]).toEqual([true, false, true]);
    expect([onCardControls(270, 40, a, 0.5, circle), onCardControls(272, 40, a, 0.5, circle)]).toEqual([true, false]);
    expect([onCardControls(100, 162, a, 0.5, touch), onCardControls(100, 164, a, 0.5, touch)]).toEqual([true, false]);
    // the „⋯“'s hit of 44 at the touch: 8 px (16 world units at 50 %) beyond the right edge, 16 px above the face, the face flush
    expect([onCardControls(215, -60, a, 0.5, touch), onCardControls(130, -60, a, 0.5, touch), onCardControls(150, -100, a, 0.5, touch), onCardControls(217, -60, a, 0.5, touch)]).toEqual([true, true, true, false]);
    expect([onCardControls(150, -12, a, 0.5, touch), onCardControls(150, -103, a, 0.5, touch), onCardControls(127, -60, a, 0.5, touch)]).toEqual([false, false, false]);
    // nothing shown, nothing kept
    expect(onCardControls(201, 50, a, 1, { band: 0, heightGrip: true, arrows: 0, circle: false, menu: 0, chip: 0 })).toBe(false);
  });

  it('R13-GK4-G1 (Leitung 2026-11-15): the item card’s chip ends before the free middle of the top edge – else without its chevron, else below the card', () => {
    // 240 px: the middle ± 16 leaves 104 px at the left
    expect([fieldChipPlace(240, 96), fieldChipPlace(240, 104), fieldChipPlace(240, 105)]).toEqual(['full', 'full', 'compact']);
    expect([fieldChipPlace(240, 122), fieldChipPlace(240, 123)]).toEqual(['compact', 'below']);
    // the least item card (160) at 100 %: 64 px – the week chip (96, without its chevron 78) goes below
    expect(fieldChipPlace(160, 96)).toBe('below');
    expect(fieldChipPlace(160, 0), 'not measured yet: above').toBe('full');
    // below the card at the left: its hit as high as the „⋯“'s, CARD_ROW.lift below the card
    const item = { band: 0, heightGrip: false, arrows: 0, circle: true, menu: CARD_ROW.hit.mouse, chip: 96 };
    const narrow = r(0, 0, 160);
    expect([onCardControls(10, 100 + 7 + 14, narrow, 1, item), onCardControls(10, -21, narrow, 1, item), onCardControls(80, 121, narrow, 1, item)]).toEqual([true, false, false]);
    const wide = r(0, 0, 240);
    expect(onCardControls(10, -21, wide, 1, { ...item, chip: 110 }), '240: the day chip without its chevron, above').toBe(true);
    expect(onCardControls(95, -21, wide, 1, { ...item, chip: 110 }), 'its chevron’s place is free').toBe(false);
  });

  it('a label: one line, trimmed, at most 80 whole characters; empty or blank = none', () => {
    expect(edgeLabelValue('  hängt ab von  ')).toBe('hängt ab von');
    expect(edgeLabelValue('zwei\nZeilen\r\n\tund  Tab')).toBe('zwei Zeilen und Tab');
    expect(edgeLabelValue('')).toBeUndefined();
    expect(edgeLabelValue(' \n ')).toBeUndefined();
    const long = '😀'.repeat(90);
    expect(Array.from(edgeLabelValue(long)!)).toHaveLength(80);
    expect(edgeLabelValue(`${'a'.repeat(79)} b`)).toBe('a'.repeat(79));
    expect(validateCanvasEdge({ ...newEdge('cv', 'a', 'b', 0), label: edgeLabelValue(long) })).toEqual([]);
  });

  it('a changed connection gets a new revision; no label or colour leaves no empty field', () => {
    const e = { ...newEdge('cv', 'a', 'b', 100), label: 'x', colorKey: 'green' as const };
    const label = editedEdge(e, { label: undefined }, 50);
    expect(label.updatedAt).toBe(101);
    expect('label' in label).toBe(false);
    expect(editedEdge(e, { colorKey: undefined }, 500)).not.toHaveProperty('colorKey');
    const back = editedEdge(e, { fromCardId: 'b', toCardId: 'a' }, 300);
    expect([back.fromCardId, back.toCardId, back.id, back.updatedAt]).toEqual(['b', 'a', e.id, 300]);
  });

  it('words for a screen reader and the ends of a `.canvas` file (Z-E4, Z-E7)', () => {
    expect(edgeAccessibleName('Einkauf', 'Plan')).toBe('Verbindung von „Einkauf“ nach „Plan“');
    expect(edgeAccessibleName('A', 'B', 'hängt ab')).toBe('Verbindung von „A“ nach „B“, „hängt ab“');
    expect(canvasFileEnds('end')).toEqual({ fromEnd: 'none', toEnd: 'arrow' });
    expect(canvasFileEnds('both')).toEqual({ fromEnd: 'arrow', toEnd: 'arrow' });
    expect(canvasFileEnds('none')).toEqual({ fromEnd: 'none', toEnd: 'none' });
  });
});

describe('cards and connections (requirement 6, Z-E5)', () => {
  it('removed cards take their connections: one edit each, before → nothing', () => {
    const list = [edge('ab', 'a', 'b'), edge('bc', 'b', 'c'), edge('cd', 'c', 'd')];
    expect(edgeRemovalEdits(list, new Set(['b']))).toEqual([
      { id: 'ab', before: list[0], after: null },
      { id: 'bc', before: list[1], after: null },
    ]);
    expect(edgeRemovalEdits(list, new Set(['x']))).toEqual([]);
  });

  it('a card put in another one’s place takes its connections (new ids from the pairs); a duplicate or a loop is dropped', () => {
    const ab = newEdge('cv', 'note', 'b', 1);
    const cn = { ...newEdge('cv', 'c', 'note', 1), label: 'L' };
    const loop = newEdge('cv', 'note', 'item', 1);
    const dup = newEdge('cv', 'b', 'note', 1);
    const kept = newEdge('cv', 'item', 'b', 1);
    const edits = retargetedEdgeEdits([ab, cn, loop, kept], 'note', 'item', 9);
    expect(edits.filter((e) => e.after === null).map((e) => e.id)).toEqual([ab.id, cn.id, loop.id]);
    const made = edits.flatMap((e) => (e.after ? [e.after] : []));
    // ab → item–b exists already (kept): dropped; c → item keeps its label and direction; the loop is dropped
    expect(made).toEqual([{ ...cn, id: canvasEdgeId('cv', 'c', 'item'), toCardId: 'item', createdAt: 9, updatedAt: 9 }]);
    expect(retargetedEdgeEdits([kept, dup], 'x', 'y', 9)).toEqual([]);
  });
});
