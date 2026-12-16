// r12s/p05 (N038 point 2): the delete zones of the board in the core.
// - deleteZoneRect: the zone is exactly where the board draws the „+ Element“ field (WeekRow AddField), mouse and touch, and it
//   never covers a card of its cell.
// - zoneHit / armedDeleteCell (r12fs/fs2) / boardDropTarget: the armed zone under the pointer wins over the cell under the ghost's centre (requirement 2,
//), with hysteresis; neighbouring zones never touch.
// - removalMove in the delta relayout: over a zone the dragged card is in no cell – every gap closes („keine Einfüge-Lücke“) –
//   while the rows keep their heights, so no zone moves on entry; leaving the zone or cancelling lands exactly on the full
//   layout again (equivalence with computeBoardLayout, as tests/unit/relayoutDelta.test.ts and geometry.test.ts do for moves).
// - SPRINGS.vanish: the ghost's vanish into the zone takes ≤ 240 ms and its opacity cannot overshoot.
// - P05-B1 (early review): aimed straight at the „Löschen“ seen at the lift, the pointer hits that zone – the board holds every
//   row at least at its lift height (no zone moves up), and a zone's place at the lift stays a target (ZONE_AT_LIFT: the rows
//   go back to their lift heights, the zone returns under the pointer). Simulated through the controller's decision step for
//   every card and every zone, three grips; and no pointer position makes the decision flip back and forth.
// - P05-B4 (review 1): a lift place never takes the card over what its own cell draws now (its cards, the upper half of the
//   card's slot – liftPlaceFloor), so the end of a row's tallest cell, whose zone sits right under the last card, is the end of
//   the list again – from the side, from above, diagonally –, with „Löschen“ right below the slot.
// - fixedZoneHit: the phone's „Löschen“ bar (fixed on the screen) with hysteresis.
// - P05-B5 (Sammel-Nachbesserung Los B): in an auto-scroll band that moves the board under the pointer no zone counts
//   (scrollsUnderPointer, boardDropTarget/boardDropSpot `zones` false) – only the cell under the ghost's centre.

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, CELL_PADDING } from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight, type Density } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, deleteZoneRect, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { isRemovalMove, type LayoutParams, type MoveSpec, relayoutAffected, removalMove } from '../../src/core/layout/relayoutWorklet';
import { AUTO_SCROLL, autoScrollVelocity, scrollsUnderPointer, viewEndAbove } from '../../src/core/physics/autoScroll';
import {
  armedDeleteCell,
  boardDropSpot,
  boardDropTarget,
  deleteHoverLift,
  deleteHoverShiftX,
  emptySlotBottom,
  fixedZoneHit,
  freeSectionOf,
  GROWN_STRIP_MIN_BAND,
  grownStripLine,
  INSERT_DEADZONE_PX,
  liftPlaceFloor,
  sectionMidYs,
  ZONE_AT_LIFT,
  ZONE_HERE,
  zoneHit,
  zoneStripHit,
} from '../../src/core/physics/hitTest';
import { dampingRatio, GESTURE, SPRINGS } from '../../src/core/physics/springs';
import { coverageTimeout } from './coverageRun';

// --- fixture (as tests/unit/geometry.test.ts) ----------------------------------------------------------------------------

function measures(spec: string, prefix: string): CardMeasure[] {
  // one card per character: s = 1 line, l = 2 lines, m = 1 line + meta, L = 2 lines + meta
  return [...spec].map((ch, i) => ({ id: `${prefix}${i}`, titleLines: ch === 'l' || ch === 'L' ? 2 : 1, hasMeta: ch === 'm' || ch === 'L' }));
}

const W41 = '2026-W41';
const W42 = '2026-W42';
const W43 = '2026-W43';
const W44 = '2026-W44';

function fixture(density: Density, cellFooter: number): BoardLayoutInput {
  return {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density,
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    cellFooter,
    weeks: [
      { week: W41, cells: { c1: measures('slm', 'a'), c2: measures('s', 'b'), c3: [] } },
      { week: W42, cells: { c1: [], c2: measures('Ls', 'd'), c3: measures('s', 'e') } },
      { week: W43, cells: { c1: measures('s', 'f'), c2: [], c3: measures('lmsL', 'g') } },
      { week: W44, cells: { c1: measures('m', 'h'), c2: measures('ss', 'k'), c3: [] } },
    ],
  };
}

function paramsOf(layout: BoardLayout, input: BoardLayoutInput): LayoutParams {
  const m = DENSITY[input.density];
  return { columnWidth: layout.columnWidth, maxSubColumns: input.settings.maxSubColumns, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap, cellFooter: input.cellFooter };
}

function heightOf(input: BoardLayoutInput, id: Id): number {
  for (const w of input.weeks) for (const list of Object.values(w.cells)) for (const m of list) if (m.id === id) return cardHeight(m.titleLines, m.hasMeta, input.density);
  throw new Error(id);
}

function mv(input: BoardLayoutInput, itemId: Id, from: [string, string], to: [string, string], toIndex: number): MoveSpec {
  return { itemId, height: heightOf(input, itemId), fromWeek: from[0], fromColumnId: from[1], toWeek: to[0], toColumnId: to[1], toIndex };
}

/** Reference on the data level: the move applied (removal = out of the source cell, in no other). */
function applyMove(input: BoardLayoutInput, move: MoveSpec | null): BoardLayoutInput {
  if (!move) return input;
  let measure: CardMeasure | undefined;
  const weeks = input.weeks.map((w) => {
    const cells: Record<Id, CardMeasure[]> = {};
    for (const [col, list] of Object.entries(w.cells)) {
      cells[col] = list.filter((m) => {
        if (w.week === move.fromWeek && col === move.fromColumnId && m.id === move.itemId) {
          measure = m;
          return false;
        }
        return true;
      });
    }
    return { week: w.week, cells };
  });
  if (!measure) throw new Error(`item ${move.itemId} not in its source cell`);
  if (!isRemovalMove(move)) {
    const list = weeks.find((w) => w.week === move.toWeek)!.cells[move.toColumnId];
    list.splice(Math.max(0, Math.min(list.length, move.toIndex)), 0, measure);
  }
  return { ...input, weeks };
}

/** Reference of a state: the full layout, rows at least as tall as the state's hold (removalMove). */
function referenceLayout(input: BoardLayoutInput, move: MoveSpec | null): BoardLayout {
  const full = computeBoardLayout(applyMove(input, move));
  const hold = move?.holdHeights;
  if (!hold) return full;
  let top = 0;
  const rows = full.rows.map((row, r) => {
    const height = Math.max(row.height, hold[r] ?? 0);
    const out = { ...row, top, height };
    top += height;
    return out;
  });
  return { ...full, rows, totalHeight: top };
}

/** What the drag controller holds in the UI thread, built from scratch (as geometry.test.ts fullView). */
function fullView(layout: BoardLayout, activeId: Id): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, c) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[c] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  void activeId;
  return { geometry, targets, rows };
}

/** One target change prev → next through the controller's path (relayoutAffected + applyRelayoutDelta), checked against the reference. */
function step(input: BoardLayoutInput, base: BoardLayout, view: DragView, prev: MoveSpec | null, next: MoveSpec | null, activeId: Id): DragView {
  const delta = relayoutAffected(base.models, base.rows.map((r) => r.height), prev, next, paramsOf(base, input), base.cellX);
  const after = applyRelayoutDelta(view, delta, base.models, activeId);
  const ref = fullView(referenceLayout(input, next), activeId);
  expect(after.geometry).toEqual(ref.geometry);
  expect(after.rows).toEqual(ref.rows);
  if (isRemovalMove(next)) {
    // the dragged card is in no cell: its target is hidden (week '') where it was, everything else as in the reference
    const { [activeId]: hidden, ...rest } = after.targets;
    expect(hidden?.week).toBe('');
    expect(rest).toEqual(ref.targets);
  } else {
    expect(after.targets).toEqual(ref.targets);
  }
  // the first changed row as the delta reports it: the first row whose height differs from the state before
  const before = view.geometry.rowHeights;
  expect(delta.firstChangedRow).toBe(delta.rowHeights.findIndex((h, r) => h !== before[r]));
  return after;
}

const zones = (view: DragView, hitH: number) => view.geometry.rects.map((r) => deleteZoneRect(r, hitH));

// --- the zone's rectangle ------------------------------------------------------------------------------------------------

describe('deleteZoneRect: where the board draws the „+ Element“ field', () => {
  // WeekRow AddField, relative to its row (top = cell.y, height = cell.h): left x + CELL_PADDING, width w − 2·CELL_PADDING,
  // height = hit height, bottom CELL_PADDING − (hit − ADD_FIELD_H) / 2
  const drawn = (cell: { x: number; y: number; w: number; h: number }, hitH: number) => {
    const bottom = CELL_PADDING - (hitH - ADD_FIELD_H) / 2;
    return { x: cell.x + CELL_PADDING, y: cell.y + cell.h - bottom - hitH, w: cell.w - 2 * CELL_PADDING, h: hitH };
  };
  const cell = { x: 100, y: 200, w: 300, h: 150 };

  it('mouse: the visible 26-px strip, CELL_PADDING above the row bottom and inset at both sides', () => {
    expect(deleteZoneRect(cell, ADD_FIELD_H)).toEqual(drawn(cell, ADD_FIELD_H));
    expect(deleteZoneRect(cell, ADD_FIELD_H)).toEqual({ x: 108, y: 316, w: 284, h: 26 });
  });

  it('touch: the 44-px hit area centred on the same strip', () => {
    const z = deleteZoneRect(cell, ADD_FIELD_HIT);
    expect(z).toEqual(drawn(cell, ADD_FIELD_HIT));
    const strip = deleteZoneRect(cell, ADD_FIELD_H);
    expect(z.y + z.h / 2).toBe(strip.y + strip.h / 2);
    expect(z.h).toBe(44);
  });

  for (const [mode, footer, hitH] of [
    ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
    ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
  ] as const) {
    it(`${mode}: no zone covers a card of its cell, and every zone lies inside its cell`, () => {
      for (const density of ['comfortable', 'compact'] as const) {
        const layout = computeBoardLayout(fixture(density, footer));
        const g = boardGeometry(layout);
        layout.rows.forEach((row, r) =>
          row.cells.forEach((c, k) => {
            const i = r * layout.cellX.length + k;
            const z = deleteZoneRect(g.rects[i], hitH);
            for (const s of c.slots) expect(z.y, `${row.week}/${c.columnId}/${s.itemId}`).toBeGreaterThanOrEqual(row.top + s.y + s.height);
            expect(z.x).toBeGreaterThan(g.rects[i].x);
            expect(z.x + z.w).toBeLessThan(g.rects[i].x + g.rects[i].w);
            // at touch the 44-px area may reach 1 px into the next row's top border, never further
            expect(z.y + z.h).toBeLessThanOrEqual(g.rects[i].y + g.rects[i].h + (hitH - ADD_FIELD_H) / 2 - CELL_PADDING);
          }),
        );
      }
    });
  }
});

// --- hit test and priority -----------------------------------------------------------------------------------------------

describe('zoneHit, armedDeleteCell and boardDropTarget: the armed zone under the pointer wins over the cell', () => {
  const layout = computeBoardLayout(fixture('comfortable', CELL_FOOTER_ADD));
  const g = boardGeometry(layout);
  const cols = layout.cellX.length;
  const at = (week: string, col: number) => layout.rows.findIndex((r) => r.week === week) * cols + col;
  const zoneOf = (i: number) => deleteZoneRect(g.rects[i], ADD_FIELD_H);
  const mid = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  it('a point in a zone hits that cell; the cards above and the lane around it do not', () => {
    const i = at(W43, 2);
    const z = zoneOf(i);
    const r = g.rects[i];
    expect(zoneHit(mid(z).x, mid(z).y, r, false, 8, ADD_FIELD_H)).toBe(true);
    // edges count (entered exactly at the edge)
    expect(zoneHit(z.x, z.y, r, false, 8, ADD_FIELD_H)).toBe(true);
    expect(zoneHit(z.x + z.w, z.y + z.h, r, false, 8, ADD_FIELD_H)).toBe(true);
    // 1 px above the zone (the gap to the last card), 1 px left of it (the cell's padding)
    expect(zoneHit(mid(z).x, z.y - 1, r, false, 8, ADD_FIELD_H)).toBe(false);
    expect(zoneHit(z.x - 1, mid(z).y, r, false, 8, ADD_FIELD_H)).toBe(false);
    // the middle of the cell (cards) is no zone
    expect(zoneHit(mid(r).x, r.y + 20, r, false, 8, ADD_FIELD_H)).toBe(false);
  });

  it('hysteresis: the current zone is left only 8 px outside; jitter at its edge changes nothing', () => {
    const i = at(W42, 1);
    const z = zoneOf(i);
    let inside = zoneHit(mid(z).x, mid(z).y, g.rects[i], false, 8, ADD_FIELD_H);
    expect(inside).toBe(true);
    for (const dy of [-1, -3, 2, -5, -8, -2, 0]) {
      inside = zoneHit(mid(z).x, z.y + dy, g.rects[i], inside, 8, ADD_FIELD_H);
      expect(inside, `at ${dy}`).toBe(true);
    }
    expect(zoneHit(mid(z).x, z.y - 8, g.rects[i], true, 8, ADD_FIELD_H)).toBe(true);
    expect(zoneHit(mid(z).x, z.y - 9, g.rects[i], true, 8, ADD_FIELD_H)).toBe(false);
  });

  it('neighbouring zones never touch, not even grown by the hysteresis: a hover never jumps zone to zone', () => {
    for (let i = 0; i < g.rects.length; i++) {
      for (let j = i + 1; j < g.rects.length; j++) {
        const a = zoneOf(i);
        const b = zoneOf(j);
        const apart = a.x + a.w + 8 < b.x - 8 || b.x + b.w + 8 < a.x - 8 || a.y + a.h + 8 < b.y - 8 || b.y + b.h + 8 < a.y - 8;
        expect(apart, `zones ${i} and ${j}`).toBe(true);
      }
    }
  });

  it('priority: pointer on the zone of one cell, ghost centre in another cell → the zone, no cell', () => {
    const zi = at(W42, 2);
    const z = zoneOf(zi);
    const ghost = mid(g.rects[at(W42, 1)]);
    // without lift places (null): only the zones drawn now
    expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, null, zi, -1, at(W42, 1), 8, ADD_FIELD_H, {}, '')).toEqual({ zone: zi, anchor: ZONE_HERE, cell: -1 });
    // the ghost's centre over its own cell's zone while the pointer is above it: the pointer decides – the cell, as before
    const own = at(W41, 0);
    const oz = zoneOf(own);
    expect(boardDropTarget(mid(oz).x, g.rects[own].y + 10, mid(oz).x, mid(oz).y, g.cells, null, own, -1, -1, 8, ADD_FIELD_H, {}, '')).toEqual({ zone: -1, anchor: ZONE_HERE, cell: own });
    // no zone under the pointer: the cell under the ghost with its own hysteresis (as hitTest)
    const c = g.rects[at(W43, 0)];
    expect(boardDropTarget(c.x + 5, c.y + 5, c.x + c.w + 6, c.y + 20, g.cells, null, at(W43, 0), -1, at(W43, 0), 8, ADD_FIELD_H, {}, '')).toEqual({ zone: -1, anchor: ZONE_HERE, cell: at(W43, 0) });
    expect(boardDropTarget(c.x + 5, c.y + 5, c.x + c.w + 6, c.y + 20, g.cells, null, at(W43, 0), -1, -1, 8, ADD_FIELD_H, {}, '')).toEqual({ zone: -1, anchor: ZONE_HERE, cell: -1 });
  });

  it('P05-B5: in a band that scrolls the board under the pointer no zone counts – the cell under the ghost’s centre does; drawn and lift places alike', () => {
    const zi = at(W42, 2);
    const z = zoneOf(zi);
    const ghost = mid(g.rects[at(W42, 1)]);
    // zones off: the pointer on a zone, its current zone too – the cell under the ghost, no zone, no lift place
    expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, null, zi, zi, at(W42, 1), 8, ADD_FIELD_H, {}, '', false)).toEqual({ zone: -1, anchor: ZONE_HERE, cell: at(W42, 1) });
    expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, g.rects, zi, -1, -1, 8, ADD_FIELD_H, {}, '', false)).toEqual({ zone: -1, anchor: ZONE_HERE, cell: at(W42, 1) });
    const spot = boardDropSpot(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, g.rects, zi, { zone: zi, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 }, 8, ADD_FIELD_H, {}, '', INSERT_DEADZONE_PX, false);
    expect(spot.zone).toBe(-1);
    expect(spot.cell).toBe(at(W42, 1));
    // zones on (out of the band): the zone again
    expect(boardDropSpot(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, null, zi, { zone: -1, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 }, 8, ADD_FIELD_H, {}, '', INSERT_DEADZONE_PX).zone).toBe(zi);
  });

  it('P05-B5 scrollsUnderPointer: the band moves content only where it can still scroll that way', () => {
    const view = 800;
    const zone = AUTO_SCROLL.zoneMouse;
    const up = autoScrollVelocity(20, 0, view, zone, 1);
    const down = autoScrollVelocity(view - 20, 0, view, zone, 1);
    const none = autoScrollVelocity(400, 0, view, zone, 1);
    expect(scrollsUnderPointer(up, 300, 5000)).toBe(true);
    expect(scrollsUnderPointer(up, 0, 5000), 'at the top nothing moves up').toBe(false);
    expect(scrollsUnderPointer(down, 300, 5000)).toBe(true);
    expect(scrollsUnderPointer(down, 5000, 5000), 'at the end nothing moves down').toBe(false);
    expect(scrollsUnderPointer(none, 300, 5000)).toBe(false);
    // the edge of the band: 1 px inside counts, the band's line itself not
    expect(scrollsUnderPointer(autoScrollVelocity(zone - 1, 0, view, zone, 1), 300, 5000)).toBe(true);
    expect(scrollsUnderPointer(autoScrollVelocity(zone, 0, view, zone, 1), 300, 5000)).toBe(false);
  });

  it('touch: the 44-px area is the zone (the finger covers the strip)', () => {
    const lt = computeBoardLayout(fixture('comfortable', CELL_FOOTER_ADD_TOUCH));
    const gt = boardGeometry(lt);
    const i = 1 * lt.cellX.length + 1;
    const strip = deleteZoneRect(gt.rects[i], ADD_FIELD_H);
    const cx = strip.x + strip.w / 2;
    // 8 px above the visible strip is still the zone at touch, not with the mouse
    expect(zoneHit(cx, strip.y - 8, gt.rects[i], false, 8, ADD_FIELD_HIT)).toBe(true);
    expect(zoneHit(cx, strip.y - 8, gt.rects[i], false, 8, ADD_FIELD_H)).toBe(false);
  });
});

// --- r12fs/fs2: one zone, at the hand ------------------------------------------------------------------------------------

describe('r12fs/fs2 (V286): only the armed cell’s „+ Element“ is a zone – the cell under the pointer', () => {
  for (const [mode, footer, hitH] of [
    ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
    ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
  ] as const) {
    const layout = computeBoardLayout(fixture('comfortable', footer));
    const g = boardGeometry(layout);
    const cols = layout.cellX.length;
    const at = (week: string, col: number) => layout.rows.findIndex((r) => r.week === week) * cols + col;
    const mid = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

    it(`${mode}: armedDeleteCell – the cell under the pointer; the current one first and kept with hysteresis (cell and zone); outside every cell it stays`, () => {
      const a = at(W42, 1);
      const b = at(W42, 2);
      const r = g.rects[a];
      // start: none → the cell under the pointer
      expect(armedDeleteCell(mid(r).x, mid(r).y, g.rects, -1, 8, hitH)).toBe(a);
      // the current one is kept up to 8 px into the neighbour, then the neighbour takes it
      expect(armedDeleteCell(r.x + r.w + 7, mid(r).y, g.rects, a, 8, hitH)).toBe(a);
      const nb = g.rects[b];
      expect(armedDeleteCell(nb.x + 9, mid(nb).y, g.rects, a, 8, hitH)).toBe(b);
      // the zone keeps its cell even where its hit area reaches below the cell (touch: 1 px), and 8 px around it
      const z = deleteZoneRect(r, hitH);
      expect(armedDeleteCell(mid(z).x, z.y + z.h + 7, g.rects, a, 8, hitH)).toBe(a);
      // the row below: down past the hysteresis the cell under the pointer
      const below = at(W43, 1);
      expect(armedDeleteCell(mid(g.rects[below]).x, g.rects[below].y + 20, g.rects, a, 8, hitH)).toBe(below);
      // outside every cell (left of the board, the gap between columns beyond the hysteresis, NaN under the frozen pane): stays
      expect(armedDeleteCell(-50, mid(r).y, g.rects, a, 8, hitH)).toBe(a);
      expect(armedDeleteCell(NaN, NaN, g.rects, b, 8, hitH)).toBe(b);
      expect(armedDeleteCell(-50, mid(r).y, g.rects, -1, 8, hitH)).toBe(-1);
    });

    it(`${mode}: only the armed zone is hit – another cell’s zone under the pointer counts only once that cell is armed`, () => {
      const zi = at(W42, 2);
      const z = deleteZoneRect(g.rects[zi], hitH);
      const ghost = mid(g.rects[at(W42, 1)]);
      // armed elsewhere: the pointer on this zone does not hit it – the cell under the ghost's centre
      expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, g.rects, at(W42, 1), -1, -1, 8, hitH, {}, '')).toEqual({ zone: -1, anchor: ZONE_HERE, cell: at(W42, 1) });
      // nothing armed (Shift held): no zone
      expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, g.rects, -1, -1, -1, 8, hitH, {}, '').zone).toBe(-1);
      // the controller's order: armed from the pointer, then the hit – the zone
      const armed = armedDeleteCell(mid(z).x, mid(z).y, g.rects, at(W42, 1), 8, hitH);
      expect(armed).toBe(zi);
      expect(boardDropTarget(mid(z).x, mid(z).y, ghost.x, ghost.y, g.cells, g.rects, armed, -1, -1, 8, hitH, {}, '')).toEqual({ zone: zi, anchor: ZONE_HERE, cell: -1 });
    });
  }
});

// --- the removal state in the delta relayout -------------------------------------------------------------------------

describe('removalMove: over a zone every gap closes, the rows keep their heights, the zones stay put', () => {
  for (const density of ['comfortable', 'compact'] as const) {
    it(`rest → removal: the source cell closes up, the dragged card is hidden, no row and no zone moves (${density})`, () => {
      const input = fixture(density, CELL_FOOTER_ADD);
      const base = computeBoardLayout(input);
      const view0 = fullView(base, 'g1');
      const hold = view0.geometry.rowHeights;
      const removal = removalMove('g1', heightOf(input, 'g1'), W43, 'c3', hold);
      const delta = relayoutAffected(base.models, base.rows.map((r) => r.height), null, removal, paramsOf(base, input), base.cellX);
      expect(delta.firstChangedRow).toBe(-1);
      expect(delta.rowHeights).toEqual(hold);
      // the cards below the dragged one move up in their cell, the dragged one gets the hidden target
      const moved = Object.fromEntries(delta.deltas.map((d) => [d.itemId, d]));
      expect(moved.g2.dy).toBeLessThan(0);
      expect(moved.g3.dy).toBeLessThan(0);
      expect(moved.g0).toBeUndefined();
      expect(moved.g1).toMatchObject({ week: '', rowIndex: -1, dx: 0, dy: 0 });
      const view1 = step(input, base, view0, null, removal, 'g1');
      expect(zones(view1, ADD_FIELD_H)).toEqual(zones(view0, ADD_FIELD_H));
      // W43 is held: its c3 cell would be shorter without the card
      const w43 = base.rows.findIndex((r) => r.week === W43);
      expect(computeBoardLayout(applyMove(input, removal)).rows[w43].height).toBeLessThan(view1.geometry.rowHeights[w43]);
    });
  }

  it('from a gap in another row: entering the zone closes that gap too, without shrinking any row', () => {
    const input = fixture('comfortable', CELL_FOOTER_ADD);
    const base = computeBoardLayout(input);
    const into = mv(input, 'g1', [W43, 'c3'], [W41, 'c1'], 0);
    const viewIn = step(input, base, fullView(base, 'g1'), null, into, 'g1');
    // the gap made W41 taller (c1 is its tallest cell)
    const w41 = base.rows.findIndex((r) => r.week === W41);
    expect(viewIn.geometry.rowHeights[w41]).toBeGreaterThan(base.rows[w41].height);
    const removal = removalMove('g1', heightOf(input, 'g1'), W43, 'c3', viewIn.geometry.rowHeights);
    const viewOut = step(input, base, viewIn, into, removal, 'g1');
    expect(viewOut.geometry.rowHeights).toEqual(viewIn.geometry.rowHeights);
    expect(zones(viewOut, ADD_FIELD_H)).toEqual(zones(viewIn, ADD_FIELD_H));
    // a0 is back on its rest slot (no gap above it), the dragged card hidden
    expect(viewOut.targets.a0).toEqual(fullView(base, 'g1').targets.a0);
    expect(viewOut.targets.g1.week).toBe('');
  });

  it('leaving the zone lands on the full layout of the new target – held rows settle, the card comes back with a delta', () => {
    const input = fixture('comfortable', CELL_FOOTER_ADD);
    const base = computeBoardLayout(input);
    const into = mv(input, 'g1', [W43, 'c3'], [W41, 'c1'], 0);
    const viewIn = step(input, base, fullView(base, 'g1'), null, into, 'g1');
    const removal = removalMove('g1', heightOf(input, 'g1'), W43, 'c3', viewIn.geometry.rowHeights);
    const viewZone = step(input, base, viewIn, into, removal, 'g1');
    const next = mv(input, 'g1', [W43, 'c3'], [W42, 'c1'], 0);
    const delta = relayoutAffected(base.models, base.rows.map((r) => r.height), removal, next, paramsOf(base, input), base.cellX);
    // W41 is laid out anew although no card moves in it: its hold goes
    expect(delta.rowIndices).toContain(base.rows.findIndex((r) => r.week === W41));
    expect(delta.deltas.find((d) => d.itemId === 'g1')).toMatchObject({ week: W42 });
    step(input, base, viewZone, removal, next, 'g1');
  });

  it('cancel over the zone (Esc): back to rest exactly, the card returns to its source slot', () => {
    const input = fixture('compact', CELL_FOOTER_ADD);
    const base = computeBoardLayout(input);
    const view0 = fullView(base, 'g1');
    const removal = removalMove('g1', heightOf(input, 'g1'), W43, 'c3', view0.geometry.rowHeights);
    const viewZone = step(input, base, view0, null, removal, 'g1');
    const back = step(input, base, viewZone, removal, null, 'g1');
    expect(back.targets.g1).toEqual(view0.targets.g1);
    expect(back.geometry).toEqual(view0.geometry);
  });

  it('a whole drag: rest → gap → zone → other zone (same hold) → gap elsewhere → zone → cancel, each step equal to the full layout', () => {
    const input = fixture('comfortable', CELL_FOOTER_ADD);
    const base = computeBoardLayout(input);
    const from: [string, string] = [W42, 'c2'];
    const id = 'd0';
    const h = heightOf(input, id);
    let view = fullView(base, id);
    let prev: MoveSpec | null = null;
    const go = (next: MoveSpec | null) => {
      view = step(input, base, view, prev, next, id);
      prev = next;
    };
    go(mv(input, id, from, [W43, 'c3'], 4));
    const z1 = removalMove(id, h, W42, 'c2', view.geometry.rowHeights);
    const zonesBefore = zones(view, ADD_FIELD_H);
    go(z1);
    expect(zones(view, ADD_FIELD_H)).toEqual(zonesBefore);
    go(removalMove(id, h, W42, 'c2', view.geometry.rowHeights));
    go(mv(input, id, from, [W44, 'c3'], 0));
    go(removalMove(id, h, W42, 'c2', view.geometry.rowHeights));
    go(null);
    expect(view).toEqual(fullView(base, id));
  });

  it('property: from any target, entering a zone never moves a zone (every cell, every index, both densities, mouse and touch)', () => {
    for (const density of ['comfortable', 'compact'] as const) {
      for (const [footer, hitH] of [
        [CELL_FOOTER_ADD, ADD_FIELD_H],
        [CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
      ] as const) {
        const input = fixture(density, footer);
        const base = computeBoardLayout(input);
        for (const [id, from] of [
          ['g1', [W43, 'c3']],
          ['a0', [W41, 'c1']],
          ['k1', [W44, 'c2']],
        ] as const) {
          for (const w of input.weeks) {
            for (const col of ['c1', 'c2', 'c3']) {
              const count = (w.cells[col] ?? []).filter((m) => m.id !== id).length;
              for (let index = 0; index <= count; index++) {
                const into = mv(input, id, [from[0], from[1]], [w.week, col], index);
                const viewIn = step(input, base, fullView(base, id), null, into, id);
                const removal = removalMove(id, heightOf(input, id), from[0], from[1], viewIn.geometry.rowHeights);
                const viewZone = step(input, base, viewIn, into, removal, id);
                expect(zones(viewZone, hitH), `${density} ${id} → ${w.week}/${col}/${index}`).toEqual(zones(viewIn, hitH));
              }
            }
          }
        }
      }
    }
  });

  it('isRemovalMove: only the removal state', () => {
    const input = fixture('comfortable', CELL_FOOTER_ADD);
    expect(isRemovalMove(null)).toBe(false);
    expect(isRemovalMove(mv(input, 'g1', [W43, 'c3'], [W41, 'c2'], 0))).toBe(false);
    expect(isRemovalMove(removalMove('g1', 40, W43, 'c3', []))).toBe(true);
  });
});

// --- P05-B1 and P05-B4: the zone where it stood at the lift, the end of a list ------------------------------------------

/**
 * The board controller's decision step (useBoardDrag hitAndRelayout + enterDeleteZone + relayout), built from the core functions
 * it uses: a zone under the pointer (drawn, then – only while the card is in a cell – at its lift place, below what its cell
 * draws there) wins; entering one puts the card out of every cell with the rows held – at their lift heights for a lift place,
 * at their current heights for a drawn zone –; otherwise the cell under the ghost's centre with its insertion index, every cell
 * target holding the rows at their lift heights.
 */
interface Sim {
  move: MoveSpec | null;
  view: DragView;
  zone: number;
  atLift: boolean;
  cell: number;
  index: number;
  /** The armed cell (r12fs/fs2, deleteCell); absent = the cell of the state (or its zone). */
  armed?: number;
}

interface SimCtx {
  input: BoardLayoutInput;
  base: BoardLayout;
  params: LayoutParams;
  baseHeights: number[];
  lift: DragView;
  id: Id;
  height: number;
  from: [string, string];
  hitH: number;
}

function simContext(input: BoardLayoutInput, id: Id, hitH: number): SimCtx {
  const base = computeBoardLayout(input);
  const lift = fullView(base, id);
  const cellIndex = lift.geometry.cells.findIndex((c) => c.itemIds.includes(id));
  const cell = lift.geometry.cells[cellIndex];
  return { input, base, params: paramsOf(base, input), baseHeights: base.rows.map((r) => r.height), lift, id, height: heightOf(input, id), from: [cell.week, cell.columnId], hitH };
}

function simStart(ctx: SimCtx): Sim {
  const cell = ctx.lift.geometry.cells.findIndex((c) => c.itemIds.includes(ctx.id));
  return { move: null, view: ctx.lift, zone: -1, atLift: false, cell, index: ctx.lift.geometry.cells[cell].itemIds.indexOf(ctx.id), armed: cell };
}

function simApply(ctx: SimCtx, s: Sim, next: MoveSpec | null): DragView {
  const delta = relayoutAffected(ctx.base.models, ctx.baseHeights, s.move, next, ctx.params, ctx.base.cellX);
  return applyRelayoutDelta(s.view, delta, ctx.base.models, ctx.id);
}

/** A move of the dragged card into cell `ci` at `index`, holding the rows at their lift heights (as the controller does). */
function simMove(ctx: SimCtx, ci: number, index: number): MoveSpec {
  const c = ctx.lift.geometry.cells[ci];
  return { itemId: ctx.id, height: ctx.height, fromWeek: ctx.from[0], fromColumnId: ctx.from[1], toWeek: c.week, toColumnId: c.columnId, toIndex: index, holdHeights: ctx.baseHeights };
}

/**
 * One decision at pointer (px, py) with the ghost's centre at (cx, cy), content coordinates – through boardDropSpot, the core
 * function the controller calls (P13-B12: before, the simulation took the index from midpoints the controller no longer read).
 */
function simDecide(ctx: SimCtx, s: Sim, px: number, py: number, cx: number, cy: number): Sim {
  const g = s.view.geometry;
  const lift = isRemovalMove(s.move) ? null : ctx.lift.geometry.rects;
  const section = s.cell >= 0 ? freeSectionOf(g.cells[s.cell]) : -1;
  // r12fs/fs2: the armed cell follows the pointer first (useBoardDrag hitAndRelayout)
  const armed = armedDeleteCell(px, py, g.rects, s.armed ?? (s.cell >= 0 ? s.cell : s.zone), 8, ctx.hitH);
  // r14-gl8: the lift rectangles also over a zone (an empty cell's line, as the controller passes them)
  const t = boardDropSpot(px, py, cx, cy, g.cells, lift, armed, { zone: s.zone, anchor: ZONE_HERE, cell: s.cell, section, index: s.index }, 8, ctx.hitH, s.view.targets, ctx.id, INSERT_DEADZONE_PX, true, 0, undefined, ctx.lift.geometry.rects);
  if (t.zone >= 0) {
    if (t.zone === s.zone) return { ...s, armed };
    // out already: only the hover moves
    if (isRemovalMove(s.move)) return { ...s, zone: t.zone, armed };
    const atLift = t.anchor === ZONE_AT_LIFT;
    const next = removalMove(ctx.id, ctx.height, ctx.from[0], ctx.from[1], atLift ? ctx.baseHeights : g.rowHeights);
    return { move: next, view: simApply(ctx, s, next), zone: t.zone, atLift, cell: -1, index: -1, armed };
  }
  const off = s.zone >= 0 ? { ...s, zone: -1, armed } : { ...s, armed };
  if (t.cell < 0) return off;
  const same = t.cell === off.cell;
  const idx = t.index;
  if (same && idx === off.index) return off;
  const next = simMove(ctx, t.cell, idx);
  return { move: next, view: simApply(ctx, off, next), zone: -1, atLift: false, cell: t.cell, index: idx, armed };
}

/** The fixture with narrow columns: one sub-column per cell (below 468 px), checked. */
function singleColumn(input: BoardLayoutInput): BoardLayoutInput {
  const narrow = { ...input, viewportWidth: 1100, settings: { ...input.settings, stdColumnWidth: 320 } };
  expect(computeBoardLayout(narrow).rows.every((r) => r.cells.every((c) => c.subColumns === 1))).toBe(true);
  return narrow;
}

/**
 * Where cell `ci`'s list ends in the state `move`, from the full reference layout (independent of the controller's patched
 * targets): the lowest bottom it draws, less half the dragged card when its slot is in the cell – the middle of the slot the
 * card has at the end of the list.
 */
function drawnFloorRef(input: BoardLayoutInput, move: MoveSpec | null, ci: number, id: Id): number {
  const layout = referenceLayout(input, move);
  const cols = layout.cellX.length;
  const row = layout.rows[Math.floor(ci / cols)];
  const cell = row.cells[ci % cols];
  let bottom = -Infinity;
  let half = 0;
  for (const s of cell.slots) {
    bottom = Math.max(bottom, row.top + s.y + s.height);
    if (s.itemId === id) half = s.height / 2;
  }
  return bottom - half;
}

const key = (s: Sim) => `${s.zone}|${s.atLift}|${s.move ? `${s.move.toWeek}/${s.move.toColumnId}/${s.move.toIndex}` : 'rest'}`;
const centre = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

describe('P05-B1: aimed straight at the „Löschen“ seen at the lift, the zone is hit', () => {
  const cards = (input: BoardLayoutInput) => input.weeks.flatMap((w) => Object.values(w.cells).flatMap((list) => list.map((m) => m.id)));

  it('boardDropTarget: a zone drawn under the pointer wins; else its lift place where its cell draws nothing (ZONE_AT_LIFT); hysteresis', () => {
    // one sub-column; W44: c1 („m“) has room above its zone, c2 („ss“) is the row's tallest cell
    const input = singleColumn(fixture('comfortable', CELL_FOOTER_ADD));
    const ctx = simContext(input, 'b0', ADD_FIELD_H);
    const cols = ctx.base.cellX.length;
    const zi = ctx.base.rows.findIndex((r) => r.week === W44) * cols;
    const s0 = simStart(ctx);
    // the card at the end of W44/c1: the row grows (c1 gets taller than c2), every zone of the row moves down
    const next = simMove(ctx, zi, 1);
    const view = simApply(ctx, s0, next);
    const g = view.geometry;
    const lifted = deleteZoneRect(ctx.lift.geometry.rects[zi], ADD_FIELD_H);
    const drawn = deleteZoneRect(g.rects[zi], ADD_FIELD_H);
    expect(drawn.y - lifted.y, 'the slot moved the zone down').toBeGreaterThan(lifted.h / 2);
    // the slot's middle lies above the lift place's centre: below it, the lift place counts
    const floor = liftPlaceFloor(g.cells[zi], view.targets, 'b0');
    expect(floor).toBe(drawnFloorRef(input, next, zi, 'b0'));
    expect(floor).toBeLessThan(centre(lifted).y);
    const dt = (px: number, py: number, zone: number, cell: number) => boardDropTarget(px, py, px, py, g.cells, ctx.lift.geometry.rects, zi, zone, cell, 8, ADD_FIELD_H, view.targets, 'b0');
    // pointer on the lift place (now below the slot, above the drawn zone): the zone, at the lift
    expect(dt(centre(lifted).x, centre(lifted).y, -1, zi)).toEqual({ zone: zi, anchor: ZONE_AT_LIFT, cell: -1 });
    // pointer on the drawn zone: the zone, here
    expect(dt(centre(drawn).x, centre(drawn).y, -1, zi)).toEqual({ zone: zi, anchor: ZONE_HERE, cell: -1 });
    // the drawn zone held: 8 px outside it stays
    expect(dt(centre(drawn).x, drawn.y - 8, zi, -1).zone).toBe(zi);
    // over the slot's upper half the slot is the target: the cell
    expect(dt(centre(lifted).x, floor - 1, -1, zi)).toEqual({ zone: -1, anchor: ZONE_HERE, cell: zi });
    // no lift places (the card is over a zone): only the drawn ones
    expect(boardDropTarget(centre(lifted).x, centre(lifted).y, 0, 0, g.cells, null, zi, -1, -1, 8, ADD_FIELD_H, view.targets, 'b0').zone).toBe(-1);
    // the slot before c1's card instead: the same floor (the middle of the slot at the end of the list), the same decision – it
    // does not hang on the insertion index of the moment
    const before = simMove(ctx, zi, 0);
    const v0 = simApply(ctx, s0, before);
    expect(liftPlaceFloor(v0.geometry.cells[zi], v0.targets, 'b0')).toBe(floor);
    expect(boardDropTarget(centre(lifted).x, centre(lifted).y, centre(lifted).x, centre(lifted).y, v0.geometry.cells, ctx.lift.geometry.rects, zi, -1, zi, 8, ADD_FIELD_H, v0.targets, 'b0')).toEqual({ zone: zi, anchor: ZONE_AT_LIFT, cell: -1 });
    // a cell without the slot: below its cards (W44/c2 while the slot is in c1)
    const c2 = zi + 1;
    const bottomC2 = Math.max(...g.cells[c2].itemIds.map((x) => g.cells[c2].y + view.targets[x].y + view.targets[x].h));
    expect(liftPlaceFloor(g.cells[c2], view.targets, 'b0')).toBe(bottomC2);
  });

  it('P05-B4: in a row’s tallest cell the slot at the end of the list covers the zone’s lift place – there it is the end of the list, for every card', () => {
    for (const [mode, footer, hitH] of [
      ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
      ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
    ] as const) {
      const input = singleColumn(fixture('comfortable', footer));
      const cols = computeBoardLayout(input).cellX.length;
      for (const id of cards(input)) {
        const ctx = simContext(input, id, hitH);
        ctx.base.rows.forEach((row, r) => {
          // the row's tallest cell at the lift, its zone right under its last card (not the dragged card's own cell: that one
          // closes up when the card leaves it)
          const counts = row.cells.map((c) => c.slots.filter((x) => x.itemId !== id).length);
          const content = row.cells.map((c) => Math.max(0, ...c.slots.map((x) => x.y + x.height)));
          const tc = content.indexOf(Math.max(...content));
          if (counts[tc] === 0 || row.cells[tc].slots.some((x) => x.itemId === id)) return;
          const ci = r * cols + tc;
          const lifted = deleteZoneRect(ctx.lift.geometry.rects[ci], hitH);
          for (const index of [counts[tc], counts[tc] - 1]) {
            // index = count: the slot at the end; count − 1: the slot before the last card, which now lies over the lift place
            const next = simMove(ctx, ci, index);
            const view = simApply(ctx, simStart(ctx), next);
            const drawn = deleteZoneRect(view.geometry.rects[ci], hitH);
            for (let y = lifted.y; y <= lifted.y + lifted.h; y += 2) {
              for (const fx of [0.1, 0.5, 0.9]) {
                const px = lifted.x + lifted.w * fx;
                const t = boardDropTarget(px, y, px, y, view.geometry.cells, ctx.lift.geometry.rects, ci, -1, ci, 8, hitH, view.targets, id);
                const label = `${mode} ${id} → ${row.week}/${row.cells[tc].columnId}/${index} at ${Math.round(y - lifted.y)} px`;
                if (y >= drawn.y) expect(t.anchor, label).toBe(ZONE_HERE);
                else expect(t, label).toEqual({ zone: -1, anchor: ZONE_HERE, cell: ci });
              }
            }
          }
        });
      }
    }
  });

  it('P05-B4: a lift place never takes the card above the end of its own cell’s list (its cards, the upper half of the slot at the end) – every cell, every index, both densities', () => {
    let points = 0;
    for (const density of ['comfortable', 'compact'] as const) {
      const input = fixture(density, CELL_FOOTER_ADD);
      for (const id of ['b0', 'g1', 'a0', 'k1', 'd0']) {
        const ctx = simContext(input, id, ADD_FIELD_H);
        ctx.lift.geometry.cells.forEach((c, ci) => {
          const count = c.itemIds.filter((x) => x !== id).length;
          for (let index = 0; index <= count; index++) {
            const next = simMove(ctx, ci, index);
            const view = simApply(ctx, simStart(ctx), next);
            // every cell's lift place, over what that cell draws now (independent reference): never its zone at the lift
            view.geometry.cells.forEach((_, cj) => {
              const lifted = deleteZoneRect(ctx.lift.geometry.rects[cj], ADD_FIELD_H);
              const floor = drawnFloorRef(input, next, cj, id);
              for (let y = lifted.y; y <= lifted.y + lifted.h && y < floor; y += 2) {
                const px = lifted.x + lifted.w / 2;
                const t = boardDropTarget(px, y, px, y, view.geometry.cells, ctx.lift.geometry.rects, cj, -1, ci, 8, ADD_FIELD_H, view.targets, id);
                expect(t.zone === cj && t.anchor === ZONE_AT_LIFT, `${density} ${id} → ${c.week}/${c.columnId}/${index}: cell ${cj} at ${y}`).toBe(false);
                points++;
              }
            });
          }
        });
      }
    }
    expect(points).toBeGreaterThan(500);
  });

  it('every target holds the rows at least at their lift heights: no zone ever moves up, each step equal to the full layout with that hold', () => {
    for (const density of ['comfortable', 'compact'] as const) {
      const input = fixture(density, CELL_FOOTER_ADD);
      const base = computeBoardLayout(input);
      const hold = base.rows.map((r) => r.height);
      for (const id of cards(input)) {
        const view0 = fullView(base, id);
        const src = view0.geometry.cells.find((cl) => cl.itemIds.includes(id))!;
        for (const w of input.weeks) {
          for (const col of ['c1', 'c2', 'c3']) {
            const count = (w.cells[col] ?? []).filter((m) => m.id !== id).length;
            for (let index = 0; index <= count; index++) {
              const move: MoveSpec = { ...mv(input, id, [src.week, src.columnId], [w.week, col], index), holdHeights: hold };
              const view = step(input, base, view0, null, move, id);
              view.geometry.rowHeights.forEach((h, r) => expect(h, `${density} ${id} → ${w.week}/${col}/${index} row ${r}`).toBeGreaterThanOrEqual(hold[r]));
              zones(view, ADD_FIELD_H).forEach((z, i) => expect(z.y).toBeGreaterThanOrEqual(zones(view0, ADD_FIELD_H)[i].y));
            }
          }
        }
      }
    }
  });

  for (const [mode, footer, hitH] of [
    ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
    ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
  ] as const) {
    it(`${mode}: a straight path from every card to every zone’s lift place ends on that zone – or, where that zone’s cell made room right there, in that room with the zone right below it (three grips)`, () => {
      const input = fixture('comfortable', footer);
      let paths = 0;
      let onZone = 0;
      let emptyPaths = 0;
      for (const id of cards(input)) {
        const ctx = simContext(input, id, hitH);
        const t = ctx.lift.targets[id];
        const top = ctx.lift.rows[t.week].top;
        const liftZones = zones(ctx.lift, hitH);
        // grips: a quarter in from the left at mid height (the ghost's centre leads by a quarter card), near the top, near the bottom
        for (const [gx, gy] of [
          [0.25, 0.5],
          [0.2, 0.15],
          [0.75, 0.85],
        ]) {
          const p0 = { x: t.x + t.w * gx, y: top + t.y + t.h * gy };
          const lead = { x: t.w / 2 - t.w * gx, y: t.h / 2 - t.h * gy };
          liftZones.forEach((z, zi) => {
            const goal = centre(z);
            let s = simStart(ctx);
            for (let k = 1; k <= 30; k++) {
              const px = p0.x + ((goal.x - p0.x) * k) / 30;
              const py = p0.y + ((goal.y - p0.y) * k) / 30;
              s = simDecide(ctx, s, px, py, px + lead.x, py + lead.y);
            }
            // held there a moment (the spec holds 350 ms): the decision settles on what the last step drew
            for (let k = 0; k < 3; k++) s = simDecide(ctx, s, goal.x, goal.y, goal.x + lead.x, goal.y + lead.y);
            const label = `${id} grip ${gx}/${gy} → zone ${zi}`;
            // r14-gl8 (GPV1, rule (a)): an empty cell's field is no target straight away – its slot opens first; the share below
            // counts the filled cells' zones (changed expectation: before, all zones)
            const emptyZone = ctx.lift.geometry.cells[zi].itemIds.every((x) => x === id);
            if (emptyZone) emptyPaths++;
            else paths++;
            if (s.zone === zi) {
              if (!emptyZone) onZone++;
              expect(isRemovalMove(s.move), label).toBe(true);
              // the zone the release deletes into is where the pointer is (it came back to its lift place, or never left it) – at
              // most the hysteresis away, when it was entered where a gap had moved it by less than its height
              const drawn = deleteZoneRect(s.view.geometry.rects[zi], hitH);
              expect(drawn.y - 8 <= goal.y && goal.y <= drawn.y + drawn.h + 8, `${label}: zone under the pointer`).toBe(true);
              return;
            }
            // P05-B4: the zone's own cell holds the card's slot, and the aimed point is what that cell draws now (a card or the
            // slot's upper half, or the zone's place is mostly covered) – the release puts the card there, as before the zones
            expect(s.zone, label).toBe(-1);
            // r14-gl8 (GPV1, rule (a)): an empty cell has no lift place and its field counts only once the card's slot is open in
            // it – the aimed point lands where the slot opened: in the zone's cell, or (a grip near the card's top, the ghost's
            // centre a row lower) in the cell under the ghost's centre (changed expectation: before, the zone's own cell or its
            // zone; now never „Löschen“ while the slot is open elsewhere)
            const liftCell = ctx.lift.geometry.rects[zi];
            const empty = ctx.lift.geometry.cells[zi].itemIds.every((x) => x === id);
            if (empty && s.cell !== zi) {
              expect(s.cell, `${label}: lands where the slot opened`).toBeGreaterThanOrEqual(0);
              expect(s.view.geometry.cells[s.cell].itemIds, `${label}: the slot open there`).toContain(id);
              return;
            }
            expect(s.cell, `${label}: in the zone's own cell`).toBe(zi);
            const lifted = liftZones[zi];
            const floor = drawnFloorRef(input, s.move, zi, id);
            // (the empty cell: its slot opens, the row grows, and the aimed point – in the row as it stood at the lift – is the
            // landing; the field counts only below the row's old bottom)
            if (empty) expect(goal.y, `${label}: in the row as it stood`).toBeLessThan(liftCell.y + liftCell.h);
            else expect(goal.y < floor || floor > lifted.y + lifted.h / 2, `${label}: over what the cell draws`).toBe(true);
            // the zone is right below the room: on down onto it as drawn (2 px a step, as a hand following it), the zone takes the
            // card within about a card's height, and it stays under the pointer – the release deletes there
            const drawn = deleteZoneRect(s.view.geometry.rects[zi], hitH);
            expect(drawn.y - goal.y, `${label}: zone right below`).toBeLessThanOrEqual(t.h + 2 * 8 + hitH);
            let py = goal.y;
            while (s.zone !== zi && py < goal.y + t.h + 2 * 8 + hitH) {
              py += 2;
              s = simDecide(ctx, s, goal.x, py, goal.x + lead.x, py + lead.y);
            }
            expect(s.zone, `${label}: on down onto the drawn zone`).toBe(zi);
            for (let k = 0; k < 3; k++) s = simDecide(ctx, s, goal.x, py, goal.x + lead.x, py + lead.y);
            const now = deleteZoneRect(s.view.geometry.rects[zi], hitH);
            expect(s.zone, `${label}: settled on the zone`).toBe(zi);
            expect(now.y - 8 <= py && py <= now.y + now.h + 8, `${label}: drawn zone under the pointer`).toBe(true);
          });
        }
      }
      expect(paths).toBeGreaterThan(300);
      expect(emptyPaths, 'paths to empty cells').toBeGreaterThan(0);
      // most zones have room above them and are hit straight away (mouse 526 of 540, touch 533 of 540 at the time of P05-B4); the
      // rest are zones right under their cell's last card
      expect(onZone / paths, `${onZone} of ${paths} straight on the zone`).toBeGreaterThan(0.95);
    });
  }

  it('no flip-flop: at any fixed pointer position the decision settles within three steps (every start state, around every zone)', () => {
    let checked = 0;
    for (const [input, hitH] of [
      [fixture('comfortable', CELL_FOOTER_ADD), ADD_FIELD_H],
      [singleColumn(fixture('comfortable', CELL_FOOTER_ADD)), ADD_FIELD_H],
      [singleColumn(fixture('comfortable', CELL_FOOTER_ADD_TOUCH)), ADD_FIELD_HIT],
    ] as const) {
      for (const id of ['g1', 'a0', 'd0', 'b0']) {
        const ctx = simContext(input, id, hitH);
        const rest = simStart(ctx);
        // start states: rest, a gap at the end of every cell and before its last card, out over every zone (here)
        const starts: Sim[] = [rest];
        ctx.lift.geometry.cells.forEach((c, ci) => {
          const end = c.itemIds.filter((x) => x !== id).length;
          for (const index of end > 0 ? [end, end - 1] : [end]) {
            const next = simMove(ctx, ci, index);
            const gap: Sim = { move: next, view: simApply(ctx, rest, next), zone: -1, atLift: false, cell: ci, index };
            starts.push(gap);
            const outHere = removalMove(id, ctx.height, ctx.from[0], ctx.from[1], gap.view.geometry.rowHeights);
            starts.push({ move: outHere, view: simApply(ctx, gap, outHere), zone: ci, atLift: false, cell: -1, index: -1 });
          }
        });
        const probes: { x: number; y: number }[] = [];
        for (const z of zones(ctx.lift, hitH)) {
          for (const fx of [0.1, 0.5, 0.9]) for (let dy = -70; dy <= 110; dy += 5) probes.push({ x: z.x + z.w * fx, y: z.y + dy });
        }
        for (const s0 of starts) {
          for (const p of probes) {
            let s = s0;
            const seen = [key(s)];
            for (let k = 0; k < 3; k++) {
              s = simDecide(ctx, s, p.x, p.y, p.x + 60, p.y);
              seen.push(key(s));
            }
            // settled: one more step changes nothing (a flip-flop would alternate)
            expect(key(simDecide(ctx, s, p.x, p.y, p.x + 60, p.y)), `${id} at ${p.x},${p.y}: ${seen.join(' → ')}`).toBe(key(s));
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(20000);
    // over 20 000 decisions through boardDropSpot (P13-B12: the controller's own path, with compartment bands and section
    // midpoints) – more than the default 5 s when the whole suite runs in parallel; longer still while coverage is collected
    // (R13-W3-B1: 25 s and over 30 s on the CI runner)
  }, coverageTimeout(30_000));

  it('P05-B4: appending to the end of a row’s tallest cell – from the side, from above, diagonally, released under the last card; „Löschen“ right below', () => {
    // one sub-column: every card added to a row's tallest cell makes the row taller (its zones move down by a card)
    const input = singleColumn(fixture('comfortable', CELL_FOOTER_ADD));
    const ctx = simContext(input, 'b0', ADD_FIELD_H);
    const w43 = ctx.base.rows.findIndex((r) => r.week === W43);
    const ci = w43 * ctx.base.cellX.length + 2;
    const cell = ctx.lift.geometry.cells[ci];
    const count = cell.itemIds.length;
    const lastMid = Math.max(...cell.midYs);
    const lifted = deleteZoneRect(ctx.lift.geometry.rects[ci], ADD_FIELD_H);
    const lastBottom = lifted.y - 6;
    const x = lifted.x + lifted.w / 2;
    const end = { toWeek: W43, toColumnId: 'c3', toIndex: count };
    const down = (s0: Sim, fromY: number, toY: number, px = x) => {
      let s = s0;
      for (let py = fromY; fromY <= toY ? py <= toY : py >= toY; py += fromY <= toY ? 2 : -2) s = simDecide(ctx, s, px, py, px, py);
      return s;
    };
    // from the side, level with the last card's lower half: the end of the cell at once
    let s = simStart(ctx);
    const y = lastMid + INSERT_DEADZONE_PX + 4;
    for (let px = cell.x - 120; px <= x; px += 6) s = simDecide(ctx, s, px, y, px + 40, y);
    expect(s.zone).toBe(-1);
    expect(s.move).toMatchObject(end);
    // and down from there into the slot under the last card, over the zone's lift place: still the end (the slot is drawn there)
    s = down(s, y, lastBottom + 30);
    expect(s.zone).toBe(-1);
    expect(s.move).toMatchObject(end);
    // from above: down through the cell the slot ends before its last card, which now lies over the zone's lift place – that
    // card is what is drawn there, the lift place does not take the card (before P05-B4 it did)
    s = down(simStart(ctx), cell.y + 10, lifted.y + 2);
    expect(s.zone).toBe(-1);
    expect(s.move).toMatchObject({ ...end, toIndex: count - 1 });
    const shifted = sectionMidYs(s.view.geometry.cells[ci], 0, ctx.id)[count - 1];
    expect(shifted, 'the last card lies over the lift place').toBeGreaterThan(lifted.y);
    // further down past that card's middle: the slot goes to the end of the list; then 30, 20, 12 px under the last card – the
    // release there appends
    let at = shifted + INSERT_DEADZONE_PX + 2;
    s = down(s, lifted.y + 2, at);
    expect(s.move).toMatchObject(end);
    const slotBottom = ctx.base.rows[w43].top + s.view.targets.b0.y + s.view.targets.b0.h;
    for (const below of [30, 20, 12]) {
      s = down(s, at, lastBottom + below);
      at = lastBottom + below;
      expect(s.zone, `${below} px under the last card`).toBe(-1);
      expect(s.move, `${below} px under the last card`).toMatchObject(end);
    }
    // „Löschen“ is right below the slot: on down onto it as drawn, the zone (here); the release deletes
    const drawn = deleteZoneRect(s.view.geometry.rects[ci], ADD_FIELD_H);
    expect(drawn.y - slotBottom, 'the zone right under the slot').toBeLessThanOrEqual(8);
    s = down(s, lastBottom + 12, drawn.y + 6);
    expect(s).toMatchObject({ zone: ci, atLift: false });
    // back up into the slot: the end again – nothing moves (the row keeps its height, the zone stays where it is drawn)
    const heights = s.view.geometry.rowHeights;
    s = down(s, drawn.y + 6, lastBottom + 20);
    expect(s.zone).toBe(-1);
    expect(s.move).toMatchObject(end);
    expect(s.view.geometry.rowHeights).toEqual(heights);
    // diagonally from the neighbouring cell, straight to 20 px under the last card: the end of the list
    const from = { x: cell.x - 160, y: lastMid };
    s = simStart(ctx);
    for (let k = 1; k <= 30; k++) {
      const px = from.x + ((x - from.x) * k) / 30;
      const py = from.y + ((lastBottom + 20 - from.y) * k) / 30;
      s = simDecide(ctx, s, px, py, px, py);
    }
    expect(s.zone).toBe(-1);
    expect(s.move).toMatchObject(end);
  });
});

// --- r14-gl8 (GPV1): dropping by place, not by time ------------------------------------------------------------------------

describe('r14-gl8 (GPV1, V1172): a card let go over a cell lands there – only the drawn strip „Löschen“ deletes', () => {
  const W45 = '2026-W45';
  const W46 = '2026-W46';
  // two entirely empty weeks after the fixture's (Robin's form: the weeks after KW 44 are empty)
  const withEmptyWeeks = (input: BoardLayoutInput): BoardLayoutInput => ({
    ...input,
    weeks: [...input.weeks, { week: W45, cells: { c1: [], c2: [], c3: [] } }, { week: W46, cells: { c1: [], c2: [], c3: [] } }],
  });
  type Pt = { x: number; y: number };
  /** A hand moving in `steps` from `from` to `to`, the ghost's centre `lead` px below the pointer; then held (three decisions). */
  const walk = (ctx: SimCtx, s0: Sim, from: Pt, to: Pt, steps: number, lead = 0): Sim => {
    let s = s0;
    for (let k = 1; k <= steps; k++) {
      const px = from.x + ((to.x - from.x) * k) / steps;
      const py = from.y + ((to.y - from.y) * k) / steps;
      s = simDecide(ctx, s, px, py, px, py + lead);
    }
    for (let k = 0; k < 3; k++) s = simDecide(ctx, s, to.x, to.y, to.x, to.y + lead);
    return s;
  };
  const cardCentre = (ctx: SimCtx): Pt => {
    const t = ctx.lift.targets[ctx.id];
    return { x: t.x + t.w / 2, y: ctx.lift.rows[t.week].top + t.y + t.h / 2 };
  };
  const cellAt = (ctx: SimCtx, week: string, col: number) => ctx.base.rows.findIndex((r) => r.week === week) * ctx.base.cellX.length + col;
  const modes = [
    ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
    ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
  ] as const;

  it('zoneStripHit: the drawn strip, never above its top; the touch area only below it; inside, the hysteresis to the sides and down only', () => {
    const cell = { x: 100, y: 200, w: 300, h: 150 };
    const z = deleteZoneRect(cell, ADD_FIELD_H);
    const x = z.x + z.w / 2;
    expect(zoneStripHit(x, z.y, cell, false, 8, ADD_FIELD_H)).toBe(true);
    expect(zoneStripHit(x, z.y - 1, cell, false, 8, ADD_FIELD_HIT), 'no touch area above the strip').toBe(false);
    expect(zoneStripHit(x, z.y - 1, cell, true, 8, ADD_FIELD_HIT), 'no hysteresis up into the slot').toBe(false);
    expect(zoneStripHit(x, z.y + z.h + 9, cell, false, 8, ADD_FIELD_HIT), 'the touch area 9 px below').toBe(true);
    expect(zoneStripHit(x, z.y + z.h + 1, cell, false, 8, ADD_FIELD_H)).toBe(false);
    expect(zoneStripHit(x, z.y + z.h + 8, cell, true, 8, ADD_FIELD_H), 'inside: 8 px down').toBe(true);
    expect(zoneStripHit(z.x - 8, z.y + 4, cell, true, 8, ADD_FIELD_H), 'inside: 8 px aside').toBe(true);
    expect(zoneStripHit(z.x - 8, z.y + 4, cell, false, 8, ADD_FIELD_H)).toBe(false);
    // a line (an empty cell's grown row): nothing above it counts, inside or not
    expect(zoneStripHit(x, z.y + 10, cell, true, 8, ADD_FIELD_H, z.y + 12)).toBe(false);
    expect(zoneStripHit(x, z.y + 12, cell, false, 8, ADD_FIELD_H, z.y + 12)).toBe(true);
  });

  for (const [mode, footer, hitH] of modes) {
    for (const density of ['compact', 'comfortable'] as const) {
      it(`${mode}, ${density}: an empty week – 10 px below its top, in its middle, 4 px above the next week (as it stood) – from above and back from below: the card lands; on down onto the strip as drawn then: deleted`, () => {
        const input = withEmptyWeeks(fixture(density, footer));
        // a one-line card and a tall one (2 lines and meta): the empty week grows by 16 to 59 px when the slot opens
        for (const id of ['b0', 'g3']) {
          const ctx = simContext(input, id, hitH);
          const ci = cellAt(ctx, W45, 2);
          const x = ctx.lift.geometry.rects[ci].x + ctx.lift.geometry.rects[ci].w / 2;
          const mid = (s: Sim, week: string) => s.view.rows[week].top + s.view.rows[week].height / 2;
          // at the lift the strip lies in the middle of the empty week – in the way of the slot
          const rest = deleteZoneRect(ctx.lift.geometry.rects[ci], ADD_FIELD_H);
          expect(rest.y + rest.h, `${id}: the strip inside the empty week`).toBeLessThan(ctx.lift.rows[W45].top + ctx.lift.rows[W45].height);
          // the ghost's centre at the pointer, 12 px below or above it (grip in the card's middle, upper or lower part)
          for (const lead of [0, -12, 12]) {
            // the hand first in the week above (its slot there: that week may have grown) or in the week below – the empty week is
            // measured as it stands then, before it grows (the acceptance's „gemessen an der Zeile vor dem Wachsen“)
            for (const [way, week] of [
              ['from above', W44],
              ['back from below', W46],
            ] as const) {
              const s0 = walk(ctx, simStart(ctx), cardCentre(ctx), { x, y: mid(simStart(ctx), week) }, 30, lead);
              const from = { x, y: mid(s0, week) };
              const row = s0.view.rows[W45];
              for (const [name, y] of [
                ['10 px below the top', row.top + 10],
                ['middle', row.top + row.height / 2],
                ['4 px above the next week', row.top + row.height - 4],
              ] as const) {
                const label = `${id} lead ${lead}, ${name}, ${way}`;
                const s = walk(ctx, s0, from, { x, y }, 12, lead);
                expect(s.zone, `${label}: not on „Löschen“`).toBe(-1);
                expect(s.cell, `${label}: lands in a cell`).toBeGreaterThanOrEqual(0);
              }
            }
          }
          // the counter-case: the slot open in the middle of the week, the strip drawn below it – onto its part below the week as
          // it stood (at least its lower 8 px): „Löschen“ under the pointer, the release deletes
          let s = walk(ctx, simStart(ctx), cardCentre(ctx), { x, y: mid(simStart(ctx), W44) }, 30);
          const row = s.view.rows[W45];
          s = walk(ctx, s, { x, y: mid(s, W44) }, { x, y: row.top + row.height / 2 }, 12);
          expect(s.cell, `${id}: the slot in the empty week`).toBe(ci);
          const drawn = deleteZoneRect(s.view.geometry.rects[ci], ADD_FIELD_H);
          const old = s.view.geometry.rects[ci].y + ctx.lift.geometry.rects[ci].h;
          expect(drawn.y + drawn.h, `${id}: the strip reaches below the week as it stood`).toBeGreaterThan(old);
          const aim = Math.max(drawn.y + drawn.h / 2, old + 2, drawn.y + drawn.h - GROWN_STRIP_MIN_BAND);
          s = walk(ctx, s, { x, y: row.top + row.height / 2 }, { x, y: aim }, 10);
          expect(s.zone, `${id}: on the drawn strip`).toBe(ci);
          expect(s.atLift).toBe(false);
        }
      });
    }

    it(`${mode}: a filled cell with the slot open – 4 px above its drawn strip, from above and back from below across the strip: the card lands; on the strip: deleted`, () => {
      for (const density of ['compact', 'comfortable'] as const) {
        const input = fixture(density, footer);
        const ctx = simContext(input, 'b0', hitH);
        // W42/c3: one card, not the row's tallest (W42/c2) – the slot at its end does not grow the row
        const ci = cellAt(ctx, W42, 2);
        const r = ctx.lift.geometry.rects[ci];
        const x = r.x + r.w / 2;
        const e0 = ctx.lift.rows[W42].top + ctx.lift.targets.e0.y + ctx.lift.targets.e0.h;
        let s = walk(ctx, simStart(ctx), cardCentre(ctx), { x, y: e0 + 12 }, 30);
        expect(s.cell, `${density}: the slot at the end of W42/c3`).toBe(ci);
        const strip = deleteZoneRect(s.view.geometry.rects[ci], ADD_FIELD_H);
        const above = walk(ctx, s, { x, y: e0 + 12 }, { x, y: strip.y - 4 }, 6);
        expect(above.zone, `${density}, from above: 4 px above the strip is the slot`).toBe(-1);
        expect(above.cell).toBe(ci);
        // back from below: out of W43/c3 up across the strip (the hand passes over „Löschen“) to 4 px above it
        const w43 = ctx.lift.rows[W43];
        s = walk(ctx, simStart(ctx), cardCentre(ctx), { x, y: w43.top + 20 }, 30);
        const back = walk(ctx, s, { x, y: w43.top + 20 }, { x, y: strip.y - 4 }, 16);
        expect(back.zone, `${density}, back from below: no hysteresis up into the slot`).toBe(-1);
        expect(back.cell).toBe(ci);
        // the counter-case: onto the strip as drawn – deleted
        const on = walk(ctx, back, { x, y: strip.y - 4 }, { x, y: strip.y + strip.h / 2 }, 4);
        expect(on.zone, `${density}: on the drawn strip`).toBe(ci);
      }
    });
  }

  it('(c) aimed straight at the field of a filled cell – the slot elsewhere – it deletes as before; at the touch 8 px above its strip it is the cell now, 8 px below still the zone', () => {
    const lt = computeBoardLayout(fixture('comfortable', CELL_FOOTER_ADD_TOUCH));
    const gt = boardGeometry(lt);
    const cols = lt.cellX.length;
    const zi = lt.rows.findIndex((r) => r.week === W42) * cols + 2;
    const ghost = gt.rects[lt.rows.findIndex((r) => r.week === W42) * cols + 1];
    const strip = deleteZoneRect(gt.rects[zi], ADD_FIELD_H);
    const x = strip.x + strip.w / 2;
    const gx = ghost.x + ghost.w / 2;
    const gy = ghost.y + ghost.h / 2;
    const dt = (py: number) => boardDropTarget(x, py, gx, gy, gt.cells, gt.rects, zi, -1, -1, 8, ADD_FIELD_HIT, {}, '');
    expect(dt(strip.y + strip.h / 2)).toEqual({ zone: zi, anchor: ZONE_HERE, cell: -1 });
    expect(dt(strip.y + strip.h + 8)).toEqual({ zone: zi, anchor: ZONE_HERE, cell: -1 });
    // changed expectation (GPV1): before, the 44-px touch area made this the zone
    expect(dt(strip.y - 8).zone).toBe(-1);
  });

  it('the empty cell’s line: emptySlotBottom and grownStripLine', () => {
    const cell = { x: 0, y: 100, w: 300, h: 64, itemIds: ['a'] };
    // the slot open in the cell: its bottom; not open there (another cell holds it, or the gap closed over a zone): Infinity
    expect(emptySlotBottom(cell, { a: { y: CELL_PADDING, h: 48 } }, 'a')).toBe(100 + CELL_PADDING + 48);
    expect(emptySlotBottom({ ...cell, itemIds: [] }, { a: { y: CELL_PADDING, h: 48 } }, 'a')).toBe(Infinity);
    expect(emptySlotBottom(cell, {}, 'a')).toBe(Infinity);
    // not taller than at the lift: no line; taller: the old bottom, at most GROWN_STRIP_MIN_BAND above the strip's bottom
    expect(grownStripLine(cell, 64)).toBe(-Infinity);
    const grown = { ...cell, h: 96 };
    expect(grownStripLine(grown, 64)).toBe(164);
    const little = { ...cell, h: 70 };
    const z = deleteZoneRect(little, ADD_FIELD_H);
    expect(grownStripLine(little, 64)).toBe(z.y + z.h - GROWN_STRIP_MIN_BAND);
  });
});

describe('deleteHoverLift: over a zone the shrunk ghost floats just above it (P05-B2)', () => {
  const { deleteHoverScale: s, liftScale: l, deleteHoverGap: gap } = GESTURE;
  it('the ghost’s bottom (scaled around the grip under the pointer) ends gap px above the zone; no lift when it already does', () => {
    // a 44-px card gripped at its middle, pointer in the middle of a 26-px zone whose top is at 300
    const pointerY = 313;
    const dy = deleteHoverLift(pointerY, 300, 44, 22, s, l, gap);
    expect(pointerY + (44 - 22) * s * l + dy).toBeCloseTo(300 - gap, 6);
    expect(dy).toBeLessThan(0);
    // gripped at its very bottom and pointing above the zone: already clear, no offset
    expect(deleteHoverLift(280, 300, 44, 44, s, l, gap)).toBe(0);
    // a taller card rises further
    expect(deleteHoverLift(pointerY, 300, 72, 36, s, l, gap)).toBeLessThan(dy);
  });
});

describe('deleteHoverShiftX: over the phone’s bar the shrunk ghost stays in the screen (P05-B7)', () => {
  const s = GESTURE.deleteHoverScale * GESTURE.liftScale;
  const span = (px: number, w: number, grab: number, dx: number) => ({ left: px - grab * s + dx, right: px + (w - grab) * s + dx });
  it('gripped at the right edge (mobile web), finger in the middle: shifted right until the left edge is 8 px in; nothing when it fits', () => {
    // a 342-px card gripped 22 px from its right edge on a 390-px screen (bar 52…338)
    const dx = deleteHoverShiftX(195, 342, 320, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382);
    expect(dx).toBeGreaterThan(0);
    expect(span(195, 342, 320, dx).left).toBeCloseTo(8, 6);
    expect(span(195, 342, 320, dx).right).toBeLessThanOrEqual(382);
    expect(deleteHoverShiftX(109, 342, 320, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382)).toBeGreaterThan(dx);
    expect(span(109, 342, 320, deleteHoverShiftX(109, 342, 320, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382)).left).toBeCloseTo(8, 6);
    // far enough right: in the screen already
    expect(deleteHoverShiftX(300, 342, 320, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382)).toBe(0);
    // gripped in the middle (native hold): it fits
    expect(deleteHoverShiftX(195, 342, 171, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382)).toBe(0);
  });
  it('never pushes the right edge past the screen: a ghost wider than the room keeps its right edge at maxRight', () => {
    const dx = deleteHoverShiftX(60, 600, 580, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382);
    expect(span(60, 600, 580, dx).right).toBeCloseTo(382, 6);
    expect(dx).toBeGreaterThanOrEqual(0);
  });
  // r14-ks (E22): no grip – a phone card is held at its body's left part, the shrunk ghost reached past the right edge (405 > 390 px)
  it('held near its left edge (the body, no grip), finger in the middle: shifted left until the right edge is 8 px in; never past the left', () => {
    const dx = deleteHoverShiftX(195, 342, 40, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382);
    expect(dx).toBeLessThan(0);
    expect(span(195, 342, 40, dx).right).toBeCloseTo(382, 6);
    expect(span(195, 342, 40, dx).left).toBeGreaterThanOrEqual(8);
    // far enough left: in the screen already
    expect(deleteHoverShiftX(60, 342, 40, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382)).toBe(0);
    // a ghost wider than the room held at its left: its left edge stays at minLeft
    const wide = deleteHoverShiftX(330, 600, 20, GESTURE.deleteHoverScale, GESTURE.liftScale, 8, 382);
    expect(span(330, 600, 20, wide).left).toBeCloseTo(8, 6);
    expect(wide).toBeLessThanOrEqual(0);
  });
});

describe('fixedZoneHit: the phone’s „Löschen“ bar', () => {
  const bar = { x: 52, y: 700, w: 286, h: 56 };
  it('entered at its edge, left only `hysteresis` px outside; an unmeasured bar is never hit', () => {
    expect(fixedZoneHit(52, 700, bar, false, 8)).toBe(true);
    expect(fixedZoneHit(195, 699, bar, false, 8)).toBe(false);
    expect(fixedZoneHit(195, 692, bar, true, 8)).toBe(true);
    expect(fixedZoneHit(195, 691, bar, true, 8)).toBe(false);
    expect(fixedZoneHit(346, 728, bar, true, 8)).toBe(true);
    expect(fixedZoneHit(347, 728, bar, true, 8)).toBe(false);
    expect(fixedZoneHit(0, 0, { x: 0, y: 0, w: 0, h: 0 }, true, 8)).toBe(false);
  });

  it('viewEndAbove: the bottom auto-scroll band sits right above the bar; without a bar (or one below the view) it stays', () => {
    // view 700 px tall (local), bar top at 640: the band is 560..640, the bar itself never scrolls
    expect(viewEndAbove(700, 640)).toBe(640);
    expect(autoScrollVelocity(600, 0, viewEndAbove(700, 640), 80, 900)).toBeGreaterThan(0);
    expect(autoScrollVelocity(550, 0, viewEndAbove(700, 640), 80, 900)).toBe(0);
    expect(viewEndAbove(700, 0)).toBe(700);
    expect(viewEndAbove(700, Number.NaN)).toBe(700);
    expect(viewEndAbove(700, 760)).toBe(700);
  });
});

// --- the vanish spring ---------------------------------------------------------------------------------------------------

describe('SPRINGS.vanish (r12s/p05: the ghost shrinks into the zone and fades, ≤ 240 ms)', () => {
  it('(over)critically damped – the opacity cannot overshoot below 0 – and 99 % of the way within 200 ms (≤ 240 ms from pointerup)', () => {
    const zeta = dampingRatio(SPRINGS.vanish);
    expect(zeta).toBeGreaterThanOrEqual(1);
    expect(zeta).toBeLessThan(1.05);
    const omega = Math.sqrt(SPRINGS.vanish.stiffness / SPRINGS.vanish.mass);
    // critically damped: the remaining share (1 + ω₀t)·e^(−ω₀t) falls below 1 % at ω₀t ≈ 6.64; slightly overdamped takes a
    // little longer – check the exact overdamped remainder at the bound instead of the formula
    const t = 0.2;
    const r1 = -omega * (zeta - Math.sqrt(zeta * zeta - 1));
    const r2 = -omega * (zeta + Math.sqrt(zeta * zeta - 1));
    // x(0) = 1, x'(0) = 0: x(t) = (r2·e^(r1 t) − r1·e^(r2 t)) / (r2 − r1)
    const rest = (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(0.01);
    expect((6.64 / omega) * 1000).toBeLessThanOrEqual(200);
  });

  it('the ghost shrinks to well inside the field: a card at vanishScale is less than half the zone wide', () => {
    expect(GESTURE.vanishScale).toBeGreaterThan(0);
    expect(GESTURE.vanishScale).toBeLessThanOrEqual(0.5);
  });
});
