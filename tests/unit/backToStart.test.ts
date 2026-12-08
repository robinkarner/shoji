// r14-na (Auftrag runde14-1.0.2-teil-a, Paket NA Anf. 2 and 4 (b); R14-L2; Robin N222 „eindeutige Fehler … gleich verbessern“):
// a lifted card dragged past its neighbour and back to exactly where it started lands at its place – no reorder, so no
// „Umsortiert“ in the undo. Before: the probe of r14-gf3's Prüfung 1 (80 px away and back: „Umsortiert“, 30 px: right). The cause,
// shown here in the counter case: the insertion rule compares the ghost's centre (board) or the finger (phone) with the
// neighbours' middles as they stand NOW; past the next card that card moved up into the lifted card's place, its middle exactly
// at the card's start centre (same height: the dead zone kept the swap) or above it (a lower card: the rule itself kept it). The
// cure in the core: over its own place the card takes its own index first (hitTest backAtStart via boardDropSpot `start`; the
// phone's listHitTest with its source). The board's controller loop as in boardHolds.test.ts (relayout on each target change,
// geometry patched as the UI thread does it), the phone's as in listHolds.test.ts.

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, freeBandReserve, SLOT_MIN_H, slotOpenHeight } from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight, type Density } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { makeReflowSpec, reflowCardShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { holdFramesAboveTarget, type LayoutParams, type MoveSpec, relayoutAffected, slotOpenFrom } from '../../src/core/layout/relayoutWorklet';
import { backAtStart, boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, type StartPlace, ZONE_HERE } from '../../src/core/physics/hitTest';
import { listHitTest, type ListGeometry } from '../../src/core/physics/listHitTest';

const W = '2026-W48';
/** The probe's hand (probe-hinzurueck.spec.ts): 8-px steps away to `dist` and back to 0. */
const way = (dist: number): number[] => {
  const out: number[] = [];
  for (let s = 8; s < dist; s += 8) out.push(s);
  out.push(dist);
  for (let s = dist - 8; s > 0; s -= 8) out.push(s);
  out.push(0);
  return out;
};

// --- board ---------------------------------------------------------------------------------------------------------------------

interface Scene {
  touch: boolean;
  /** The lifted card's title lines and its neighbours' (column c1, in order). */
  lines: number[];
  /** Index of the lifted card in c1. */
  source: number;
  /** c1 has two compartments and the cards stand in the first. */
  frames: boolean;
}

interface Ctx {
  scene: Scene;
  base: BoardLayout;
  params: LayoutParams;
  height: number;
  view: DragView;
  move: MoveSpec | null;
  spot: DropSpot;
  start: StartPlace;
  centre: { x: number; y: number };
}

const ids = (s: Scene) => s.lines.map((_, i) => (i === s.source ? 'x' : `n${i}`));

function input(s: Scene): BoardLayoutInput {
  const cards: CardMeasure[] = s.lines.map((l, i) => ({ id: ids(s)[i], titleLines: l, hasMeta: true }));
  const frame = s.touch ? 38 : SLOT_MIN_H;
  return {
    viewportWidth: s.touch ? 820 : 1440,
    viewportHeight: s.touch ? 1180 : 900,
    inspectorWidth: 0,
    density: s.touch ? 'comfortable' : 'compact',
    // four columns: each narrower than two sub-columns need (468 px), the cards stand one below the other as in the probe's column
    settings: { stdColumnWidth: 300, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
    cellFooter: s.touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    ...(s.frames ? { slotMinHeights: { c1: [frame, frame] } } : {}),
    weeks: [{ week: W, cells: { c1: cards, c2: [{ id: 'o', titleLines: 1, hasMeta: true }], c3: [], c4: [] }, ...(s.frames ? { sections: { c1: [cards.length, 0, 0] } } : {}) }],
  };
}

function fullView(layout: BoardLayout): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, ci) => {
      for (const sl of cell.slots) targets[sl.itemId] = { x: layout.cellX[ci] + sl.x, y: sl.y, w: sl.width, h: sl.height, week: row.week };
    });
  });
  return { geometry, targets, rows };
}

/** The controller's relayout for a target (useBoardDrag.relayout): the MoveSpec, held frames within a cell with compartments. */
function relayout(ctx: Ctx, spot: DropSpot, lift: boolean): void {
  const g = ctx.view.geometry;
  const c = g.cells[spot.cell];
  const sectioned = c.sections !== undefined;
  const heights = ctx.base.rows.map((r) => r.height);
  const next: MoveSpec = {
    itemId: 'x',
    height: ctx.height,
    fromWeek: W,
    fromColumnId: 'c1',
    toWeek: c.week,
    toColumnId: c.columnId,
    toSection: spot.section,
    toIndex: spot.index,
    holdHeights: heights,
    freeReserve: freeBandReserve(ctx.scene.touch),
    openFrom: sectioned ? slotOpenFrom(ctx.move, c.week, c.columnId, spot.section, lift) : -1,
    openH: slotOpenHeight(ctx.scene.touch),
  };
  const spec = sectioned && !lift ? holdFramesAboveTarget(ctx.base.models, ctx.move, next, ctx.params) : next;
  const delta = relayoutAffected(ctx.base.models, heights, ctx.move, spec, ctx.params, ctx.base.cellX);
  ctx.view = applyRelayoutDelta(ctx.view, delta, ctx.base.models, 'x');
  ctx.move = spec;
  ctx.spot = spot;
}

/** The lift as tryLift does it: the rest geometry adopted, a cell with compartments laid out as its own target, the start place taken. */
function lift(scene: Scene): Ctx {
  const inp = input(scene);
  const base = computeBoardLayout(inp);
  const density: Density = inp.density;
  expect(base.columnWidth, 'one sub-column').toBeLessThan(468);
  const params: LayoutParams = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: DENSITY[density].rowMinHeight, cardGap: DENSITY[density].cardGap, cellFooter: inp.cellFooter };
  const view = fullView(base);
  const cell = view.geometry.cells.findIndex((c) => c.week === W && c.columnId === 'c1');
  const spot: DropSpot = { zone: -1, anchor: ZONE_HERE, cell, section: 0, index: scene.source };
  const ctx: Ctx = { scene, base, params, height: cardHeight(scene.lines[scene.source], true, density), view, move: null, spot, start: { cell: -1, section: -1, index: -1, x: 0, y: 0, w: 0, h: 0 }, centre: { x: 0, y: 0 } };
  if (scene.frames) relayout(ctx, spot, true);
  const t = ctx.view.targets.x;
  const top = ctx.view.rows[W].top + t.y;
  ctx.start = { cell, section: spot.section, index: scene.source, x: t.x, y: top, w: t.w, h: t.h };
  ctx.centre = { x: t.x + t.w / 2, y: top + t.h / 2 };
  return ctx;
}

/** The probe's way: the ghost's centre `dy` below its start (the pointer on it), one decision per step; the spots it took. */
function drag(scene: Scene, dist: number, sign: 1 | -1, withStart: boolean): { final: DropSpot; source: number; passed: boolean } {
  const ctx = lift(scene);
  let passed = false;
  for (const s of way(dist)) {
    const cx = ctx.centre.x;
    const cy = ctx.centre.y + sign * s;
    const g = ctx.view.geometry;
    const t = boardDropSpot(cx, cy, cx, cy, g.cells, null, -1, ctx.spot, HYSTERESIS_PX, 26, ctx.view.targets, 'x', INSERT_DEADZONE_PX, false, 0, withStart ? ctx.start : undefined);
    if (t.cell < 0 || (t.cell === ctx.spot.cell && t.section === ctx.spot.section && t.index === ctx.spot.index)) continue;
    if (t.index !== scene.source) passed = true;
    relayout(ctx, t, false);
  }
  return { final: ctx.spot, source: scene.source, passed };
}

// `dist`: far enough past the neighbour's middle (the probe's 80 px; the taller touch card – 80 px, its neighbour 62 – needs 112)
const SCENES: { name: string; scene: Scene; sign: 1 | -1; dist: number }[] = [
  { name: 'Maus, gleich hohe Kasterl, nach unten', scene: { touch: false, lines: [1, 1, 1], source: 0, frames: false }, sign: 1, dist: 80 },
  { name: 'Touch, gehobenes Kasterl höher als der Nachbar, nach unten', scene: { touch: true, lines: [2, 1, 1], source: 0, frames: false }, sign: 1, dist: 112 },
  { name: 'Maus, nach oben über den Nachbarn darüber', scene: { touch: false, lines: [1, 1, 1], source: 2, frames: false }, sign: -1, dist: 80 },
  { name: 'Touch, im Fach, nach unten', scene: { touch: true, lines: [1, 1, 1], source: 0, frames: true }, sign: 1, dist: 80 },
];

describe('R14-L2 board: past the neighbour and back to the start lands at its place (boardDropSpot with the start place)', () => {
  for (const { name, scene, sign, dist } of SCENES) {
    it(`${name}: ${dist} px weg und zurück – 0 Umsortierungen, 30 px – unverändert`, () => {
      const far = drag(scene, dist, sign, true);
      expect(far.passed, 'the way passed the neighbour (the gap moved)').toBe(true);
      expect(far.final.index, 'back at the start: the card\'s own index').toBe(scene.source);
      expect(far.final.section).toBe(0);
      const near = drag(scene, 30, sign, true);
      expect(near.final.index).toBe(scene.source);
    });
  }

  it('counter case (the rule before r14-na, no start place): the same way reorders – the cause of the probe', () => {
    // same height: the neighbour's middle stands exactly at the start centre, the dead zone keeps the swap
    expect(drag(SCENES[0].scene, 80, 1, false).final.index).toBe(1);
    // the lifted card taller: the neighbour's middle above the start centre, the rule alone keeps the swap
    expect(drag(SCENES[1].scene, SCENES[1].dist, 1, false).final.index).toBe(1);
    // upwards alike
    expect(drag(SCENES[2].scene, 80, -1, false).final.index).toBe(1);
  });

  it('backAtStart: only within the own cell and section, only over the place, none without a start', () => {
    const start: StartPlace = { cell: 3, section: 1, index: 2, x: 100, y: 200, w: 150, h: 48 };
    expect(backAtStart(3, 1, 120, 220, start)).toBe(true);
    expect(backAtStart(3, 1, 100, 200, start)).toBe(true);
    expect(backAtStart(3, 1, 250, 220, start)).toBe(false);
    expect(backAtStart(3, 1, 120, 248, start)).toBe(false);
    expect(backAtStart(3, 0, 120, 220, start)).toBe(false);
    expect(backAtStart(4, 1, 120, 220, start)).toBe(false);
    expect(backAtStart(3, 1, 120, 220, { ...start, cell: -1 })).toBe(false);
  });
});

// --- phone ---------------------------------------------------------------------------------------------------------------------

const SPACING = 8;
const OFFSET = 44;
/** One column (three cards; the lifted one in `heights` at `src`) and a second column below. */
function phone(heights: number[]): ListGeometry {
  const ys = heights.map((_, i) => heights.slice(0, i).reduce((a, h) => a + h + SPACING, 0));
  const first = OFFSET + ys[ys.length - 1] + heights[heights.length - 1] + 16;
  return { tops: [0, first + 20], heights: [first, 100], count: 2, listOffset: OFFSET, cardYs: [ys, [0]], cardHs: [heights, [48]], cardCounts: [heights.length, 1] };
}

function phoneDrag(heights: number[], src: number, grabFromTop: number, dist: number, sign: 1 | -1): { final: number; passed: boolean; neighbourAtFinger: boolean } {
  const g = phone(heights);
  const spec = (dst: number, idx: number): ReflowSpec => makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, src, dst, idx, heights[src], SPACING, 48);
  let cur = { section: 0, index: src };
  let s = spec(0, src);
  let passed = false;
  const y0 = OFFSET + g.cardYs[0][src] + grabFromTop;
  for (const d of way(dist)) {
    const hit = listHitTest(y0 + sign * d, g, s, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
    if (hit.section === cur.section && hit.index === cur.index) continue;
    if (hit.index !== src) passed = true;
    cur = hit;
    s = spec(hit.section, hit.index);
  }
  // with the swap shown: the neighbour that moved into the place has its middle at or above the finger at the start (the cause)
  const swapped = spec(0, sign === 1 ? src + 1 : src - 1);
  const n = sign === 1 ? src + 1 : src - 1;
  const mid = OFFSET + g.cardYs[0][n] + heights[n] / 2 + reflowCardShift(0, n, swapped);
  return { final: cur.index, passed, neighbourAtFinger: sign === 1 ? mid <= y0 : mid >= y0 };
}

describe('R14-L2 phone: past the neighbour and back to the start lands at its place (listHitTest with its source)', () => {
  const cases: { name: string; heights: number[]; src: number; grab: number; sign: 1 | -1 }[] = [
    { name: 'gleich hoch, in der Mitte gegriffen', heights: [48, 48, 48], src: 0, grab: 24, sign: 1 },
    { name: 'gehobenes höher, unten gegriffen', heights: [64, 48, 48], src: 0, grab: 50, sign: 1 },
    { name: 'nach oben, in der Mitte gegriffen', heights: [48, 48, 48], src: 2, grab: 24, sign: -1 },
  ];
  for (const c of cases) {
    it(`${c.name}: 80 px weg und zurück – 0 Umsortierungen, 30 px – unverändert`, () => {
      const far = phoneDrag(c.heights, c.src, c.grab, 80, c.sign);
      expect(far.passed, 'the way passed the neighbour').toBe(true);
      expect(far.neighbourAtFinger, 'the moved neighbour stood at or past the finger (why the rule alone kept the swap)').toBe(true);
      expect(far.final).toBe(c.src);
      expect(phoneDrag(c.heights, c.src, c.grab, 30, c.sign).final).toBe(c.src);
    });
  }
});
