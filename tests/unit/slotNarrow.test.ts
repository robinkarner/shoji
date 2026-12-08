// r13-u9 (Auftrag runde13-oberflaeche Paket U9 Anf. 2, 3 and 6; Robin N073 question 16, U-E13): empty compartments are narrow
// rows at rest; while a card is dragged only the target cell opens its empty compartments to the drop height, from the compartment
// under the pointer on (at the lift the source cell, from the card's own compartment on – R13-U9-B2 looked at); no row gets
// shorter during the drag and the target never flees. Since r13-k2 (K-E2, AS-32 (b) Robin N094) only the lift opens frames (the
// source cell, from the card's own on); entering any other cell only the frame under the pointer takes the gap, every other empty
// frame stays a narrow row, and a target change within a cell holds what lies above it (holdFramesAboveTarget, tests/unit/boardHolds.test.ts).
// - layoutCell: an empty frame is SLOT_EMPTY_H at rest whatever its label, a frame with cards as before; with an opening only the
//   frames from openFrom on open (26 px with the mouse, the 44-px band at the touch); a folded „Done“ is a narrow row (44 px at
//   the touch) and opens like the others.
// - moveItemInRows: only the target cell carries the opening – the source cell and every other cell stay narrow.
// - slotOpenFrom / holdRowAtLeast: the rules the board controller (useBoardDrag.relayout, holdTargetRow) applies per target.
// - The controller's decision loop (as in tests/unit/slotLiftPlace.test.ts): into a cell of seven compartments from the side at
//   each compartment – the compartment under the pointer at the entry is the target and stays it, its top does not move, nothing
//   flips back; straight down through the cell and on into the next week, no row ever gets shorter and the next week's top does
//   not move up; the drop spot names the compartment under the pointer; lifted out of a compartment and moved within the cell,
//   the compartment left keeps the drop height.

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import {
  CELL_FOOTER_ADD,
  CELL_FOOTER_ADD_TOUCH,
  foldHeight,
  freeBandReserve,
  layoutCell,
  SLOT_EMPTY_H,
  SLOT_GAP,
  SLOT_INSET,
  SLOT_MIN_H,
  SLOT_OPEN_H_TOUCH,
  slotOpenHeight,
} from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { holdFramesAboveTarget, holdRowAtLeast, isRemovalMove, type LayoutParams, type MoveSpec, moveItemInRows, relayoutAffected, removalMove, slotOpenFrom } from '../../src/core/layout/relayoutWorklet';
import { boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, slotBand, ZONE_HERE } from '../../src/core/physics/hitTest';

const W = 460;

describe('r13-u9: layoutCell – narrow empty compartments, the opening of the target cell', () => {
  it('at rest an empty compartment is SLOT_EMPTY_H (20 px), whatever its label; one with cards as before', () => {
    expect(SLOT_EMPTY_H).toBe(20);
    const r = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 1, 0, 0], [58, 58, 58]);
    expect(r.frameHs).toEqual([SLOT_EMPTY_H, 58, SLOT_EMPTY_H]);
    expect(r.frameYs[1]).toBe(r.frameYs[0] + SLOT_EMPTY_H + SLOT_GAP);
    expect(r.frameYs[2]).toBe(r.frameYs[1] + 58 + SLOT_GAP);
    // a card taller than the label: the frame holds it with its inset, as before
    expect(layoutCell([60], W, 2, 8, CELL_FOOTER_ADD, [1, 0], [26]).frameHs).toEqual([60 + 2 * SLOT_INSET]);
  });

  it('the opening: from openFrom on every empty compartment takes the drop height – 26 with the mouse, the 44-px band at the touch', () => {
    expect(slotOpenHeight(false)).toBe(SLOT_MIN_H);
    expect(slotOpenHeight(true)).toBe(SLOT_OPEN_H_TOUCH);
    expect(SLOT_OPEN_H_TOUCH + SLOT_GAP).toBe(44);
    for (const touch of [false, true]) {
      const h = slotOpenHeight(touch);
      // seven compartments, the third holds a card; open from the second
      const r = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 1, 0, 0, 0, 0, 0], undefined, 0, 0, 1, h);
      expect(r.frameHs).toEqual([SLOT_EMPTY_H, h, 44 + 2 * SLOT_INSET, h, h, h, h]);
      // nothing above openFrom moves: the first two frames stand where they stand at rest
      const rest = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 1, 0, 0, 0, 0, 0]);
      expect(r.frameYs.slice(0, 2)).toEqual(rest.frameYs.slice(0, 2));
      expect(rest.frameHs).toEqual([SLOT_EMPTY_H, SLOT_EMPTY_H, 44 + 2 * SLOT_INSET, SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H]);
    }
  });

  it('a folded „Done“ (foldH) is a narrow row with the mouse, the 44-px target at the touch, and opens like the others', () => {
    expect([foldHeight(false), foldHeight(true)]).toEqual([SLOT_EMPTY_H, 44]);
    const r = layoutCell([], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 0, 0], [26, 26, 46], 0, 0, -1, SLOT_MIN_H, foldHeight(false));
    expect(r.frameHs).toEqual([SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H]);
    expect(layoutCell([], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 0, 0], [26, 26, 46], 0, 0, -1, SLOT_MIN_H, foldHeight(true)).frameHs).toEqual([SLOT_EMPTY_H, SLOT_EMPTY_H, 44]);
    const open = layoutCell([], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 0, 0], [26, 26, 46], 0, 0, 0, 40, foldHeight(false));
    expect(open.frameHs).toEqual([40, 40, 40]);
    // the touch's folded row is taller than the opening: it keeps its 44
    expect(layoutCell([], W, 2, 8, CELL_FOOTER_ADD, [0, 0, 0, 0], undefined, 0, 0, 0, 40, foldHeight(true)).frameHs).toEqual([40, 40, 44]);
  });
});

// --- board fixture: c1 with seven compartments (W41: two hold a card), c2 plain with the dragged card x; W42 below alike -------

const W41 = '2026-W41';
const W42 = '2026-W42';
const SEVEN = 7;

function input(touch: boolean): BoardLayoutInput {
  const x: CardMeasure = { id: 'x', titleLines: 1, hasMeta: false };
  const card = (id: string): CardMeasure => ({ id, titleLines: 1, hasMeta: false });
  return {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }],
    cellFooter: touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    slotMinHeights: { c1: Array.from({ length: SEVEN }, () => (touch ? 38 : SLOT_MIN_H)) },
    weeks: [
      // W41 c1: Di and Fr hold a card; c2: the dragged card and two more below it (c2 is the row's tallest cell at rest)
      { week: W41, cells: { c1: [card('a'), card('b')], c2: [x, card('p'), card('q'), card('r')] }, sections: { c1: [0, 1, 0, 0, 1, 0, 0, 0] } },
      { week: W42, cells: { c1: [card('c')], c2: [card('s')] }, sections: { c1: [1, 0, 0, 0, 0, 0, 0, 0] } },
    ],
  };
}

function fullView(layout: BoardLayout): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, ci) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[ci] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  return { geometry, targets, rows };
}

interface Ctx {
  base: BoardLayout;
  params: LayoutParams;
  baseHeights: number[];
  rest: DragView;
  height: number;
  reserve: number;
  openH: number;
}

interface Sim {
  move: MoveSpec | null;
  view: DragView;
  spot: DropSpot;
  held: readonly number[];
}

function context(touch: boolean): Ctx {
  const inp = input(touch);
  const base = computeBoardLayout(inp);
  const m = DENSITY[inp.density];
  const params = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap, cellFooter: inp.cellFooter };
  return { base, params, baseHeights: base.rows.map((r) => r.height), rest: fullView(base), height: cardHeight(1, false, 'comfortable'), reserve: freeBandReserve(touch), openH: slotOpenHeight(touch) };
}

const cellOf = (v: DragView, week: string, col: string) => v.geometry.cells.findIndex((c) => c.week === week && c.columnId === col);

function start(ctx: Ctx): Sim {
  const src = cellOf(ctx.rest, W41, 'c2');
  return { move: null, view: ctx.rest, spot: { zone: -1, anchor: ZONE_HERE, cell: src, section: 0, index: 0 }, held: ctx.baseHeights };
}

/** The controller's holdTargetRow (useBoardDrag): the row of a target in a cell with compartments keeps its height. */
function holdLeft(s: Sim): readonly number[] {
  const prev = s.move;
  if (prev === null || isRemovalMove(prev)) return s.held;
  const g = s.view.geometry;
  const left = g.cells.find((c) => c.week === prev.toWeek && c.columnId === prev.toColumnId);
  return left && left.sections !== undefined ? holdRowAtLeast(s.held, g.rowHeights, left.rowIndex) : s.held;
}

/** One decision of the controller at the pointer (px, py) – the ghost's centre on the pointer; no delete zone (zones off). */
function decide(ctx: Ctx, s: Sim, px: number, py: number): Sim {
  const g = s.view.geometry;
  const t = boardDropSpot(px, py, px, py, g.cells, null, -1, s.spot, HYSTERESIS_PX, 26, s.view.targets, 'x', INSERT_DEADZONE_PX, false);
  if (t.cell < 0 || (t.cell === s.spot.cell && t.section === s.spot.section && t.index === s.spot.index)) return s;
  const c = g.cells[t.cell];
  const held = holdLeft(s);
  // r13-k2 (K-E2): entering a cell opens none; within it the frames above the target hold (holdFramesAboveTarget)
  const openFrom = c.sections !== undefined ? slotOpenFrom(s.move, c.week, c.columnId, t.section) : -1;
  const bare: MoveSpec = { itemId: 'x', height: ctx.height, fromWeek: W41, fromColumnId: 'c2', toWeek: c.week, toColumnId: c.columnId, toSection: t.section, toIndex: t.index, holdHeights: held, freeReserve: ctx.reserve, openFrom, openH: ctx.openH };
  const next = c.sections !== undefined ? holdFramesAboveTarget(ctx.base.models, s.move, bare, ctx.params) : bare;
  const delta = relayoutAffected(ctx.base.models, ctx.baseHeights, s.move, next, ctx.params, ctx.base.cellX);
  return { move: next, view: applyRelayoutDelta(s.view, delta, ctx.base.models, 'x'), spot: t, held };
}

describe('r13-u9: only the target cell opens', () => {
  it('moveItemInRows gives the opening to the target cell alone – the source and every other cell stay narrow', () => {
    const ctx = context(false);
    const move: MoveSpec = { itemId: 'b', height: ctx.height, fromWeek: W41, fromColumnId: 'c1', toWeek: W42, toColumnId: 'c1', toSection: 3, toIndex: 0, openFrom: 2, openH: SLOT_MIN_H };
    const rows = moveItemInRows(ctx.base.models, move);
    const src = rows[0].cells[0];
    const dst = rows[1].cells[0];
    expect(src.openFrom).toBeUndefined();
    expect(dst.openFrom).toBe(2);
    expect(rows[1].cells[1]).toBe(ctx.base.models[1].cells[1]); // untouched cells keep their reference
    const delta = relayoutAffected(ctx.base.models, ctx.baseHeights, null, move, ctx.params, ctx.base.cellX);
    const view = applyRelayoutDelta(ctx.rest, delta, ctx.base.models, 'b');
    const a = view.geometry.cells[cellOf(view, W41, 'c1')];
    const b = view.geometry.cells[cellOf(view, W42, 'c1')];
    // the source: its frame of „Fr“ lost the card – a narrow row now, like every other empty one there
    expect(a.frameHs).toEqual([SLOT_EMPTY_H, a.frameHs![1], SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H, SLOT_EMPTY_H]);
    // the target: Mo holds its card, Di stays narrow (above openFrom), Mi on open, Do takes the dragged card
    expect(b.frameHs![1]).toBe(SLOT_EMPTY_H);
    expect(b.frameHs![2]).toBe(SLOT_MIN_H);
    expect(b.frameHs![3]).toBe(ctx.height + 2 * SLOT_INSET);
    expect(b.frameHs!.slice(4)).toEqual([SLOT_MIN_H, SLOT_MIN_H, SLOT_MIN_H]);
  });

  it('the lift (the source cell as the first target) opens its empty frames below the card’s own; on within the cell the one left keeps the drop height', () => {
    for (const touch of [false, true]) {
      const mode = touch ? 'touch' : 'mouse';
      const ctx = context(touch);
      // the card „a“ in Di of W41 c1 is lifted: the controller lays the source out as the first target (openSourceBand)
      const from = slotOpenFrom(null, W41, 'c1', 1, true);
      expect(from).toBe(1);
      const lift: MoveSpec = { itemId: 'a', height: ctx.height, fromWeek: W41, fromColumnId: 'c1', toWeek: W41, toColumnId: 'c1', toSection: 1, toIndex: 0, freeReserve: ctx.reserve, openFrom: from, openH: ctx.openH };
      const lifted = applyRelayoutDelta(ctx.rest, relayoutAffected(ctx.base.models, ctx.baseHeights, null, lift, ctx.params, ctx.base.cellX), ctx.base.models, 'a');
      const c = cellOf(lifted, W41, 'c1');
      const at = lifted.geometry.cells[c].frameHs!;
      expect(at[0], `${mode}: Mo above stays narrow`).toBe(SLOT_EMPTY_H);
      expect(at[1], `${mode}: Di holds the card`).toBe(ctx.height + 2 * SLOT_INSET);
      expect(at.slice(2, 4), `${mode}: Mi and Do below open`).toEqual([ctx.openH, ctx.openH]);
      // on into Mi: the range stays from Di – Di (left) keeps the drop height instead of a narrow row
      const next: MoveSpec = { ...lift, toSection: 2, openFrom: slotOpenFrom(lift, W41, 'c1', 2) };
      expect(next.openFrom).toBe(1);
      const moved = applyRelayoutDelta(lifted, relayoutAffected(ctx.base.models, ctx.baseHeights, lift, next, ctx.params, ctx.base.cellX), ctx.base.models, 'a');
      const hs = moved.geometry.cells[c].frameHs!;
      expect(hs[1], `${mode}: Di (left) keeps the drop height`).toBe(ctx.openH);
      expect(hs[2], `${mode}: Mi holds the card`).toBe(ctx.height + 2 * SLOT_INSET);
    }
  });

  it('slotOpenFrom (r13-k2, K-E2): the lift its own compartment; within that cell the topmost reached; entering any other cell none', () => {
    const into = (section: number, openFrom?: number): MoveSpec => ({ itemId: 'x', height: 40, fromWeek: W41, fromColumnId: 'c2', toWeek: W42, toColumnId: 'c1', toSection: section, toIndex: 0, openFrom });
    expect(slotOpenFrom(null, W42, 'c1', 4, true)).toBe(4); // the lift's own target (openSourceBand)
    expect(slotOpenFrom(null, W42, 'c1', 4)).toBe(-1); // entering a cell: no frame opens before the pointer reaches it
    expect(slotOpenFrom(into(4, 4), W42, 'c1', 2)).toBe(2);
    expect(slotOpenFrom(into(2, 2), W42, 'c1', 5)).toBe(2);
    expect(slotOpenFrom(into(2, 2), W41, 'c1', 5)).toBe(-1); // another cell
    expect(slotOpenFrom(into(2), W42, 'c1', 5)).toBe(-1); // no opening before
    expect(slotOpenFrom(into(2, -1), W42, 'c1', 5)).toBe(-1);
    expect(slotOpenFrom(removalMove('x', 40, W41, 'c2', []), W42, 'c1', 6)).toBe(-1);
  });

  it('holdRowAtLeast raises only the row named, never lowers one, and returns the same hold when nothing grows', () => {
    const hold = [100, 200, 300];
    expect(holdRowAtLeast(hold, [100, 180, 300], 1)).toBe(hold);
    expect(holdRowAtLeast(hold, [100, 250, 300], 1)).toEqual([100, 250, 300]);
    expect(holdRowAtLeast(hold, [90, 250, 280], 1)).toEqual([100, 250, 300]);
    expect(holdRowAtLeast(hold, [100, 250, 300], -1)).toBe(hold);
    expect(holdRowAtLeast([], [100, 250], 1)).toEqual([0, 250]);
  });
});

describe('r13-u9: the target never flees, no row gets shorter (the controller’s decision loop)', () => {
  for (const touch of [false, true]) {
    const mode = touch ? 'touch' : 'mouse';

    it(`${mode}: from the side into each compartment – it is the target at once, its top stays, nothing flips back`, () => {
      const ctx = context(touch);
      const c1 = cellOf(ctx.rest, W41, 'c1');
      const lc = ctx.rest.geometry.cells[c1];
      const t = ctx.rest.targets.x;
      const p0 = { x: t.x + t.w / 2, y: ctx.rest.rows[W41].top + t.y + t.h / 2 };
      for (let k = 0; k < SEVEN; k++) {
        const band = [0, 0];
        slotBand(lc, k, band);
        const y = (band[0] + band[1]) / 2;
        const restTop = lc.frameYs![k];
        let s = start(ctx);
        // up or down inside c2 to the compartment's height, then sideways over into c1
        for (let i = 1; i <= 10; i++) s = decide(ctx, s, p0.x, p0.y + ((y - p0.y) * i) / 10);
        const seen: string[] = [];
        for (let i = 1; i <= 30; i++) {
          s = decide(ctx, s, p0.x + ((lc.x + lc.w / 2 - p0.x) * i) / 30, y);
          const at = s.spot.cell === c1 ? `Fach ${s.spot.section}` : `cell ${s.spot.cell}`;
          if (seen[seen.length - 1] !== at) seen.push(at);
        }
        // the first compartment of c1 the target names is the one under the pointer, and it stays it
        expect(seen.filter((w) => w.startsWith('Fach')), `${mode}, into ${k}: ${seen.join(' → ')}`).toEqual([`Fach ${k}`]);
        const now = s.view.geometry.cells[c1];
        expect(now.frameYs![k], `${mode}, into ${k}: its top`).toBe(restTop);
        // held there, the decision settles (no flip-flop)
        for (let i = 0; i < 4; i++) s = decide(ctx, s, lc.x + lc.w / 2, y);
        expect(s.spot.section).toBe(k);
        // every other empty frame stays a narrow row – above and, since r13-k2 (K-E2), below it too (none opens before the
        // pointer reaches it)
        for (let q = 0; q < SEVEN; q++) if (q !== k && now.sections![q] === 0) expect(now.frameHs![q]).toBe(SLOT_EMPTY_H);
      }
    });

    it(`${mode}: straight down through the cell and on into the next week – no row gets shorter, the next week does not move up`, () => {
      const ctx = context(touch);
      const c1 = cellOf(ctx.rest, W41, 'c1');
      const lc = ctx.rest.geometry.cells[c1];
      const x = lc.x + lc.w / 2;
      let s = start(ctx);
      const t = ctx.rest.targets.x;
      const p0 = { x: t.x + t.w / 2, y: ctx.rest.rows[W41].top + t.y + t.h / 2 };
      // up inside c2 to the top of the row, over into c1's first compartment
      for (let i = 1; i <= 10; i++) s = decide(ctx, s, p0.x, p0.y + ((lc.y + 6 - p0.y) * i) / 10);
      for (let i = 1; i <= 20; i++) s = decide(ctx, s, p0.x + ((x - p0.x) * i) / 20, lc.y + 6);
      expect(s.spot.cell).toBe(c1);
      expect(s.spot.section).toBe(0);
      // entered at the first compartment (r13-k2: only it takes the gap, the frames below stay narrow until the pointer reaches them)
      let heights = s.view.geometry.rowHeights.slice();
      const order: number[] = [0];
      let y = lc.y + 6;
      let w42Top = s.view.geometry.rowTops[1];
      while (y < s.view.geometry.rowTops[1] + 40) {
        y += 2;
        const before = s.view.geometry;
        s = decide(ctx, s, x, y);
        const g = s.view.geometry;
        for (let r = 0; r < g.rowHeights.length; r++) expect(g.rowHeights[r], `${mode} at ${y}: row ${r}`).toBeGreaterThanOrEqual(heights[r]);
        heights = g.rowHeights.slice();
        if (s.spot.cell === c1 && s.spot.section !== order[order.length - 1]) order.push(s.spot.section);
        // once the pointer is in the next week, its top stays where the pointer met it
        if (y >= before.rowTops[1]) {
          expect(g.rowTops[1], `${mode} at ${y}: the next week's top`).toBeGreaterThanOrEqual(w42Top);
        }
        w42Top = g.rowTops[1];
      }
      // every compartment on the way, in order, then „Allgemein“ (the section after the frames)
      expect(order.slice(0, SEVEN)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      expect(s.view.geometry.cells[s.spot.cell].week).toBe(W42);
    });

    it(`${mode}: the drop spot names the compartment under the pointer – an empty one opened in the target cell`, () => {
      const ctx = context(touch);
      const c42 = cellOf(ctx.rest, W42, 'c1');
      const lc = ctx.rest.geometry.cells[c42];
      let s = start(ctx);
      const t = ctx.rest.targets.x;
      const p0 = { x: t.x + t.w / 2, y: ctx.rest.rows[W41].top + t.y + t.h / 2 };
      const band = [0, 0];
      slotBand(lc, 5, band);
      const goal = { x: lc.x + lc.w / 2, y: (band[0] + band[1]) / 2 };
      // down inside c2 into the next week, then sideways into Sa of W42
      for (let i = 1; i <= 20; i++) s = decide(ctx, s, p0.x, p0.y + ((goal.y - p0.y) * i) / 20);
      for (let i = 1; i <= 20; i++) s = decide(ctx, s, p0.x + ((goal.x - p0.x) * i) / 20, goal.y);
      expect(s.spot).toMatchObject({ cell: c42, section: 5, index: 0 });
      expect(s.move).toMatchObject({ toWeek: W42, toColumnId: 'c1', toSection: 5, toIndex: 0 });
      // the card's place is drawn in that compartment: its target lies inside the frame
      const now = s.view.geometry.cells[c42];
      const slot = s.view.targets.x;
      expect(slot.week).toBe(W42);
      expect(slot.y).toBeGreaterThanOrEqual(now.frameYs![5]);
      expect(slot.y + slot.h).toBeLessThanOrEqual(now.frameYs![5] + now.frameHs![5]);
    });
  }
});
