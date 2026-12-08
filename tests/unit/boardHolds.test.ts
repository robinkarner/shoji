// r13-k2 (Auftrag runde13-kleinpaket, Paket K2 Anf. 2 und 3; K-E2, AS-32 (b) Robin N094: „Was der Zeiger anpeilt, bleibt, wo es
// war, bis der Zeiger es erreicht“; R13-U9-B3 and B4 at the board): the board controller's decision loop on the scene of the
// browser ways – „Sport“ with the weekdays Mo–So, in KW 41 „Di“ and „Fr“ filled, the card dragged from „Mo“ of KW 40 – with the
// hand of r12-p13 gripDrag: towards the target as it stands after the lift (one look), on to where it stands then (one re-grab),
// release. Mouse (compact density, 1440 px) and touch (comfortable, 820 px, the card on two lines as on the iPad).
// - holdFramesAboveTarget: a target change within a cell keeps the frame under the pointer where it is – its top never lower, its
//   bottom never higher – first with the room a frame holds already, then the nearest above; nothing above the target grows past
//   what it showed, nothing below moves up; the holds go with the next cell.
// - slotOpenFrom (K-E2): entering a cell no empty frame opens, only the target takes the gap; the lift's own opening stays.
// - The ways: KW 40 → KW 41 „Mi“ under the filled „Di“ and „Sa“ under the filled „Fr“ land, and at no step does the frame under
//   the pointer move away. Counter case: the rule of r13-u9 (the cell opens from the entry on, no holds) with the same hand misses
//   „Mi“ (mouse and touch) and „Sa“ (touch) as the browser did before (diagnosis in docs/nachweise/runde13/r13-k2/README.md).

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, freeBandReserve, SLOT_EMPTY_H, SLOT_MIN_H, slotOpenHeight } from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight, type Density } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { holdFramesAboveTarget, holdRowAtLeast, isRemovalMove, type LayoutParams, type MoveSpec, relayoutAffected, removalMove, slotOpenFrom } from '../../src/core/layout/relayoutWorklet';
import { boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, ZONE_HERE } from '../../src/core/physics/hitTest';

const W40 = '2026-W40';
const W41 = '2026-W41';
const W42 = '2026-W42';
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MI = 2;
const SA = 5;

type Rule = 'k2' | 'u9';

interface Ctx {
  touch: boolean;
  base: BoardLayout;
  params: LayoutParams;
  height: number;
  reserve: number;
  openH: number;
  lift: DragView;
  liftMove: MoveSpec;
  baseHeights: number[];
}

interface Sim {
  move: MoveSpec | null;
  view: DragView;
  spot: DropSpot;
  held: readonly number[];
}

function input(touch: boolean): BoardLayoutInput {
  const m = (id: string, lines = 1): CardMeasure => ({ id, titleLines: lines, hasMeta: true });
  return {
    viewportWidth: touch ? 820 : 1440,
    viewportHeight: touch ? 1180 : 900,
    inspectorWidth: 0,
    density: touch ? 'comfortable' : 'compact',
    settings: { stdColumnWidth: 300, maxSubColumns: 2 },
    columns: [{ id: 'c4' }, { id: 'c3' }, { id: 'c1' }, { id: 'c2' }],
    cellFooter: touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    slotMinHeights: { c3: DAYS.map(() => (touch ? 38 : SLOT_MIN_H)) },
    weeks: [
      // KW 40: the dragged card x in „Mo“ (two title lines at the touch, as „Laufen 5 km“ on the iPad)
      { week: W40, cells: { c4: [m('g')], c3: [m('x', touch ? 2 : 1)], c1: [m('l')], c2: [] }, sections: { c3: [1, 0, 0, 0, 0, 0, 0, 0] } },
      // KW 41: „Di“ (Klettern) and „Fr“ (Yoga) filled, every other compartment empty
      { week: W41, cells: { c4: [m('k'), m('b')], c3: [m('kl'), m('y')], c1: [m('gl')], c2: [m('la'), m('ka')] }, sections: { c3: [0, 1, 0, 0, 1, 0, 0, 0] } },
      { week: W42, cells: { c4: [], c3: [m('ph')], c1: [], c2: [] }, sections: { c3: [0, 0, 1, 0, 0, 0, 0, 0] } },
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

const cellOf = (v: DragView, week: string, col: string) => v.geometry.cells.findIndex((c) => c.week === week && c.columnId === col);

/** The rest layout, then the lift as the controller's openSourceBand: the source cell relaid out as its own target (lift = true). */
function context(touch: boolean): Ctx {
  const inp = input(touch);
  const base = computeBoardLayout(inp);
  const density: Density = inp.density;
  const mm = DENSITY[density];
  const params: LayoutParams = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: mm.rowMinHeight, cardGap: mm.cardGap, cellFooter: inp.cellFooter };
  const rest = fullView(base);
  const restHeights = base.rows.map((r) => r.height);
  const height = cardHeight(touch ? 2 : 1, true, density);
  const reserve = freeBandReserve(touch);
  const openH = slotOpenHeight(touch);
  const liftMove: MoveSpec = { itemId: 'x', height, fromWeek: W40, fromColumnId: 'c3', toWeek: W40, toColumnId: 'c3', toSection: 0, toIndex: 0, holdHeights: restHeights, freeReserve: reserve, openFrom: slotOpenFrom(null, W40, 'c3', 0, true), openH };
  const lift = applyRelayoutDelta(rest, relayoutAffected(base.models, restHeights, null, liftMove, params, base.cellX), base.models, 'x');
  return { touch, base, params, height, reserve, openH, lift, liftMove, baseHeights: lift.geometry.rowHeights.slice() };
}

function start(ctx: Ctx): Sim {
  return { move: ctx.liftMove, view: ctx.lift, spot: { zone: -1, anchor: ZONE_HERE, cell: cellOf(ctx.lift, W40, 'c3'), section: 0, index: 0 }, held: ctx.baseHeights };
}

/** The controller's holdTargetRow: the row of a target in a cell with compartments keeps its height. */
function holdLeft(s: Sim): readonly number[] {
  const prev = s.move;
  if (prev === null || isRemovalMove(prev)) return s.held;
  const g = s.view.geometry;
  const left = g.cells.find((c) => c.week === prev.toWeek && c.columnId === prev.toColumnId);
  return left && left.sections !== undefined ? holdRowAtLeast(s.held, g.rowHeights, left.rowIndex) : s.held;
}

/** r13-u9's opening (the rule before K-E2): the cell opens from the compartment under the pointer at the entry on. */
function openFromU9(prev: MoveSpec | null, week: string, col: string, section: number): number {
  if (prev !== null && prev.toWeek === week && prev.toColumnId === col && prev.openFrom !== undefined && prev.openFrom >= 0 && prev.openFrom < section) return prev.openFrom;
  return section;
}

/** One decision of the board controller (useBoardDrag.hitAndRelayout → relayout) at the pointer; the ghost's centre on it. */
function decide(ctx: Ctx, s: Sim, px: number, py: number, rule: Rule): Sim {
  const g = s.view.geometry;
  const t = boardDropSpot(px, py, px, py, g.cells, null, -1, s.spot, HYSTERESIS_PX, 26, s.view.targets, 'x', INSERT_DEADZONE_PX, false);
  if (t.cell < 0 || (t.cell === s.spot.cell && t.section === s.spot.section && t.index === s.spot.index)) return s;
  const c = g.cells[t.cell];
  const held = holdLeft(s);
  const sectioned = c.sections !== undefined;
  const openFrom = !sectioned ? -1 : rule === 'k2' ? slotOpenFrom(s.move, c.week, c.columnId, t.section) : openFromU9(s.move, c.week, c.columnId, t.section);
  const bare: MoveSpec = { itemId: 'x', height: ctx.height, fromWeek: W40, fromColumnId: 'c3', toWeek: c.week, toColumnId: c.columnId, toSection: t.section, toIndex: t.index, holdHeights: held, freeReserve: ctx.reserve, openFrom, openH: ctx.openH };
  const next = sectioned && rule === 'k2' ? holdFramesAboveTarget(ctx.base.models, s.move, bare, ctx.params) : bare;
  const delta = relayoutAffected(ctx.base.models, ctx.baseHeights, s.move, next, ctx.params, ctx.base.cellX);
  return { move: next, view: applyRelayoutDelta(s.view, delta, ctx.base.models, 'x'), spot: t, held };
}

interface Box {
  top: number;
  bottom: number;
}

/** The compartment frames of „Sport“ in `week` in content coordinates. */
function framesOf(v: DragView, week: string): Box[] {
  const c = v.geometry.cells[cellOf(v, week, 'c3')];
  return c.frameYs!.map((y, k) => ({ top: c.y + y, bottom: c.y + y + c.frameHs![k] }));
}

function centreOf(v: DragView, week: string, k: number): { x: number; y: number } {
  const c = v.geometry.cells[cellOf(v, week, 'c3')];
  return { x: c.x + c.w / 2, y: c.y + c.frameYs![k] + c.frameHs![k] / 2 };
}

interface Way {
  spot: DropSpot;
  /** Steps at which the frame under the pointer moved away (top lower or bottom higher than before the step, > 0.5 px). */
  fled: string[];
  /** Largest room a frame of KW 41 held above a target (0 under the rule of r13-u9). */
  maxHold: number;
}

/** The hand of r12-p13 gripDrag from the card's centre: 40 steps to the target as seen after the lift, 10 to where it stands then. */
function gripWay(ctx: Ctx, target: number, rule: Rule): Way {
  let s = start(ctx);
  const t0 = ctx.lift.targets.x;
  const from = { x: t0.x + t0.w / 2, y: ctx.lift.rows[W40].top + t0.y + t0.h / 2 };
  const fled: string[] = [];
  let maxHold = 0;
  const walk = (a: { x: number; y: number }, b: { x: number; y: number }, steps: number, tag: string) => {
    for (let i = 1; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      const before = [W40, W41].map((w) => framesOf(s.view, w));
      s = decide(ctx, s, p.x, p.y, rule);
      const after = [W40, W41].map((w) => framesOf(s.view, w));
      for (let r = 0; r < 2; r++) {
        const k = before[r].findIndex((f) => p.y >= f.top && p.y <= f.bottom);
        if (k < 0) continue;
        const away = Math.max(after[r][k].top - before[r][k].top, before[r][k].bottom - after[r][k].bottom);
        if (away > 0.5) fled.push(`${tag}${i} ${r === 0 ? 'KW 40' : 'KW 41'} ${DAYS[k]} ${away.toFixed(1)} px`);
      }
      const h = s.move?.frameHolds;
      if (h !== undefined && s.move?.toWeek === W41) for (const v of h) if (v > maxHold) maxHold = v;
    }
  };
  const first = centreOf(s.view, W41, target);
  walk(from, first, 40, 'a');
  walk(first, centreOf(s.view, W41, target), 10, 'b');
  return { spot: s.spot, fled, maxHold };
}

describe('r13-k2: holdFramesAboveTarget and the opening (core)', () => {
  it('entering a cell opens no empty frame – only the target takes the gap; every other empty frame stays a narrow row', () => {
    for (const touch of [false, true]) {
      const ctx = context(touch);
      let s = start(ctx);
      const mi = centreOf(s.view, W41, MI);
      // straight from the card down into KW 41 „Mi“'s rest place, then once more: whatever the target, no empty frame is open
      const t0 = ctx.lift.targets.x;
      const from = { x: t0.x + t0.w / 2, y: ctx.lift.rows[W40].top + t0.y + t0.h / 2 };
      for (let i = 1; i <= 40; i++) {
        s = decide(ctx, s, from.x + ((mi.x - from.x) * i) / 40, from.y + ((mi.y - from.y) * i) / 40, 'k2');
        if (s.spot.cell !== cellOf(s.view, W41, 'c3')) continue;
        const c = s.view.geometry.cells[s.spot.cell];
        for (let k = 0; k < DAYS.length; k++) {
          if (k === s.spot.section || c.sections![k] > 0) continue;
          expect(c.frameHs![k] - (s.move?.frameHolds?.[k] ?? 0), `${touch ? 'touch' : 'mouse'} step ${i}: ${DAYS[k]} narrow`).toBe(SLOT_EMPTY_H);
        }
      }
    }
  });

  it('a target change within the cell: the new target keeps its bottom, its top never lower; the room comes from the frame left', () => {
    for (const touch of [false, true]) {
      const ctx = context(touch);
      const models = ctx.base.models;
      const into = (section: number, holds?: readonly number[]): MoveSpec => ({ itemId: 'x', height: ctx.height, fromWeek: W40, fromColumnId: 'c3', toWeek: W41, toColumnId: 'c3', toSection: section, toIndex: 0, holdHeights: ctx.baseHeights, freeReserve: ctx.reserve, openFrom: -1, openH: ctx.openH, ...(holds ? { frameHolds: holds } : {}) });
      const layoutOf = (m: MoveSpec) => framesOf(applyRelayoutDelta(ctx.lift, relayoutAffected(models, ctx.baseHeights, ctx.liftMove, m, ctx.params, ctx.base.cellX), models, 'x'), W41);
      // the gap in „Di“ (filled), then the pointer reaches „Mi“ (empty) below it
      const inDi = into(1);
      const shown = layoutOf(inDi);
      const bare = layoutOf(into(MI));
      // without holds „Mi“ would pass up under the pointer: its bottom rises (R13-U9-B3)
      expect(bare[MI].bottom, 'without holds the bottom of „Mi“ rises').toBeLessThan(shown[MI].bottom - 1);
      const held = holdFramesAboveTarget(models, inDi, into(MI), ctx.params);
      const now = layoutOf(held);
      expect(now[MI].bottom, 'its bottom stays').toBeCloseTo(shown[MI].bottom, 5);
      expect(now[MI].top, 'its top not lower').toBeLessThanOrEqual(shown[MI].top);
      // the room is held in „Di“ (the frame the gap left), nothing else holds, nothing below moves
      expect(held.frameHolds![1], '„Di“ holds room').toBeGreaterThan(0);
      expect(held.frameHolds!.filter((v, k) => k !== 1 && v > 0), 'no other frame holds').toEqual([]);
      for (let k = MI + 1; k < DAYS.length; k++) expect(now[k].top, `${DAYS[k]} below stays`).toBeCloseTo(shown[k].top, 5);
      // at most what „Di“ gave back
      expect(shown[1].bottom - shown[1].top - (bare[1].bottom - bare[1].top)).toBeGreaterThanOrEqual(held.frameHolds![1]);
      // on down to „Do“: the room held in „Di“ is used first – nothing else starts to hold
      const onDo = holdFramesAboveTarget(models, held, into(3), ctx.params);
      const doNow = layoutOf(onDo);
      expect(doNow[3].bottom).toBeGreaterThanOrEqual(now[3].bottom - 1e-9);
      expect(doNow[3].top).toBeLessThanOrEqual(now[3].top + 1e-9);
      expect((onDo.frameHolds ?? []).filter((v, k) => k !== 1 && v > 0), 'only „Di“ holds').toEqual([]);
      // moving up from „Do“ to „Mi“: the room held in „Di“ above stays (the pointer is still below it) – „Mi“ keeps its top
      const upMi = holdFramesAboveTarget(models, onDo, into(MI), ctx.params);
      expect(upMi.frameHolds?.[1], 'up: „Di“ keeps its room').toBe(onDo.frameHolds![1]);
      expect(layoutOf(upMi)[MI].top, 'up: „Mi“ keeps its top').toBeCloseTo(doNow[MI].top, 5);
      expect(layoutOf(upMi)[MI].bottom, 'up: „Mi“ grows downwards').toBeGreaterThan(doNow[MI].bottom);
      // back up into „Di“: it takes the gap again and grows around the pointer – no hold is needed, none stays
      const back = holdFramesAboveTarget(models, held, into(1), ctx.params);
      expect(back.frameHolds, 'back in „Di“: no holds').toBeUndefined();
      // another cell, a delete zone or the lift's rest: no holds
      expect(holdFramesAboveTarget(models, held, { ...into(MI), toColumnId: 'c1' }, ctx.params).frameHolds).toBeUndefined();
      expect(holdFramesAboveTarget(models, removalMove('x', ctx.height, W40, 'c3', ctx.baseHeights), into(MI), ctx.params).frameHolds).toBeUndefined();
      expect(holdFramesAboveTarget(models, null, into(MI), ctx.params).frameHolds).toBeUndefined();
    }
  });
});

describe('r13-k2: the ways of R13-U9-B3 at the board with the hand of gripDrag (one look, one re-grab)', () => {
  const WAYS = [
    { name: 'mouse KW 40 → KW 41 „Mi“ under the filled „Di“', touch: false, target: MI, u9Misses: true },
    { name: 'touch KW 40 → KW 41 „Mi“ under the filled „Di“', touch: true, target: MI, u9Misses: true },
    { name: 'mouse KW 40 → KW 41 „Sa“ under the filled „Fr“', touch: false, target: SA, u9Misses: false },
    { name: 'touch KW 40 → KW 41 „Sa“ under the filled „Fr“', touch: true, target: SA, u9Misses: true },
  ];
  for (const way of WAYS) {
    it(`${way.name}: lands, the frame under the pointer never moves away`, () => {
      const ctx = context(way.touch);
      const r = gripWay(ctx, way.target, 'k2');
      expect(r.spot, `${way.name}: landed`).toMatchObject({ cell: cellOf(ctx.lift, W41, 'c3'), section: way.target });
      expect(r.fled, `${way.name}: moved away`).toEqual([]);
    });
    it(`${way.name}: counter case – the rule of r13-u9 with the same hand ${way.u9Misses ? 'misses' : 'lets the frame under the pointer move away'}`, () => {
      const ctx = context(way.touch);
      const r = gripWay(ctx, way.target, 'u9');
      if (way.u9Misses) expect(r.spot.section === way.target && r.spot.cell === cellOf(ctx.lift, W41, 'c3'), `${way.name}: u9 lands in ${r.spot.section}`).toBe(false);
      expect(r.fled.length, `${way.name}: u9 moved away`).toBeGreaterThan(0);
      expect(r.maxHold).toBe(0);
    });
  }
});
