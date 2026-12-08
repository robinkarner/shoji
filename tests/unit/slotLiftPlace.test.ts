// P13-B1 (early check of r12s/p13): the delete zones' lift places (P05-B1) and the compartments of a row's tallest cell. A card that
// was in one of the cell's frames on the way grows the cell; the zone's lift place then lay over the room below the frames, and
// moving down from a compartment landed on „Löschen“ instead of „ohne Fach“. Now a cell with compartments draws down to the end
// of that room (liftPlaceFloor), so:
// - from a compartment straight down, „ohne Fach“ is reached and holds for a stretch before „Löschen“ (mouse and touch, cards of
//   1–3 lines, the first and the second compartment, four compartments and Mo–Fr – since r12fs/fs2 three: without the room at
//   rest two empty compartments are no longer the row's tallest cell beside a 2-line card; since r13-u9 four: three narrow
//   empty rows are no longer the tallest beside a 3-line card);
// - the pointer held in the middle of the room drawn below the frames stays „ohne Fach“ (the release puts the card there);
// - from the side into the last compartment and down (r12fs/fs2: no room at rest any more, the band opens with the target):
//   „ohne Fach“ before „Löschen“;
// - aimed straight at the „Löschen“ seen at the lift, through the frames (P05-B1 must not come back): on the zone, or in the zone's
//   own cell with the zone right below the pointer – on down, the zone takes the card;
// - no pointer position makes the decision flip back and forth.
// The decision loop is the board controller's (useBoardDrag.hitAndRelayout): the armed cell under the pointer
// (armedDeleteCell), boardDropSpot with the lift places while the card is in a cell, then the delta relayout of the target with
// the band „Allgemein“ (freeReserve) – as simDecide in tests/unit/deleteZone.test.ts, with sections.
// r12fs/fs2 (W1, Frühprüfung (b)): the card lifted out of a compartment of the row's tallest cell. The source cell's band belongs
// to the lift geometry (the controller's openSourceBand: the source relaid out as its own target, then the lift heights and lift
// places taken) – straight down from the compartment reaches „Allgemein“ and is never deleted there; on down onto „Löschen“ it
// is (mouse and touch, cards of 1–3 lines, first and last compartment, two compartments and Mo–Fr).
// r13-u9 (U9 requirement 3): empty compartments are narrow rows at rest; the loop gives each target the controller's opening
// (slotOpenFrom, slotOpenHeight: the target cell opens its empty frames from the compartment under the pointer on, in the source
// cell from the card's own at the lift) and its holds (holdRowAtLeast: the row of a target in a cell with compartments keeps its
// height) – the lift's own target (openSourceBand) included: it opens the empty compartments below the card's own. The gap
// between the last frame and „Allgemein“ is SLOT_FREE_GAP (8; between frames SLOT_GAP 4).

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, freeBandReserve, SLOT_EMPTY_H, SLOT_FREE_GAP, SLOT_MIN_H, slotOpenHeight } from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, deleteZoneRect, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { holdFramesAboveTarget, holdRowAtLeast, isRemovalMove, type LayoutParams, type MoveSpec, relayoutAffected, removalMove, slotOpenFrom } from '../../src/core/layout/relayoutWorklet';
import { armedDeleteCell, boardDropSpot, type DropSpot, freeSectionOf, HYSTERESIS_PX, INSERT_DEADZONE_PX, slotBand, ZONE_AT_LIFT, ZONE_HERE } from '../../src/core/physics/hitTest';

const W41 = '2026-W41';
const W42 = '2026-W42';

interface Case {
  mode: 'mouse' | 'touch';
  lines: number;
  slots: number;
  /** r12fs/fs2: the dragged card x stands in this compartment of c1 (W41) instead of in c2. */
  from?: number;
}

/**
 * Row W41: c1 with `slots` empty compartments (the row's tallest cell), c2 with the dragged card x; W42 below with a card in c1.
 * With `from`: x stands in compartment `from` of c1, c2 is empty.
 */
function fixture(c: Case): BoardLayoutInput {
  const x: CardMeasure = { id: 'x', titleLines: c.lines, hasMeta: false };
  const inSlot = c.from !== undefined;
  const w41 = Array.from({ length: c.slots }, (_, s) => (s === c.from ? 1 : 0));
  return {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }],
    cellFooter: c.mode === 'touch' ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    slotMinHeights: { c1: Array.from({ length: c.slots }, () => SLOT_MIN_H) },
    weeks: [
      { week: W41, cells: { c1: inSlot ? [x] : [], c2: inSlot ? [] : [x] }, sections: { c1: [...w41, 0] } },
      { week: W42, cells: { c1: [{ id: 'y', titleLines: 1, hasMeta: false }], c2: [] }, sections: { c1: [...Array.from({ length: c.slots }, () => 0), 1] } },
    ],
  };
}

function fullView(layout: BoardLayout, activeId: Id): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, ci) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[ci] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  void activeId;
  return { geometry, targets, rows };
}

interface Ctx {
  base: BoardLayout;
  params: LayoutParams;
  /** Row heights at the lift – with the source cell's band (openSourceBand) – and the view then. */
  baseHeights: number[];
  lift: DragView;
  /** The lift's own target (the source with its band; null for a plain source cell). */
  liftMove: MoveSpec | null;
  height: number;
  hitH: number;
  reserve: number;
  /** r13-u9: height of an empty compartment the target cell opens (slotOpenHeight). */
  openH: number;
  /** Source: column, cell index, section and index there. */
  fromCol: string;
  src: { cell: number; section: number; index: number };
}

interface Sim {
  move: MoveSpec | null;
  view: DragView;
  spot: DropSpot;
  /** The armed cell (deleteCell). */
  armed: number;
  /** r13-u9: the heights every target holds the rows at (the controller's heldHeights). */
  held: readonly number[];
  /** r13-u9: the lift heights and the zones' lift places (the controller's baseHeights, liftRects). */
  base: readonly number[];
  liftRects: DragView['geometry']['rects'];
}

function context(c: Case): Ctx {
  const input = fixture(c);
  const base = computeBoardLayout(input);
  const m = DENSITY[input.density];
  const params = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap, cellFooter: input.cellFooter };
  const rest = fullView(base, 'x');
  const restHeights = base.rows.map((r) => r.height);
  const cell = rest.geometry.cells.findIndex((x) => x.itemIds.includes('x'));
  const fromCol = rest.geometry.cells[cell].columnId;
  const section = c.from ?? 0;
  const height = cardHeight(c.lines, false, 'comfortable');
  const reserve = freeBandReserve(c.mode === 'touch');
  const openH = slotOpenHeight(c.mode === 'touch');
  // the controller's openSourceBand: a source with compartments is relaid out as its own target before the lift state is taken
  let lift = rest;
  let liftMove: MoveSpec | null = null;
  if (rest.geometry.cells[cell].sections !== undefined) {
    liftMove = { itemId: 'x', height, fromWeek: W41, fromColumnId: fromCol, toWeek: W41, toColumnId: fromCol, toSection: section, toIndex: 0, holdHeights: restHeights, freeReserve: reserve, openFrom: section, openH };
    lift = applyRelayoutDelta(rest, relayoutAffected(base.models, restHeights, null, liftMove, params, base.cellX), base.models, 'x');
  }
  return {
    base,
    params,
    baseHeights: lift.geometry.rowHeights.slice(),
    lift,
    liftMove,
    height,
    hitH: c.mode === 'touch' ? ADD_FIELD_HIT : ADD_FIELD_H,
    reserve,
    openH,
    fromCol,
    src: { cell, section, index: 0 },
  };
}

function start(ctx: Ctx): Sim {
  return { move: ctx.liftMove, view: ctx.lift, spot: { zone: -1, anchor: ZONE_HERE, cell: ctx.src.cell, section: ctx.src.section, index: ctx.src.index }, armed: ctx.src.cell, held: ctx.baseHeights, base: ctx.baseHeights, liftRects: ctx.lift.geometry.rects };
}

function apply(ctx: Ctx, s: Sim, next: MoveSpec | null): DragView {
  const delta = relayoutAffected(ctx.base.models, s.base, s.move, next, ctx.params, ctx.base.cellX);
  return applyRelayoutDelta(s.view, delta, ctx.base.models, 'x');
}

/** r13-u9: the controller's holdTargetRow – the row of a target in a cell with compartments keeps its height. */
function holdLeft(s: Sim): readonly number[] {
  const prev = s.move;
  if (prev === null || isRemovalMove(prev)) return s.held;
  const g = s.view.geometry;
  const left = g.cells.find((c) => c.week === prev.toWeek && c.columnId === prev.toColumnId);
  return left && left.sections !== undefined ? holdRowAtLeast(s.held, g.rowHeights, left.rowIndex) : s.held;
}

/** One decision of the controller at pointer (px, py), ghost centre (cx, cy) – content coordinates. */
function decide(ctx: Ctx, s: Sim, px: number, py: number, cx: number, cy: number): Sim {
  const g = s.view.geometry;
  const lift = isRemovalMove(s.move) ? null : s.liftRects;
  const armed = armedDeleteCell(px, py, g.rects, s.armed, HYSTERESIS_PX, ctx.hitH);
  const t = boardDropSpot(px, py, cx, cy, g.cells, lift, armed, s.spot, HYSTERESIS_PX, ctx.hitH, s.view.targets, 'x', INSERT_DEADZONE_PX);
  if (t.zone >= 0) {
    if (t.zone === s.spot.zone) return { ...s, armed };
    if (isRemovalMove(s.move)) return { ...s, spot: t, armed };
    const held = holdLeft(s);
    const next = removalMove('x', ctx.height, W41, ctx.fromCol, t.anchor === ZONE_AT_LIFT ? s.base : g.rowHeights);
    return { ...s, move: next, view: apply(ctx, s, next), spot: t, armed, held };
  }
  const off: Sim = s.spot.zone >= 0 ? { ...s, spot: { ...s.spot, zone: -1, anchor: ZONE_HERE }, armed } : { ...s, armed };
  if (t.cell < 0) return off;
  if (t.cell === off.spot.cell && t.section === off.spot.section && t.index === off.spot.index) return off;
  const c = g.cells[t.cell];
  const held = holdLeft(off);
  // r13-k2 (K-E2): entering a cell opens none; within it the frames above the target hold (holdFramesAboveTarget)
  const openFrom = c.sections !== undefined ? slotOpenFrom(off.move, c.week, c.columnId, t.section) : -1;
  const bare: MoveSpec = { itemId: 'x', height: ctx.height, fromWeek: W41, fromColumnId: ctx.fromCol, toWeek: c.week, toColumnId: c.columnId, toSection: t.section, toIndex: t.index, holdHeights: held, freeReserve: ctx.reserve, openFrom, openH: ctx.openH };
  const next = c.sections !== undefined ? holdFramesAboveTarget(ctx.base.models, off.move, bare, ctx.params) : bare;
  return { ...off, move: next, view: apply(ctx, off, next), spot: t, armed, held };
}

/** From the card's centre p0 inside its cell up or down to the height y, then sideways over to x (never over another frame). */
function approach(ctx: Ctx, s0: Sim, p0: { x: number; y: number }, x: number, y: number): Sim {
  let s = s0;
  for (let k = 1; k <= 10; k++) {
    const py = p0.y + ((y - p0.y) * k) / 10;
    s = decide(ctx, s, p0.x, py, p0.x, py);
  }
  for (let k = 1; k <= 20; k++) {
    const px = p0.x + ((x - p0.x) * k) / 20;
    s = decide(ctx, s, px, y, px, y);
  }
  return s;
}

const what = (s: Sim, cell: number, free: number): string => (s.spot.zone >= 0 ? (s.spot.anchor === ZONE_AT_LIFT ? 'zone(lift)' : 'zone(here)') : s.spot.cell !== cell ? `cell ${s.spot.cell}` : s.spot.section === free ? 'ohne Fach' : `Fach ${s.spot.section}`);

const CASES: Case[] = [];
for (const mode of ['mouse', 'touch'] as const) for (const lines of [1, 2, 3]) for (const slots of [4, 5]) CASES.push({ mode, lines, slots });

describe('P13-B1: the room below the compartments of a row’s tallest cell stays reachable with the lift places', () => {
  for (const c of CASES) {
    const name = `${c.mode}, ${c.lines}-line card, ${c.slots} compartments`;

    it(`${name}: from a compartment straight down – „ohne Fach“ before „Löschen“, and held in the room it stays`, () => {
      const ctx = context(c);
      const cell = ctx.lift.geometry.cells.findIndex((x) => x.week === W41 && x.columnId === 'c1');
      const lc = ctx.lift.geometry.cells[cell];
      const free = freeSectionOf(lc);
      // the slot cell is the row's tallest (else the lift places would not matter here)
      expect(ctx.lift.geometry.rowHeights[0]).toBe(computeBoardLayout(fixture(c)).rows[0].cells[0].height);
      for (const target of [0, 1, c.slots - 1]) {
        let s = start(ctx);
        const band = [0, 0];
        slotBand(lc, target, band);
        const x = lc.x + lc.w / 2;
        const into = (band[0] + band[1]) / 2;
        // from the card (grip at its centre: the ghost's centre is the pointer) up or down inside c2, then over into the compartment
        const t = ctx.lift.targets.x;
        const p0 = { x: t.x + t.w / 2, y: ctx.lift.rows[W41].top + t.y + t.h / 2 };
        s = approach(ctx, s, p0, x, into);
        expect(what(s, cell, free), `${name}: in compartment ${target}`).toBe(`Fach ${target}`);
        // straight down, 2 px a step
        const seen: { y: number; w: string }[] = [];
        let y = into;
        while (y < into + 400 && s.spot.zone < 0) {
          y += 2;
          s = decide(ctx, s, x, y, x, y);
          const w = what(s, cell, free);
          if (seen.length === 0 || seen[seen.length - 1].w !== w) seen.push({ y, w });
        }
        const path = seen.map((e) => `${e.w}@${Math.round(e.y)}`).join(' → ');
        const freeAt = seen.findIndex((e) => e.w === 'ohne Fach');
        expect(freeAt, `${name}, from ${target}: ${path}`).toBeGreaterThanOrEqual(0);
        const zoneAt = seen.findIndex((e) => e.w.startsWith('zone'));
        expect(zoneAt, `${name}, from ${target}: ${path}`).toBeGreaterThan(freeAt);
        // „ohne Fach“ holds on the way down for more than the hysteresis (the hand can stop there) …
        expect(seen[zoneAt].y - seen[freeAt].y, `${name}, from ${target}: ${path}`).toBeGreaterThan(HYSTERESIS_PX);
        // … nothing after it but the zone (no compartment, no other cell) …
        for (const e of seen.slice(freeAt + 1)) expect(e.w === 'ohne Fach' || e.w.startsWith('zone'), path).toBe(true);
        // … and once the card stands below the compartments, the whole room drawn there is „ohne Fach“: held anywhere between
        // the last frame and the zone, it stays (the release puts it there)
        let yy = into;
        let inFree = start(ctx);
        inFree = approach(ctx, inFree, p0, x, into);
        while (what(inFree, cell, free) !== 'ohne Fach') {
          yy += 2;
          inFree = decide(ctx, inFree, x, yy, x, yy);
        }
        const now = inFree.view.geometry.cells[cell];
        const last = now.frameYs!.length - 1;
        const roomTop = now.y + now.frameYs![last] + now.frameHs![last] + SLOT_FREE_GAP;
        // the room ends at the bottom of its cards (here: the dragged one), at least the band „Allgemein“ (r12fs/fs2) down
        const freeIds = now.itemIds.slice(now.sections!.slice(0, last + 1).reduce((a, b) => a + b, 0));
        const roomBottom = Math.max(roomTop + SLOT_MIN_H, ...freeIds.map((id) => now.y + inFree.view.targets[id].y + inFree.view.targets[id].h));
        expect(freeIds).toContain('x');
        for (let hy = roomTop + 1; hy < roomBottom; hy += 3) {
          let h = inFree;
          for (let k = 0; k < 3; k++) h = decide(ctx, h, x, hy, x, hy);
          expect(what(h, cell, free), `${name}, from ${target}: held at ${Math.round(hy)} (room ${Math.round(roomTop)}–${Math.round(roomBottom)})`).toBe('ohne Fach');
        }
      }
    });

    it(`${name}: the pointer held in the room drawn below the frames (after a compartment) stays „ohne Fach“`, () => {
      const ctx = context(c);
      const cell = ctx.lift.geometry.cells.findIndex((x) => x.week === W41 && x.columnId === 'c1');
      const free = freeSectionOf(ctx.lift.geometry.cells[cell]);
      for (const target of [0, c.slots - 1]) {
        let s = start(ctx);
        const lc = ctx.lift.geometry.cells[cell];
        const band = [0, 0];
        slotBand(lc, target, band);
        const x = lc.x + lc.w / 2;
        for (let k = 0; k < 3; k++) s = decide(ctx, s, x, (band[0] + band[1]) / 2, x, (band[0] + band[1]) / 2);
        expect(s.spot.section).toBe(target);
        // the room as drawn now, with the card in the compartment: between the last frame and the foot
        const now = s.view.geometry.cells[cell];
        const last = now.frameYs!.length - 1;
        const roomTop = now.y + now.frameYs![last] + now.frameHs![last] + SLOT_FREE_GAP;
        const zone = deleteZoneRect(s.view.geometry.rects[cell], ctx.hitH);
        const mid = (roomTop + Math.min(zone.y, roomTop + SLOT_MIN_H)) / 2;
        for (let k = 0; k < 4; k++) s = decide(ctx, s, x, mid, x, mid);
        expect(what(s, cell, free), `${name}: held at ${Math.round(mid)} after compartment ${target}`).toBe('ohne Fach');
      }
    });

    // r12fs/fs2 (Robin N056 point 5): an empty „Allgemein“ takes no room at rest, so „from the side into the room below the
    // frames“ (P13-B1) is gone – at that height stands the row's line of „+ Element“ fields. The band opens once the cell is the
    // target: from the side into its last compartment, then down – „Allgemein“ before „Löschen“.
    it(`${name}: from the side into the last compartment, then down – „Allgemein“ before the zone; diagonally from above through the frames, on down to it`, () => {
      const ctx = context(c);
      const cell = ctx.lift.geometry.cells.findIndex((x) => x.week === W41 && x.columnId === 'c1');
      const lc = ctx.lift.geometry.cells[cell];
      const free = freeSectionOf(lc);
      const last = lc.frameYs!.length - 1;
      const roomTop = lc.y + lc.frameYs![last] + lc.frameHs![last] + SLOT_FREE_GAP;
      const goal = { x: lc.x + lc.w / 2, y: roomTop + SLOT_MIN_H / 2 };
      const t = ctx.lift.targets.x;
      const p0 = { x: t.x + t.w / 2, y: ctx.lift.rows[W41].top + t.y + t.h / 2 };
      const run = (from: { x: number; y: number }, to = goal) => {
        let s = start(ctx);
        // to the start point first (inside c2), then on to the goal in 30 steps
        for (let k = 1; k <= 10; k++) s = decide(ctx, s, p0.x + ((from.x - p0.x) * k) / 10, p0.y + ((from.y - p0.y) * k) / 10, p0.x + ((from.x - p0.x) * k) / 10, p0.y + ((from.y - p0.y) * k) / 10);
        for (let k = 1; k <= 30; k++) {
          const px = from.x + ((to.x - from.x) * k) / 30;
          const py = from.y + ((to.y - from.y) * k) / 30;
          s = decide(ctx, s, px, py, px, py);
        }
        for (let k = 0; k < 3; k++) s = decide(ctx, s, to.x, to.y, to.x, to.y);
        return s;
      };
      // level with the last compartment into it, then straight down
      const lastBand = [0, 0];
      slotBand(lc, last, lastBand);
      const level = (lastBand[0] + lastBand[1]) / 2;
      {
        let s = run({ x: p0.x, y: level }, { x: goal.x, y: level });
        expect(what(s, cell, free), `${name}: level into the last compartment`).toBe(`Fach ${last}`);
        let py = level;
        const seen: string[] = [what(s, cell, free)];
        while (s.spot.zone < 0 && py < level + 300) {
          py += 2;
          s = decide(ctx, s, goal.x, py, goal.x, py);
          const w = what(s, cell, free);
          if (seen[seen.length - 1] !== w) seen.push(w);
        }
        expect(seen, `${name}: ${seen.join(' → ')}`).toEqual([`Fach ${last}`, 'ohne Fach', 'zone(here)']);
      }
      // from the card and from the top of c2, diagonally through the frames: the card is in a compartment on the way (the room
      // moved down with it) – on down, „ohne Fach“ comes before the zone
      for (const from of [p0, { x: p0.x, y: lc.y + 4 }]) {
        let s = run(from);
        let py = goal.y;
        const seen: string[] = [what(s, cell, free)];
        while (s.spot.zone < 0 && py < goal.y + 300) {
          py += 2;
          s = decide(ctx, s, goal.x, py, goal.x, py);
          const w = what(s, cell, free);
          if (seen[seen.length - 1] !== w) seen.push(w);
        }
        const freeAt = seen.indexOf('ohne Fach');
        expect(freeAt, `${name}: ${seen.join(' → ')}`).toBeGreaterThanOrEqual(0);
        expect(seen.findIndex((w) => w.startsWith('zone')), `${name}: ${seen.join(' → ')}`).toBeGreaterThan(freeAt);
      }
    });

    it(`${name}: aimed straight at the „Löschen“ seen at the lift, through the frames – the zone, or its cell with the zone right below`, () => {
      const ctx = context(c);
      const cell = ctx.lift.geometry.cells.findIndex((x) => x.week === W41 && x.columnId === 'c1');
      const lifted = deleteZoneRect(ctx.lift.geometry.rects[cell], ctx.hitH);
      const goal = { x: lifted.x + lifted.w / 2, y: lifted.y + lifted.h / 2 };
      const t = ctx.lift.targets.x;
      // grips: centre, near the top, near the bottom (the ghost's centre leads the pointer by the grip's offset)
      for (const gy of [0.5, 0.15, 0.85]) {
        const p0 = { x: t.x + t.w / 2, y: ctx.lift.rows[W41].top + t.y + t.h * gy };
        const lead = t.h / 2 - t.h * gy;
        // a path through the frames: up over the compartment band first, then down onto the goal
        const via = { x: goal.x, y: ctx.lift.geometry.cells[cell].y + 12 };
        let s = start(ctx);
        for (let k = 1; k <= 15; k++) {
          const px = p0.x + ((via.x - p0.x) * k) / 15;
          const py = p0.y + ((via.y - p0.y) * k) / 15;
          s = decide(ctx, s, px, py, px, py + lead);
        }
        for (let k = 1; k <= 30; k++) {
          const py = via.y + ((goal.y - via.y) * k) / 30;
          s = decide(ctx, s, goal.x, py, goal.x, py + lead);
        }
        for (let k = 0; k < 3; k++) s = decide(ctx, s, goal.x, goal.y, goal.x, goal.y + lead);
        const label = `${name}, grip ${gy}`;
        if (s.spot.zone === cell) continue;
        // in the zone's own cell (below its compartments), the zone right below: on down, it takes the card
        expect(s.spot.cell, label).toBe(cell);
        const drawn = deleteZoneRect(s.view.geometry.rects[cell], ctx.hitH);
        // r13-u9: the cell opened its empty compartments on the way through them – the zone lies lower by just that much
        const now = s.view.geometry.cells[cell];
        const was = ctx.lift.geometry.cells[cell];
        let opened = 0;
        for (let q = 0; q < now.frameHs!.length; q++) if (now.sections![q] === 0) opened += Math.max(0, now.frameHs![q] - was.frameHs![q]);
        expect(drawn.y - goal.y, `${label}: zone right below`).toBeLessThanOrEqual(t.h + 2 * HYSTERESIS_PX + ctx.hitH + opened);
        let py = goal.y;
        while (s.spot.zone !== cell && py < goal.y + t.h + 2 * HYSTERESIS_PX + ctx.hitH + opened) {
          py += 2;
          s = decide(ctx, s, goal.x, py, goal.x, py + lead);
        }
        expect(s.spot.zone, `${label}: on down onto the drawn zone`).toBe(cell);
      }
    });
  }

  it('no flip-flop: at any fixed pointer position around the slot cell the decision settles within three steps', () => {
    let checked = 0;
    for (const c of CASES) {
      const ctx = context(c);
      const cell = ctx.lift.geometry.cells.findIndex((x) => x.week === W41 && x.columnId === 'c1');
      const lc = ctx.lift.geometry.cells[cell];
      const n = lc.frameYs!.length;
      // start states: rest, in every compartment, below the compartments, over the zone (here)
      const starts: Sim[] = [start(ctx)];
      for (let s = 0; s <= n; s++) {
        // entered at compartment s from another cell: since r13-k2 (K-E2) no frame opens (slotOpenFrom -1), only s takes the gap
        const next: MoveSpec = { itemId: 'x', height: ctx.height, fromWeek: W41, fromColumnId: 'c2', toWeek: W41, toColumnId: 'c1', toSection: s, toIndex: 0, holdHeights: ctx.baseHeights, freeReserve: ctx.reserve, openFrom: -1, openH: ctx.openH };
        const r = start(ctx);
        const sim: Sim = { ...r, move: next, view: apply(ctx, r, next), spot: { zone: -1, anchor: ZONE_HERE, cell, section: s, index: 0 }, armed: cell };
        starts.push(sim);
        const out = removalMove('x', ctx.height, W41, 'c2', sim.view.geometry.rowHeights);
        starts.push({ ...sim, move: out, view: apply(ctx, sim, out), spot: { zone: cell, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 }, armed: cell, held: holdLeft(sim) });
      }
      const x = lc.x + lc.w / 2;
      for (const s0 of starts) {
        for (let y = lc.y; y <= lc.y + lc.h + 120; y += 3) {
          let s = s0;
          for (let k = 0; k < 3; k++) s = decide(ctx, s, x, y, x, y);
          const key = (q: Sim) => `${q.spot.zone}|${q.spot.cell}|${q.spot.section}|${q.spot.index}`;
          expect(key(decide(ctx, s, x, y, x, y)), `${c.mode} ${c.lines} ${c.slots} at ${y}`).toBe(key(s));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });
});

describe('r12fs/fs2 (W1, Frühprüfung (b)): lifted out of a compartment – straight down into „Allgemein“, never deleted there; on down onto „Löschen“', () => {
  const W1_CASES: Case[] = [];
  for (const mode of ['mouse', 'touch'] as const) for (const lines of [1, 2, 3]) for (const slots of [3, 5]) for (const from of [0, slots - 1]) W1_CASES.push({ mode, lines, slots, from });

  for (const c of W1_CASES) {
    const name = `${c.mode}, ${c.lines}-line card in compartment ${c.from} of ${c.slots}`;

    it(`${name}: the band opens at the lift and the zone's lift place lies below it; three grips straight down: Fach → Allgemein → Löschen (drawn)`, () => {
      const ctx = context(c);
      const cell = ctx.src.cell;
      const lc = ctx.lift.geometry.cells[cell];
      const free = freeSectionOf(lc);
      // at rest no room below the frames; the lift opened the band (its height: the reserve less the gap) – the source cell is the
      // row's tallest, so the lift height of the row includes it, and so does the zone's lift place
      const rest = computeBoardLayout(fixture(c));
      expect(rest.rows[0].cells[0].freeH, 'no room at rest').toBe(0);
      expect(rest.rows[0].height, 'the source cell is the row’s tallest').toBe(rest.rows[0].cells[0].height);
      expect(lc.freeH).toBe(ctx.reserve - SLOT_FREE_GAP);
      // r13-u9: the lift also opens the empty compartments below the card's own (the source is the drag's first target)
      const openedBelow = (c.slots - 1 - c.from!) * (ctx.openH - SLOT_EMPTY_H);
      expect(ctx.baseHeights[0]).toBe(rest.rows[0].height + ctx.reserve + openedBelow);
      const bandBottom = lc.y + lc.freeY! + lc.freeH!;
      const liftZone = deleteZoneRect(ctx.lift.geometry.rects[cell], ctx.hitH);
      expect(liftZone.y, 'the zone’s lift place lies below the band').toBeGreaterThanOrEqual(bandBottom - 1);
      const t = ctx.lift.targets.x;
      for (const gy of [0.5, 0.15, 0.85]) {
        const p0 = { x: t.x + t.w / 2, y: ctx.lift.rows[W41].top + t.y + t.h * gy };
        const lead = t.h / 2 - t.h * gy;
        let s = start(ctx);
        expect(what(s, cell, free)).toBe(`Fach ${c.from}`);
        const seen: { y: number; w: string }[] = [{ y: p0.y, w: what(s, cell, free) }];
        let y = p0.y;
        while (y < p0.y + 500 && s.spot.zone < 0) {
          y += 2;
          s = decide(ctx, s, p0.x, y, p0.x, y + lead);
          const w = what(s, cell, free);
          if (seen[seen.length - 1].w !== w) seen.push({ y, w });
        }
        const path = seen.map((e) => `${e.w}@${Math.round(e.y)}`).join(' → ');
        const label = `${name}, grip ${gy}: ${path}`;
        const kinds = seen.map((e) => e.w).filter((w) => !w.startsWith('Fach'));
        // only „Allgemein“ of this cell before the zone, and the zone where it is drawn (never its lift place on the way down)
        expect(kinds, label).toEqual(['ohne Fach', 'zone(here)']);
        const freeAt = seen.find((e) => e.w === 'ohne Fach')!;
        const zoneAt = seen.find((e) => e.w.startsWith('zone'))!;
        expect(zoneAt.y - freeAt.y, `${label}: „Allgemein“ holds on the way down`).toBeGreaterThan(HYSTERESIS_PX);
        // entered where it is drawn: the pointer on the zone's hit area as it stands now
        const drawn = deleteZoneRect(s.view.geometry.rects[cell], ctx.hitH);
        expect(zoneAt.y, label).toBeGreaterThanOrEqual(drawn.y - 1);
        // the pointer held anywhere in the band (after the card left its compartment) stays „Allgemein“ – the release lands there
        let held = start(ctx);
        let hy = p0.y;
        while (what(held, cell, free) !== 'ohne Fach' && hy < p0.y + 300) {
          hy += 2;
          held = decide(ctx, held, p0.x, hy, p0.x, hy + lead);
        }
        for (let k = 0; k < 4; k++) held = decide(ctx, held, p0.x, hy, p0.x, hy + lead);
        expect(what(held, cell, free), `${label}: held at ${Math.round(hy)}`).toBe('ohne Fach');
      }
    });
  }
});
