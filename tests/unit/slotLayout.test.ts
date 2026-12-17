// Compartments in the board's core layout and hit test (r12s/p13 requirements 3 and 5; early check (b)):
// - layoutCell with sections: frames in order (empty = SLOT_EMPTY_H since r13-u9, a narrow row; longer labels make a frame with
//   cards taller), cards stacked inside like a cell (two
//   sub-columns inside a frame when the width allows), the cards without a compartment below with room to drop, the foot at the
//   bottom; the cards in frames share one card area, the cards of „Allgemein“ stand as in a plain cell (r12fs/fs2) – the
//   measured width = the laid-out width (sectionSlotWidth). r13-u9 (VORGABE r13-u9a §1, one 4-px grid): the hollow is the card
//   column widened by 4 px (SLOT_EDGE from the cell's edges), frames 4 apart (SLOT_GAP), „Allgemein“ 8 below the last
//   (SLOT_FREE_GAP); cards in a frame end where the plain cell's end.
// - computeBoardLayout: a row is as tall as its tallest cell; a column without compartments is laid out exactly as before.
// - Delta relayout with sections (moves into, out of, between compartments and cells): relayoutAffected + applyRelayoutDelta
//   give exactly the full layout of the moved data – geometry with sections and frames, card targets, rows, middles.
// - Drop spot: a delete zone under the pointer > the compartment band under the pointer > the cell under the ghost's centre
//   (there below the compartments); hysteresis at band edges; the insertion index inside a compartment from the ghost's centre.

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import {
  ADD_FIELD_H,
  ADD_FIELD_HIT,
  CELL_FOOTER_ADD,
  CELL_FOOTER_ADD_TOUCH,
  CELL_PADDING,
  cardAreaLeft,
  cardAreaWidth,
  freeBandReserve,
  layoutCell,
  sectionSlotWidth,
  SLOT_EDGE,
  SLOT_FREE_DROP_H,
  SLOT_FREE_DROP_H_TOUCH,
  SLOT_FREE_GAP,
  SLOT_GAP,
  SLOT_INSET,
  SLOT_LABEL_W,
  SLOT_EMPTY_H,
  SLOT_MIN_H,
  SUB_GAP,
} from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, deleteZoneRect, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { type LayoutParams, type MoveSpec, relayoutAffected } from '../../src/core/layout/relayoutWorklet';
import { armedDeleteCell, boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, sectionMidYs, slotBand, slotHit, ZONE_HERE } from '../../src/core/physics/hitTest';

// --- layoutCell with sections ----------------------------------------------------------------------------------------------

describe('layoutCell with compartments', () => {
  const W = 460; // one sub-column, as a plain cell of this width (460 − 16 + 12 < 2 · 232)

  it('frames in order; empty = SLOT_EMPTY_H (r13-u9); cards inside, indented by the label strip; the cards without one below over the whole width', () => {
    // sections: two cards, none, one, and one without a compartment → heights in that order
    const heights = [44, 60, 44, 44];
    const r = layoutCell(heights, W, 2, 8, CELL_FOOTER_ADD, [2, 0, 1, 1], undefined);
    const left = SLOT_EDGE + SLOT_LABEL_W;
    // r12fs/fs2 (N056 point 5): „Allgemein“ at x = 8 over the cell's width less its padding, as a plain cell
    expect(r.xs).toEqual([left, left, left, CELL_PADDING]);
    expect(r.widths).toEqual([428, 428, 428, W - 2 * CELL_PADDING]);
    expect(W - 2 * SLOT_EDGE - SLOT_LABEL_W - SLOT_INSET).toBe(428);
    // r13-u9: the cards in a frame end where the cards of „Allgemein“ end (8 from the cell's right edge)
    expect(left + 428).toBe(CELL_PADDING + W - 2 * CELL_PADDING);
    // frame 0: two cards (44 + 8 + 60) inside SLOT_INSET – the first card 8 below the cell's top, as in a plain cell
    expect(r.frameYs[0]).toBe(SLOT_EDGE);
    expect(r.ys[0]).toBe(SLOT_EDGE + SLOT_INSET);
    expect(r.ys[0]).toBe(CELL_PADDING);
    expect(r.ys[1]).toBe(SLOT_EDGE + SLOT_INSET + 44 + 8);
    expect(r.frameHs[0]).toBe(SLOT_INSET + 44 + 8 + 60 + SLOT_INSET);
    // frame 1: empty
    expect(r.frameYs[1]).toBe(r.frameYs[0] + r.frameHs[0] + SLOT_GAP);
    expect(r.frameHs[1]).toBe(SLOT_EMPTY_H);
    // frame 2: one card
    expect(r.frameYs[2]).toBe(r.frameYs[1] + SLOT_EMPTY_H + SLOT_GAP);
    expect(r.ys[2]).toBe(r.frameYs[2] + SLOT_INSET);
    expect(r.frameHs[2]).toBe(44 + 2 * SLOT_INSET);
    // the card without a compartment
    const freeTop = r.frameYs[2] + r.frameHs[2] + SLOT_FREE_GAP;
    expect(r.ys[3]).toBe(freeTop);
    expect(r.cellHeight).toBe(freeTop + 44 + CELL_PADDING + CELL_FOOTER_ADD);
    expect(r.frameYs).toHaveLength(3);
  });

  it('r12fs/fs2: an empty „Allgemein“ takes no room at rest – „+ Element“ 6 px (mouse) or visibly 9 px (touch) below the last frame', () => {
    for (const [footer, gap] of [
      [CELL_FOOTER_ADD, 6],
      [CELL_FOOTER_ADD_TOUCH, 9],
    ] as const) {
      const r = layoutCell([], W, 2, 8, footer, [0, 0], undefined);
      expect(r.frameYs).toEqual([SLOT_EDGE]);
      expect(r.frameHs).toEqual([SLOT_EMPTY_H]);
      const lastBottom = SLOT_EDGE + SLOT_EMPTY_H;
      expect(r.cellHeight).toBe(lastBottom + CELL_PADDING + footer);
      // the field's visible strip stands CELL_PADDING above the cell's bottom (WeekRow AddField)
      expect(r.cellHeight - CELL_PADDING - ADD_FIELD_H - lastBottom).toBe(gap);
      expect(r.freeY).toBe(lastBottom + SLOT_FREE_GAP);
      expect(r.freeH).toBe(0);
    }
  });

  it('r12fs/fs2: with the drag’s reserve the band „Allgemein“ opens below the frames – gap + 26 (mouse), gap + 38 (touch); cards there count when taller', () => {
    expect(freeBandReserve(false)).toBe(SLOT_FREE_GAP + SLOT_FREE_DROP_H);
    expect(freeBandReserve(true)).toBe(SLOT_FREE_GAP + SLOT_FREE_DROP_H_TOUCH);
    expect([SLOT_EDGE, SLOT_GAP, SLOT_FREE_GAP]).toEqual([4, 4, 8]);
    expect([SLOT_FREE_DROP_H, SLOT_FREE_DROP_H_TOUCH]).toEqual([26, 38]);
    for (const touch of [false, true]) {
      const r = layoutCell([], W, 2, 8, CELL_FOOTER_ADD, [0, 0], undefined, freeBandReserve(touch));
      const lastBottom = SLOT_EDGE + SLOT_EMPTY_H;
      expect(r.freeY).toBe(lastBottom + SLOT_FREE_GAP);
      expect(r.freeH).toBe(touch ? SLOT_FREE_DROP_H_TOUCH : SLOT_FREE_DROP_H);
      expect(r.cellHeight).toBe(lastBottom + freeBandReserve(touch) + CELL_PADDING + CELL_FOOTER_ADD);
      // a card in „Allgemein“ (44 px) is taller than the band: the band is the card's room, nothing more
      const withCard = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 1], undefined, freeBandReserve(touch));
      expect(withCard.freeH).toBe(44);
      expect(withCard.cellHeight).toBe(layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 1], undefined).cellHeight);
    }
    // a plain cell ignores the reserve
    expect(layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, undefined, undefined, 99)).toEqual(layoutCell([44], W, 2, 8, CELL_FOOTER_ADD));
  });

  it('a longer label makes a frame with cards taller (minHeights from the board), never an empty one (r13-u9: its name across)', () => {
    const r = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [0, 1, 0], [58, 10]);
    expect(r.frameHs).toEqual([SLOT_EMPTY_H, 44 + 2 * SLOT_INSET]);
    expect(layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [1, 0, 0], [58, 10]).frameHs).toEqual([58, SLOT_EMPTY_H]);
    const tall = layoutCell([44], W, 2, 8, CELL_FOOTER_ADD, [1, 0], [90]);
    expect(tall.frameHs).toEqual([90]); // the card fits, the label decides
  });

  it('two sub-columns inside a frame when the card area is wide enough; the measured width is the laid-out one', () => {
    const wide = 600; // area 600 − 8 − 24 = 568 → two columns of 278 (r13-u9; before 560 and 274)
    const r = layoutCell([44, 44, 44, 44], wide, 2, 8, CELL_FOOTER_ADD, [3, 1], undefined);
    expect(r.widths.slice(0, 3)).toEqual([278, 278, 278]);
    expect(r.xs.slice(0, 3)).toEqual([24, 24 + 278 + SUB_GAP, 24]);
    expect(r.widths[3]).toBe(wide - 2 * CELL_PADDING); // one card in „Allgemein“: the whole cell (r12fs/fs2)
    expect(r.xs[3]).toBe(CELL_PADDING);
    expect(sectionSlotWidth(wide, true, 3, 2)).toBe(278);
    expect(sectionSlotWidth(wide, true, 1, 2)).toBe(568);
    expect(sectionSlotWidth(wide, false, 3, 2)).toBe((wide - 16 - SUB_GAP) / 2);
    expect(sectionSlotWidth(wide, false, 1, 2)).toBe(wide - 16);
    expect(cardAreaLeft(true)).toBe(24);
    expect(cardAreaLeft(false)).toBe(CELL_PADDING);
    expect(cardAreaWidth(wide, false)).toBe(wide - 2 * CELL_PADDING);
    expect(cardAreaWidth(wide, true)).toBe(568);
  });

  it('P13-B2: a compartment keeps the two-column mode wherever a plain cell of the column has it (standard width 480)', () => {
    // a plain cell of 480 shows two cards side by side (2 × 226); a compartment of the same column too (2 × 218 in its area)
    const plain = layoutCell([44, 44], 480, 2, 8, CELL_FOOTER_ADD);
    expect(plain.subColumns).toBe(2);
    expect(plain.slotWidth).toBe(226);
    const r = layoutCell([44, 44, 44], 480, 2, 8, CELL_FOOTER_ADD, [2, 1], undefined);
    expect(r.widths).toEqual([218, 218, 464]);
    expect(r.xs).toEqual([24, 24 + 218 + SUB_GAP, CELL_PADDING]);
    expect(r.ys[0]).toBe(r.ys[1]); // side by side
    expect(r.frameHs[0]).toBe(44 + 2 * SLOT_INSET);
    expect(sectionSlotWidth(480, true, 2, 2)).toBe(218);
    // the same boundary as the plain cell: 467 → one sub-column, 468 → two
    expect(layoutCell([44, 44], 467, 2, 8, CELL_FOOTER_ADD, [2, 0], undefined).widths).toEqual([467 - 32, 467 - 32]);
    expect(layoutCell([44, 44], 468, 2, 8, CELL_FOOTER_ADD, [2, 0], undefined).widths).toEqual([(468 - 32 - SUB_GAP) / 2, (468 - 32 - SUB_GAP) / 2]);
    // maxSubColumns 1 keeps one everywhere
    expect(layoutCell([44, 44], 480, 1, 8, CELL_FOOTER_ADD, [2, 0], undefined).widths).toEqual([448, 448]);
  });

  it('r12fs/fs2 (V287): the cards of „Allgemein“ stand exactly as in a plain cell of the column – x, width, sub-columns', () => {
    for (const [w, hs] of [
      [460, [44, 60]],
      [480, [44, 44, 60]],
      [480, [44]],
      [700, [44, 60, 44, 44]],
    ] as const) {
      const plain = layoutCell([...hs], w, 2, 8, CELL_FOOTER_ADD);
      // one frame with a card above them: „Allgemein“ starts below it, its cards' x, width and sub-columns are the plain cell's
      const r = layoutCell([44, ...hs], w, 2, 8, CELL_FOOTER_ADD, [1, hs.length], undefined);
      expect(r.xs.slice(1), `${w}: x`).toEqual(plain.xs);
      expect(r.widths.slice(1), `${w}: width`).toEqual(plain.widths);
      expect(r.subColumns, `${w}: sub-columns`).toBe(plain.subColumns);
      // the same vertical stacking, shifted below the frame
      const shift = r.ys[1] - plain.ys[0];
      expect(r.ys.slice(1).map((y) => y - shift)).toEqual(plain.ys);
      for (let i = 0; i < hs.length; i++) expect(r.widths[1 + i]).toBe(sectionSlotWidth(w, false, hs.length, 2));
      // the frame's card keeps the card area right of the label strip
      expect([r.xs[0], r.widths[0]]).toEqual([cardAreaLeft(true), cardAreaWidth(w, true)]);
    }
  });

  it('without sections (or a single one) the cell is exactly as before', () => {
    const plain = layoutCell([40, 60, 40], 468, 2, 8, CELL_FOOTER_ADD);
    expect(layoutCell([40, 60, 40], 468, 2, 8, CELL_FOOTER_ADD, [3], undefined)).toEqual(plain);
    expect(plain.frameYs).toEqual([]);
    expect(plain.widths).toEqual([plain.slotWidth, plain.slotWidth, plain.slotWidth]);
  });
});

// --- board fixture with compartments -----------------------------------------------------------------------------------------

/** Cards of a cell: one per character (s = 1 line, l = 2 lines, m = meta). A cell with compartments: sections split by „|“. */
function cards(spec: string, prefix: string): CardMeasure[][] {
  let k = 0;
  return spec.split('|').map((part) => [...part].map((ch) => ({ id: `${prefix}${k++}`, titleLines: ch === 'l' ? 2 : 1, hasMeta: ch === 'm' })));
}

/** Data level of the fixture: per week and column the sections (one section = a cell without compartments). */
type Model = { week: string; cells: Record<Id, CardMeasure[][]> }[];

const W41 = '2026-W41';
const W42 = '2026-W42';
const W43 = '2026-W43';

/** c1: three compartments (the second with a longer label), c2: none, c3: two compartments. */
const SLOT_MIN: Record<Id, number[]> = { c1: [SLOT_MIN_H, 46, SLOT_MIN_H], c3: [SLOT_MIN_H, SLOT_MIN_H] };

function model(): Model {
  return [
    { week: W41, cells: { c1: cards('sl||m|s', 'a'), c2: cards('ss', 'b'), c3: cards('|', 'c') } },
    { week: W42, cells: { c1: cards('|s||', 'd'), c2: cards('', 'e'), c3: cards('ls|s|m', 'f') } },
    { week: W43, cells: { c1: cards('|||ll', 'g'), c2: cards('m', 'h'), c3: cards('s||', 'k') } },
  ];
}

function inputOf(m: Model, footer = CELL_FOOTER_ADD): BoardLayoutInput {
  return {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density: 'comfortable',
    // G-E4: the fixture's columns at the standard width (columnFill 1; they fill the board since 1.1-WN)
    settings: { stdColumnWidth: 480, maxSubColumns: 2, columnFill: 1 },
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    cellFooter: footer,
    slotMinHeights: SLOT_MIN,
    weeks: m.map((w) => ({
      week: w.week,
      cells: Object.fromEntries(Object.entries(w.cells).map(([c, secs]) => [c, secs.flat()])),
      sections: Object.fromEntries(Object.entries(w.cells).filter(([c]) => SLOT_MIN[c]).map(([c, secs]) => [c, secs.map((s) => s.length)])),
    })),
  };
}

/** Reference on the data level: the card out of its cell, into the target section at the index (independent of moveItemInRows). */
function moved(m: Model, move: MoveSpec | null): Model {
  if (!move) return m;
  let card: CardMeasure | undefined;
  const out = m.map((w) => ({
    week: w.week,
    cells: Object.fromEntries(
      Object.entries(w.cells).map(([c, secs]) => [
        c,
        secs.map((s) =>
          s.filter((x) => {
            if (x.id !== move.itemId) return true;
            card = x;
            return false;
          }),
        ),
      ]),
    ) as Record<Id, CardMeasure[][]>,
  }));
  if (!card) throw new Error(move.itemId);
  const secs = out.find((w) => w.week === move.toWeek)!.cells[move.toColumnId];
  const s = move.toSection === undefined || move.toSection >= secs.length ? secs.length - 1 : move.toSection;
  secs[s].splice(Math.max(0, Math.min(secs[s].length, move.toIndex)), 0, card);
  return out;
}

const params = (layout: BoardLayout, input: BoardLayoutInput): LayoutParams => ({
  columnWidth: layout.columnWidth,
  maxSubColumns: input.settings.maxSubColumns,
  rowMinHeight: DENSITY[input.density].rowMinHeight,
  cardGap: DENSITY[input.density].cardGap,
  cellFooter: input.cellFooter,
});

function heightOf(m: Model, id: Id): number {
  for (const w of m) for (const secs of Object.values(w.cells)) for (const s of secs) for (const x of s) if (x.id === id) return cardHeight(x.titleLines, x.hasMeta, 'comfortable');
  throw new Error(id);
}

function where(m: Model, id: Id): [string, string] {
  for (const w of m) for (const [c, secs] of Object.entries(w.cells)) if (secs.some((s) => s.some((x) => x.id === id))) return [w.week, c];
  throw new Error(id);
}

function mv(m: Model, itemId: Id, to: [string, string], toSection: number | undefined, toIndex: number): MoveSpec {
  const [fromWeek, fromColumnId] = where(m, itemId);
  return { itemId, height: heightOf(m, itemId), fromWeek, fromColumnId, toWeek: to[0], toColumnId: to[1], toSection, toIndex };
}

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

describe('board layout with compartments', () => {
  const m = model();
  const layout = computeBoardLayout(inputOf(m));

  it('frames and sections reach the geometry; every row is as tall as its tallest cell', () => {
    const g = boardGeometry(layout);
    const c1 = g.cells.find((c) => c.week === W41 && c.columnId === 'c1')!;
    expect(c1.sections).toEqual([2, 0, 1, 1]);
    expect(c1.frameYs).toHaveLength(3);
    expect(c1.frameHs![1]).toBe(SLOT_EMPTY_H); // r13-u9: empty – a narrow row, whatever its label's length
    const c2 = g.cells.find((c) => c.week === W41 && c.columnId === 'c2')!;
    expect(c2.sections).toBeUndefined();
    for (const row of layout.rows) expect(row.height).toBe(Math.max(DENSITY.comfortable.rowMinHeight, ...row.cells.map((c) => c.height)));
    // an empty cell of a column with compartments still shows its frames
    const empty = g.cells.find((c) => c.week === W42 && c.columnId === 'c1')!;
    expect(empty.frameYs).toHaveLength(3);
  });

  it('a column without compartments is laid out exactly as without the feature', () => {
    const without = computeBoardLayout({ ...inputOf(m), slotMinHeights: undefined, weeks: inputOf(m).weeks.map((w) => ({ week: w.week, cells: { c2: w.cells.c2 } })), columns: [{ id: 'c2' }] });
    const withC2 = computeBoardLayout({ ...inputOf(m), columns: [{ id: 'c2' }] });
    expect(withC2.rows.map((r) => r.cells)).toEqual(without.rows.map((r) => r.cells));
  });

  it('every card of a cell with compartments: x in a sub-column of its area (frame or „Allgemein“), width as measured (sectionSlotWidth)', () => {
    let twoColumns = 0;
    layout.rows.forEach((row) =>
      row.cells.forEach((cell) => {
        if (!cell.sections) return;
        let i = 0;
        cell.sections.forEach((count, s) => {
          // the last section is „Allgemein“: the whole cell (r12fs/fs2)
          const inFrame = s < cell.sections!.length - 1;
          for (let k = 0; k < count; k++, i++) {
            const w = sectionSlotWidth(layout.columnWidth, inFrame, count, 2);
            expect(cell.slots[i].width).toBe(w);
            expect([cardAreaLeft(inFrame), cardAreaLeft(inFrame) + w + SUB_GAP]).toContain(cell.slots[i].x);
            if (inFrame && cell.slots[i].x > cardAreaLeft(true)) twoColumns++;
          }
        });
      }),
    );
    // the standard width 480 keeps the two-column mode inside a compartment (P13-B2)
    expect(layout.columnWidth).toBe(480);
    expect(twoColumns).toBeGreaterThan(0);
  });

  it('a column listed with compartments but without a sections entry for a week: all its cards below the frames', () => {
    const input = inputOf(m);
    const l2 = computeBoardLayout({ ...input, weeks: input.weeks.map((w) => ({ week: w.week, cells: w.cells })) });
    const cell = l2.rows[0].cells[0];
    expect(cell.sections).toEqual([0, 0, 0, 4]);
  });
});

describe('delta relayout with compartments = full layout of the moved data', () => {
  const sequences: [string, (m: Model) => MoveSpec[]][] = [
    ['within a compartment and into an empty one', (m) => [mv(m, 'a0', [W41, 'c1'], 0, 1), mv(m, 'a0', [W41, 'c1'], 1, 0), mv(m, 'a0', [W41, 'c1'], 2, 0)]],
    ['out of the compartments and back', (m) => [mv(m, 'a2', [W41, 'c1'], 3, 0), mv(m, 'a2', [W41, 'c1'], 3, 5), mv(m, 'a2', [W41, 'c1'], 0, 0)]],
    ['to a cell without compartments and on into another column’s compartment', (m) => [mv(m, 'a1', [W41, 'c2'], undefined, 1), mv(m, 'a1', [W42, 'c3'], 1, 1), mv(m, 'a1', [W43, 'c3'], 2, 0)]],
    ['from a plain cell into compartments over several rows', (m) => [mv(m, 'b0', [W42, 'c1'], 1, 0), mv(m, 'b0', [W42, 'c1'], 1, 1), mv(m, 'b0', [W43, 'c1'], 0, 0), mv(m, 'b0', [W43, 'c1'], undefined, 9)]],
    ['a tall card makes a frame and the row grow, leaving shrinks them back', (m) => [mv(m, 'g0', [W43, 'c1'], 0, 0), mv(m, 'g0', [W43, 'c1'], 1, 0), mv(m, 'g0', [W41, 'c3'], 0, 0)]],
  ];

  for (const [name, build] of sequences) {
    it(name, () => {
      const m = model();
      const input = inputOf(m);
      const base = computeBoardLayout(input);
      const moves = build(m);
      const activeId = moves[0].itemId;
      let view = fullView(base, activeId);
      let prev: MoveSpec | null = null;
      for (const next of [...moves, null]) {
        const delta = relayoutAffected(base.models, base.rows.map((r) => r.height), prev, next, params(base, input), base.cellX);
        view = applyRelayoutDelta(view, delta, base.models, activeId);
        const ref = fullView(computeBoardLayout(inputOf(moved(m, next))), activeId);
        expect(view.geometry).toEqual(ref.geometry);
        expect(view.targets).toEqual(ref.targets);
        expect(view.rows).toEqual(ref.rows);
        prev = next;
      }
    });
  }
});

// --- drop spot ----------------------------------------------------------------------------------------------------------------

describe('drop spot: delete zone > compartment > cell, index inside a compartment', () => {
  const m = model();
  const layout = computeBoardLayout(inputOf(m));
  const g = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = fullView(layout, 'x').targets;
  const idx = (week: string, col: string) => g.cells.findIndex((c) => c.week === week && c.columnId === col);
  const NONE: DropSpot = { zone: -1, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 };
  const band = (cell: number, s: number) => {
    const out = [0, 0];
    slotBand(g.cells[cell], s, out);
    return out;
  };
  const spot = (px: number, py: number, cx: number, cy: number, active: Id, current: DropSpot = NONE, zoneH = ADD_FIELD_H) =>
    boardDropSpot(px, py, cx, cy, g.cells, null, armedDeleteCell(px, py, g.rects, -1, HYSTERESIS_PX, zoneH), current, HYSTERESIS_PX, zoneH, targets, active, INSERT_DEADZONE_PX);
  const a = idx(W41, 'c1');
  const cellA = g.cells[a];
  const midX = cellA.x + cellA.w / 2;

  it('bands tile the compartment part of a cell without holes: the first from the cell top, the last to half the gap below its frame', () => {
    const [t0, b0] = band(a, 0);
    const [t1, b1] = band(a, 1);
    const [t2, b2] = band(a, 2);
    expect(t0).toBe(cellA.y);
    expect(b0).toBe(t1);
    expect(b1).toBe(t2);
    expect(b2).toBe(cellA.y + cellA.frameYs![2] + cellA.frameHs![2] + SLOT_FREE_GAP / 2);
    // each frame lies inside its band
    for (let s = 0; s < 3; s++) {
      const [t, b] = band(a, s);
      expect(cellA.y + cellA.frameYs![s]).toBeGreaterThanOrEqual(t);
      expect(cellA.y + cellA.frameYs![s] + cellA.frameHs![s]).toBeLessThanOrEqual(b);
    }
  });

  it('the pointer on a frame picks that compartment – even with the ghost’s centre over another cell (Fach > Zelle)', () => {
    const [t1, b1] = band(a, 1);
    const other = g.cells[idx(W41, 'c2')];
    const s = spot(midX, (t1 + b1) / 2, other.x + 20, other.y + 20, 'b0');
    expect(s).toEqual({ zone: -1, anchor: ZONE_HERE, cell: a, section: 1, index: 0 });
  });

  it('the pointer on the delete zone wins over a compartment and the cell (Löschfläche > Fach)', () => {
    for (const zoneH of [ADD_FIELD_H, ADD_FIELD_HIT]) {
      const z = deleteZoneRect(cellA, zoneH);
      const [t0, b0] = band(a, 0);
      const s = spot(z.x + z.w / 2, z.y + z.h / 2, midX, (t0 + b0) / 2, 'a0', NONE, zoneH);
      expect(s).toMatchObject({ zone: a, cell: -1, section: -1, index: -1 });
      // and no compartment band reaches into a zone
      const [, last] = band(a, 2);
      expect(last).toBeLessThanOrEqual(z.y);
    }
  });

  it('no frame under the pointer: the cell under the ghost’s centre, below its compartments', () => {
    const free = cellA.y + cellA.frameYs![2] + cellA.frameHs![2] + SLOT_FREE_GAP + 4; // in the room below the frames
    expect(spot(midX, free, midX, free, 'b0')).toEqual({ zone: -1, anchor: ZONE_HERE, cell: a, section: 3, index: 0 });
    // pointer between two columns (in no cell), ghost centre over a compartment of the cell: below its compartments (not in one)
    const [t0, b0] = band(a, 0);
    expect(spot(cellA.x - 6, (t0 + b0) / 2, midX, (t0 + b0) / 2, 'b0')).toMatchObject({ cell: a, section: 3 });
    // a cell without compartments: the whole cell is one section
    const c2 = idx(W41, 'c2');
    const cell2 = g.cells[c2];
    expect(spot(cell2.x + 10, cell2.y + 10, cell2.x + 10, cell2.y + 10, 'a0')).toMatchObject({ cell: c2, section: 0, index: 0 });
    // nothing under the pointer or the ghost: no spot
    expect(spot(-50, -50, -50, -50, 'a0')).toEqual(NONE);
  });

  it('the insertion index in a compartment comes from the ghost’s centre among that compartment’s cards, the dragged one left out', () => {
    // compartment 0 of W41/c1 holds a0 (1 line) and a1 (2 lines)
    const [t0, b0] = band(a, 0);
    const py = (t0 + b0) / 2;
    const mids = sectionMidYs(cellA, 0, 'zz');
    expect(mids).toHaveLength(2);
    expect(spot(midX, py, midX, mids[0] - 10, 'b0').index).toBe(0);
    expect(spot(midX, py, midX, (mids[0] + mids[1]) / 2, 'b0').index).toBe(1);
    expect(spot(midX, py, midX, mids[1] + 10, 'b0').index).toBe(2);
    // the dragged card itself does not count
    expect(sectionMidYs(cellA, 0, 'a0')).toEqual([mids[1]]);
    expect(spot(midX, py, midX, mids[1] + 10, 'a0').index).toBe(1);
    // dead zone: within INSERT_DEADZONE_PX of a neighbour's middle the current index stays (same cell and section only)
    const cur: DropSpot = { zone: -1, anchor: ZONE_HERE, cell: a, section: 0, index: 1 };
    expect(spot(midX, py, midX, mids[1] + 2, 'b0', cur).index).toBe(1);
    expect(spot(midX, py, midX, mids[1] + 2, 'b0').index).toBe(2);
    // sections of other compartments and the cards without one
    expect(sectionMidYs(cellA, 1, 'zz')).toEqual([]);
    expect(sectionMidYs(cellA, 2, 'zz')).toHaveLength(1);
    expect(sectionMidYs(cellA, 3, 'zz')).toHaveLength(1);
    expect(sectionMidYs(cellA, 9, 'zz')).toEqual([]);
    // a cell without compartments: its whole list, the dragged card left out
    const plain = g.cells[idx(W41, 'c2')];
    expect(sectionMidYs(plain, 0, 'b0')).toEqual(plain.midYs.slice(1));
  });

  it('hysteresis: the current compartment holds until HYSTERESIS_PX past its band; a new one is entered at its edge', () => {
    const [, b0] = band(a, 0);
    const hold = slotHit(midX, b0 + HYSTERESIS_PX - 1, g.cells, a, 0, HYSTERESIS_PX);
    expect(hold).toEqual({ cell: a, section: 0 });
    expect(slotHit(midX, b0 + HYSTERESIS_PX + 1, g.cells, a, 0, HYSTERESIS_PX)).toEqual({ cell: a, section: 1 });
    expect(slotHit(midX, b0, g.cells, -1, -1, HYSTERESIS_PX)).toEqual({ cell: a, section: 1 });
    expect(slotHit(midX, b0 - 0.5, g.cells, -1, -1, HYSTERESIS_PX)).toEqual({ cell: a, section: 0 });
    // sideways: the cell's width grown alike
    expect(slotHit(cellA.x - HYSTERESIS_PX + 1, b0 - 2, g.cells, a, 0, HYSTERESIS_PX)).toEqual({ cell: a, section: 0 });
    expect(slotHit(cellA.x - HYSTERESIS_PX - 1, b0 - 2, g.cells, a, 0, HYSTERESIS_PX)).toEqual({ cell: -1, section: -1 });
    // a stale current (section beyond the compartments) is ignored
    expect(slotHit(midX, b0 - 2, g.cells, a, 7, HYSTERESIS_PX)).toEqual({ cell: a, section: 0 });
  });

  it('no flip-flop: along a vertical sweep through a cell the spot changes only at band edges, and back the same way', () => {
    let cur = NONE;
    const seen: string[] = [];
    for (let y = cellA.y; y < cellA.y + cellA.h; y += 1) {
      cur = spot(midX, y, midX, y, 'zz', cur);
      const key = `${cur.zone}/${cur.cell}/${cur.section}`;
      if (seen[seen.length - 1] !== key) seen.push(key);
    }
    expect(seen).toEqual([`-1/${a}/0`, `-1/${a}/1`, `-1/${a}/2`, `-1/${a}/3`, `${a}/-1/-1`]);
  });
});

describe('r12fs/fs2 (W2): the order at the foot of a cell with compartments – drawn „Löschen“ > band > the rest of the zone', () => {
  // one column, three compartments, a card in the first, „Allgemein“ empty: at rest the field stands right under the last frame
  const input = (footer: number): BoardLayoutInput => ({
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 480, maxSubColumns: 2, columnFill: 1 },
    columns: [{ id: 'c1' }],
    cellFooter: footer,
    slotMinHeights: { c1: [SLOT_MIN_H, SLOT_MIN_H, SLOT_MIN_H] },
    weeks: [{ week: W41, cells: { c1: [{ id: 'p', titleLines: 1, hasMeta: false }] }, sections: { c1: [1, 0, 0, 0] } }],
  });
  const NONE: DropSpot = { zone: -1, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 };

  for (const [mode, footer, hitH] of [
    ['mouse', CELL_FOOTER_ADD, ADD_FIELD_H],
    ['touch', CELL_FOOTER_ADD_TOUCH, ADD_FIELD_HIT],
  ] as const) {
    it(`${mode}: the band of the last compartment, the field below it, the drawn strip`, () => {
      const layout = computeBoardLayout(input(footer));
      const g = boardGeometry(layout);
      const targets = fullView(layout, 'p').targets;
      const c = g.cells[0];
      const band = [0, 0];
      slotBand(c, 2, band);
      const frameBottom = c.y + c.frameYs![2] + c.frameHs![2];
      const hit = deleteZoneRect(g.rects[0], hitH);
      const strip = deleteZoneRect(g.rects[0], ADD_FIELD_H);
      expect(strip.y - frameBottom, 'the field right under the last frame').toBe(mode === 'touch' ? 9 : 6);
      const x = c.x + c.w / 2;
      const spot = (py: number, current: DropSpot = NONE) => boardDropSpot(x, py, x, py, g.cells, null, 0, current, HYSTERESIS_PX, hitH, targets, 'p', INSERT_DEADZONE_PX);
      if (mode === 'touch') {
        // the touch area reaches up to the frame, over the band's last 3 px: there the band wins
        expect(hit.y).toBeLessThan(band[1]);
        for (let y = Math.ceil(hit.y); y < band[1]; y++) expect(spot(y), `at ${y - frameBottom} px under the frame`).toMatchObject({ zone: -1, cell: 0, section: 2 });
        // below the band, above the strip: since r14-gl8 (GPV1, rule (b): only the drawn strip counts, the touch area no longer
        // reaches up above it) the cell, no zone (changed expectation: before, the zone's touch area)
        expect(spot((band[1] + strip.y) / 2)).toMatchObject({ zone: -1, cell: 0 });
      } else {
        expect(hit.y, 'mouse: the hit area is the strip, apart from the band').toBeGreaterThan(band[1]);
      }
      // on the strip: the zone – also against the band held with its hysteresis
      const held: DropSpot = { zone: -1, anchor: ZONE_HERE, cell: 0, section: 2, index: 0 };
      expect(band[1] + HYSTERESIS_PX, 'the held band reaches into the strip').toBeGreaterThan(strip.y);
      expect(spot(strip.y + 1, held)).toMatchObject({ zone: 0 });
      expect(spot(strip.y + strip.h / 2)).toMatchObject({ zone: 0 });
    });
  }
});
