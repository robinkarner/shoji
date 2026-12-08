// r12s/p11 (Robin N025, sideways scroll of the board): when the board scrolls sideways, where a screen point lies in its content
// (world coordinates), how far it scrolls, and the sideways auto-scroll band of a drag – checked against real board layouts.

import { describe, expect, it } from 'vitest';

import { MAX_COLUMNS } from '../../src/core/domain/columns';
import { computeBoardLayout } from '../../src/core/layout/boardLayout';
import {
  contentX,
  maxScrollX,
  maxScrollY,
  REVEAL_SIDE_AIR,
  revealRoom,
  revealScrollX,
  overflowColumnWidth,
  screenX,
  scrollStep,
  sideAutoScrollVelocity,
  sideScrollOf,
  withEndRoom,
} from '../../src/core/layout/boardScroll';
import { boardMetricsFor, COLUMN_GAP, COLUMN_MIN_WIDTH, COLUMN_MIN_WIDTH_TOUCH, columnsThatFit, KW_COLUMN_WIDTH } from '../../src/core/layout/breakpoints';
import { PANEL_STAGE_WIDTHS } from '../../src/core/layout/panelWidth';
import { cardTextWidth } from '../../src/core/layout/cardCheckbox';
import { cellSlotWidth } from '../../src/core/layout/cellColumns';
import { AUTO_SCROLL } from '../../src/core/physics/autoScroll';
import { hitTest } from '../../src/core/physics/hitTest';

/** A board layout like the board computes it (no cards needed: only the columns' x matter here). */
function layoutFor(windowWidth: number, inspectorWidth: number, columns: number, touch = false, scrollBarRight = 0) {
  return computeBoardLayout({
    viewportWidth: windowWidth,
    viewportHeight: 900,
    inspectorWidth,
    density: 'comfortable',
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: Array.from({ length: columns }, (_, i) => ({ id: `c${i}` })),
    weeks: [{ week: '2026-W41', cells: {} }],
    // r14-sl1 (E19): the board's measures by its own width (the window less the panel beside it), as Board.tsx
    metrics: boardMetricsFor(windowWidth - inspectorWidth, touch),
    scrollBarRight,
  });
}

/** r14-sl1 (E17): the panel at 1440 px – the medium class's narrow stage (überholt: 24 % of the window, 346 px). */
const DETAILS_1440 = PANEL_STAGE_WIDTHS.medium.narrow;
/** r13-ts1: the overlay at the right edge of the tablet's board (320 px then); the board has none since r14-sl1 (E19) – the rule stays. */
const OVERLAY_1024 = 320;

/** Where the columns of a layout stand on the screen at offset 0 in a board `view` px wide: whole ones and the next one's visible part. */
function atOffsetZero(layout: ReturnType<typeof layoutFor>, view: number): { whole: number; nextVisible: number } {
  let whole = 0;
  let nextVisible = 0;
  for (const x of layout.cellX) {
    if (x + layout.columnWidth <= view) whole++;
    else {
      nextVisible = Math.max(0, view - x);
      break;
    }
  }
  return { whole, nextVisible };
}

describe('sideScrollOf', () => {
  it('is null while the content fits (half a pixel of rounding is no overflow)', () => {
    expect(sideScrollOf(1440, 1440, 88)).toBeNull();
    expect(sideScrollOf(1440.4, 1440, 88)).toBeNull();
    expect(sideScrollOf(1200, 0, 88)).toBeNull();
  });
  it('reports the content width and the frozen KW column when the content is wider', () => {
    expect(sideScrollOf(1548, 1440, 88)).toEqual({ contentWidth: 1548, frozenLeft: 88 });
  });
  it('never freezes more than the viewport', () => {
    expect(sideScrollOf(400, 60, 88)).toEqual({ contentWidth: 400, frozenLeft: 60 });
  });
  it('real layouts at 1440: seven columns fit, eight scroll sideways; with the details open only five fit', () => {
    const seven = layoutFor(1440, 0, 7);
    expect(sideScrollOf(seven.contentWidth, 1440, seven.kwColumnWidth)).toBeNull();
    const eight = layoutFor(1440, 0, MAX_COLUMNS);
    // seven whole columns of 179 px share the width (decision 4 (c)): 88 + 2·16 + 8·179 + 7·12
    expect(eight.overflow).toBe(true);
    expect(eight.columnWidth).toBe(179);
    expect(eight.contentWidth).toBe(KW_COLUMN_WIDTH + 32 + MAX_COLUMNS * 179 + (MAX_COLUMNS - 1) * COLUMN_GAP);
    expect(sideScrollOf(eight.contentWidth, 1440, eight.kwColumnWidth)).toEqual({ contentWidth: 1636, frozenLeft: 88 });
    const inspector = DETAILS_1440;
    const withDetails = layoutFor(1440, inspector, MAX_COLUMNS);
    const side = sideScrollOf(withDetails.contentWidth, 1440 - inspector, withDetails.kwColumnWidth);
    expect(side).not.toBeNull();
    // five whole columns of 179 px beside the 384-px details (r14-sl1, L-78; beside 346 px they were 186)
    expect(withDetails.columnWidth).toBe(179);
    expect(maxScrollX(side, 1440 - inspector)).toBe(withDetails.contentWidth - (1440 - inspector));
  });
});

describe('maxScrollX and scrollStep', () => {
  it('maxScrollX is the content beyond the viewport, 0 without sideways scroll', () => {
    expect(maxScrollX({ contentWidth: 1548, frozenLeft: 88 }, 1440)).toBe(108);
    expect(maxScrollX(null, 1440)).toBe(0);
    expect(maxScrollX({ contentWidth: 1000, frozenLeft: 88 }, 1440)).toBe(0);
  });
  it('maxScrollY (r13-g13): rows, room below the last row and a sideways bar minus the visible rows; never below 0', () => {
    expect(maxScrollY(5000, 0, 0, 848)).toBe(4152);
    expect(maxScrollY(5000, 96, 0, 848)).toBe(4248);
    expect(maxScrollY(5000, 0, 15, 848)).toBe(4167);
    expect(maxScrollY(300, 0, 0, 848)).toBe(0);
  });
  it('scrollStep moves by v·dt and stays within 0 … max', () => {
    expect(scrollStep(50, 1200, 16, 108)).toBeCloseTo(69.2);
    expect(scrollStep(100, 1200, 16, 108)).toBe(108);
    expect(scrollStep(10, -1200, 16, 108)).toBe(0);
    expect(scrollStep(10, 600, 16, -5)).toBe(0);
  });
});

describe('contentX (world coordinates)', () => {
  const side = { contentWidth: 1548, frozenLeft: 88 };
  it('adds the sideways offset to a visible point', () => {
    expect(contentX(500, 0, side, 1440, false)).toBe(500);
    expect(contentX(500, 108, side, 1440, false)).toBe(608);
    expect(contentX(88, 108, side, 1440, false)).toBe(196);
    expect(contentX(1440, 108, side, 1440, false)).toBe(1548);
  });
  it('a point over the frozen KW column or beyond the viewport hits nothing (NaN) …', () => {
    expect(contentX(40, 108, side, 1440, false)).toBeNaN();
    expect(contentX(1500, 108, side, 1440, false)).toBeNaN();
    // every rectangle test with NaN is false: no zone, no compartment, no cell
    expect(hitTest(contentX(40, 108, side, 1440, false), 50, [{ x: 0, y: 0, w: 2000, h: 100 }], -1, 8)).toBe(-1);
  });
  it('… or, clamped, the nearest visible content (a ghost centre over the KW column targets the first visible column)', () => {
    expect(contentX(40, 108, side, 1440, true)).toBe(88 + 108);
    expect(contentX(1500, 108, side, 1440, true)).toBe(1440 + 108);
  });
  it('without sideways scroll every point counts as it is (the KW column too)', () => {
    expect(contentX(40, 0, null, 1440, false)).toBe(40);
    expect(contentX(-20, 0, null, 1440, true)).toBe(-20);
  });
  it('screenX is the inverse for a visible point: the ghost lands where its slot is drawn', () => {
    for (const sx of [0, 37, 108]) for (const lx of [88, 300, 1439]) expect(screenX(contentX(lx, sx, side, 1440, false), 12, sx)).toBe(12 + lx);
  });
  it('after scrolling to the end, a pointer on the eighth column hits the eighth column of the real layout', () => {
    const layout = layoutFor(1440, 0, MAX_COLUMNS);
    const s = sideScrollOf(layout.contentWidth, 1440, layout.kwColumnWidth);
    const max = maxScrollX(s, 1440);
    const rects = layout.cellX.map((x) => ({ x, y: 0, w: layout.columnWidth, h: 600 }));
    // the last column's middle on the screen at the end of the scroll
    const screen = layout.cellX[MAX_COLUMNS - 1] + layout.columnWidth / 2 - max;
    expect(screen).toBeLessThan(1440);
    expect(hitTest(contentX(screen, max, s, 1440, false), 300, rects, -1, 8)).toBe(MAX_COLUMNS - 1);
    // at offset 0 the same screen point is the seventh column – the offset decides
    expect(hitTest(contentX(screen, 0, s, 1440, false), 300, rects, -1, 8)).toBe(MAX_COLUMNS - 2);
  });
});

describe('sideAutoScrollVelocity', () => {
  const side = { contentWidth: 1548, frozenLeft: 88 };
  const { zoneMouse: zone, vmaxMouse: vmax } = AUTO_SCROLL;
  it('is 0 without sideways scroll and in the middle', () => {
    expect(sideAutoScrollVelocity(1430, null, 1440, zone, vmax)).toBe(0);
    expect(sideAutoScrollVelocity(700, side, 1440, zone, vmax)).toBe(0);
  });
  it('the left band starts at the frozen KW column, not at the screen edge', () => {
    expect(sideAutoScrollVelocity(88 + zone + 1, side, 1440, zone, vmax)).toBe(0);
    expect(sideAutoScrollVelocity(88 + zone / 2, side, 1440, zone, vmax)).toBeCloseTo(-vmax / 8);
    // over the KW column itself: full speed to the left
    expect(sideAutoScrollVelocity(40, side, 1440, zone, vmax)).toBe(-vmax);
  });
  it('the right band ends at the viewport edge (cubic, like the vertical one)', () => {
    expect(sideAutoScrollVelocity(1440 - zone - 1, side, 1440, zone, vmax)).toBe(0);
    expect(sideAutoScrollVelocity(1440 - zone / 2, side, 1440, zone, vmax)).toBeCloseTo(vmax / 8);
    expect(sideAutoScrollVelocity(1440, side, 1440, zone, vmax)).toBe(vmax);
  });
});

describe('overflowColumnWidth (decision 4 (c), P11-B3/B10: whole columns in a readable width while the board scrolls sideways)', () => {
  // the boards of the review (Prüfung 1, T1): window, details, pointer – the width and the whole columns at offset 0
  const cases = [
    { name: '1440 mouse', window: 1440, inspector: 0, touch: false, width: 179, whole: 7 },
    // r14-sl1 (L-78): beside the 384-px details 179 px (beside 346 px 186)
    { name: '1440 mouse, details open', window: 1440, inspector: DETAILS_1440, touch: false, width: 179, whole: 5 },
    // r14-ks (E21, L-78): at the touch columns from 208 px (before 150: 172/5, 178/4, 165/4) – fewer whole columns, each wider
    { name: '1024 touch (iPad landscape)', window: 1024, inspector: 0, touch: true, width: 218, whole: 4 },
    { name: '820 touch (iPad Air upright)', window: 820, inspector: 0, touch: true, width: 242, whole: 3 },
    { name: '768 touch (iPad 9.7″ upright)', window: 768, inspector: 0, touch: true, width: 224, whole: 3 },
  ];
  for (const c of cases)
    it(`${c.name}: ${c.whole} whole columns of ${c.width} px at offset 0, not one pixel of the next one, for every count beyond the edge`, () => {
      const view = c.window - c.inspector;
      for (let n = c.whole + 1; n <= MAX_COLUMNS; n++) {
        const l = layoutFor(c.window, c.inspector, n, c.touch);
        expect(l.overflow, `${n} columns scroll`).toBe(true);
        // the same width for every number of columns beyond the edge: a column added there squeezes none of the others
        expect(l.columnWidth, `${n} columns`).toBe(c.width);
        expect(atOffsetZero(l, view), `${n} columns at offset 0`).toEqual({ whole: c.whole, nextVisible: 0 });
        expect(l.columnWidth).toBeGreaterThanOrEqual(c.touch ? COLUMN_MIN_WIDTH_TOUCH : COLUMN_MIN_WIDTH);
      }
    });
  it('as wide as the board that shows exactly these columns, within the rounding (+0…2 px at the 16-px margin, ±1 at the 8-px one)', () => {
    for (const c of cases) {
      const fits = layoutFor(c.window, c.inspector, c.whole, c.touch);
      expect(fits.overflow, c.name).toBe(false);
      const scrolls = layoutFor(c.window, c.inspector, c.whole + 1, c.touch);
      const d = scrolls.columnWidth - fits.columnWidth;
      if (c.window >= 1024) expect(d, c.name).toBeGreaterThanOrEqual(0);
      else expect(d, c.name).toBeGreaterThanOrEqual(-1);
      expect(d, c.name).toBeLessThanOrEqual(2);
    }
    // the fitting boards next to these (r14-ks: four at 1024, three at 820 and 768; before 171, 178, 165 for five, four, four)
    expect(layoutFor(1024, 0, 4, true).columnWidth).toBe(217);
    expect(layoutFor(820, 0, 3, true).columnWidth).toBe(241);
    expect(layoutFor(768, 0, 3, true).columnWidth).toBe(224);
  });
  it('with a classic scroll bar inside the board (Windows Chrome, 15 px) the whole columns end beside the bar', () => {
    const l = layoutFor(1440, 0, MAX_COLUMNS, false, 15);
    expect(l.columnWidth).toBe(177);
    expect(atOffsetZero(l, 1440 - 15)).toEqual({ whole: 7, nextVisible: 0 });
    // a board that fits ignores the bar, as before (its 16-px margin takes it)
    expect(layoutFor(1440, 0, 7, false, 15).columnWidth).toBe(layoutFor(1440, 0, 7).columnWidth);
  });
  it('the number of whole columns is the one that fits at the least width; never under the least width, never over the standard width', () => {
    for (const [w, touch] of [[1440, false], [1024, true], [820, true], [768, true], [700, true]] as const) {
      const m = boardMetricsFor(w, touch);
      const width = overflowColumnWidth(w, 480, m);
      const k = columnsThatFit(w, m);
      expect(width).toBeGreaterThanOrEqual(m.minColumnWidth);
      // k columns and k − 1 gaps fit beside the KW column and the margin, the next column does not begin before the edge
      expect(m.kwWidth + m.margin + k * width + (k - 1) * COLUMN_GAP).toBeLessThanOrEqual(w);
      expect(m.kwWidth + m.margin + k * (width + COLUMN_GAP)).toBeGreaterThanOrEqual(w);
    }
    // a board too narrow for two columns: one column, at least the least width
    expect(overflowColumnWidth(300, 480, boardMetricsFor(300, true))).toBeGreaterThanOrEqual(COLUMN_MIN_WIDTH_TOUCH);
    // a standard width below the fill (not reachable in the settings, 320–640 px) holds
    expect(overflowColumnWidth(1440, 170, boardMetricsFor(1440, false))).toBe(170);
  });
  it('a touch card in a scrolling board keeps the title room of the fitting board (never squeezed to the least width)', () => {
    // before Paket 11 (D8) six columns at 1024 were cut down to five of 171 px; r14-ks (E21): six scroll in whole columns of 218 px
    const six = layoutFor(1024, 0, 6, true);
    expect(six.columnWidth).toBe(218);
    expect(cardTextWidth(cellSlotWidth(six.columnWidth, 1))).toBeGreaterThan(cardTextWidth(cellSlotWidth(COLUMN_MIN_WIDTH_TOUCH, 1)));
    expect(cardTextWidth(cellSlotWidth(six.columnWidth, 1))).toBeGreaterThanOrEqual(cardTextWidth(cellSlotWidth(layoutFor(1024, 0, 4, true).columnWidth, 1)));
  });

  it('r14-ks (E21, Robin N222 „Schlitzer“): at the touch a column is at least 208 px, its card’s title at least 135 px; with the mouse 168 as before', () => {
    expect(COLUMN_MIN_WIDTH_TOUCH).toBe(208);
    expect(COLUMN_MIN_WIDTH).toBe(168);
    expect(cardTextWidth(cellSlotWidth(COLUMN_MIN_WIDTH_TOUCH, 1))).toBe(135);
    // whole columns at rest (iPad formats): 1366 × 1024 five, 1180 × 820 four, 1024 × 768 four, 820 × 1180 three, 744 × 1133 three
    for (const [w, whole] of [
      [1366, 5],
      [1180, 4],
      [1024, 4],
      [820, 3],
      [744, 3],
    ] as const)
      expect(columnsThatFit(w, boardMetricsFor(w, true)), `${w}`).toBe(whole);
  });
});

describe('revealScrollX (keyboard drag and selection brought into view sideways)', () => {
  const side = { contentWidth: 1548, frozenLeft: 88 };
  it('nothing to do without sideways scroll, for a card in view, or for less than a pixel', () => {
    expect(revealScrollX(1360, 152, 0, null, 1440)).toBeUndefined();
    expect(revealScrollX(500, 152, 0, side, 1440)).toBeUndefined();
    expect(revealScrollX(500, 152, 0.4, side, 1440)).toBeUndefined();
  });
  it('a card beyond the right edge: its right edge plus the air comes to the edge (clamped to the end)', () => {
    // the seventh column's card (content x 1192 … 1344) at offset 0 in a 1300-px view
    expect(revealScrollX(1192, 152, 0, side, 1300)).toBe(1192 + 152 + REVEAL_SIDE_AIR - 1300);
    // the eighth column's card at 1440 (content x 1372 … 1524): fully in, 12 px before the edge
    expect(revealScrollX(1372, 152, 0, side, 1440)).toBe(1372 + 152 + REVEAL_SIDE_AIR - 1440);
    // never beyond the content's end
    expect(revealScrollX(1500, 40, 0, side, 1440)).toBe(108);
  });
  it("a card under the frozen KW pane: its left edge less the air comes to the pane's edge", () => {
    expect(revealScrollX(150, 152, 108, side, 1440)).toBe(150 - REVEAL_SIDE_AIR - 88);
    // never before the start
    expect(revealScrollX(96, 152, 108, side, 1440)).toBe(0);
  });
  it('a span wider than the room shows its left edge', () => {
    expect(revealScrollX(400, 1400, 0, { contentWidth: 3000, frozenLeft: 88 }, 1440)).toBe(400 - REVEAL_SIDE_AIR - 88);
  });
  it('real layout: every card of the eight columns ends up between the KW pane and the edge', () => {
    const layout = layoutFor(1440, 0, MAX_COLUMNS);
    const s = sideScrollOf(layout.contentWidth, 1440, layout.kwColumnWidth);
    const max = maxScrollX(s, 1440);
    for (const from of [0, Math.round(max / 2), max])
      for (const x of layout.cellX) {
        const left = x + 8;
        const w = layout.columnWidth - 16;
        const to = revealScrollX(left, w, from, s, 1440) ?? from;
        expect(left - to, `card at ${left} from offset ${from}`).toBeGreaterThanOrEqual(88);
        expect(left + w - to).toBeLessThanOrEqual(1440);
      }
  });
});

describe('r13-ts1 (TS1-E3a): the reveal beside an overlay at the right edge', () => {
  // the tablet's board at 1024 px with the mouse: five whole columns of the six share the width (overflowColumnWidth)
  const layout = layoutFor(1024, 0, 6);
  const base = sideScrollOf(layout.contentWidth, 1024, layout.kwColumnWidth)!;
  const inner = 1024 - OVERLAY_1024;
  const lastLeft = layout.cellX[5] + 8;
  const lastW = layout.columnWidth - 16;
  it('the reveal ends at the overlay’s inner edge, the largest offset still counts from the viewport', () => {
    // the fourth column (content x … right edge) under the overlay at offset 0: brought before the inner edge with the air
    const left = layout.cellX[3] + 8;
    const w = layout.columnWidth - 16;
    expect(revealScrollX(left, w, 0, base, inner, 1024)).toBe(Math.min(left + w + REVEAL_SIDE_AIR - inner, maxScrollX(base, 1024)));
    // with the inner edge as the viewport (the old call) the clamp would allow an offset the board does not have
    expect(maxScrollX(base, inner)).toBeGreaterThan(maxScrollX(base, 1024));
    // the last column cannot come beside the overlay within the board's own range: clamped to its end
    expect(revealScrollX(lastLeft, lastW, 0, base, inner, 1024)).toBe(maxScrollX(base, 1024));
  });
  it('revealRoom: the room after the last column that the last card needs to lie whole beside the overlay – none where the range suffices', () => {
    const room = revealRoom(lastLeft + lastW, base, inner, 1024);
    expect(room).toBe(Math.ceil(lastLeft + lastW + REVEAL_SIDE_AIR - inner - maxScrollX(base, 1024)));
    expect(room).toBeGreaterThan(0);
    expect(room, 'never more than the overlay is wide').toBeLessThanOrEqual(OVERLAY_1024 + REVEAL_SIDE_AIR);
    // with that room the reveal puts the card's right edge plus the air exactly at the inner edge
    const wide = withEndRoom(base, room);
    const to = revealScrollX(lastLeft, lastW, maxScrollX(base, 1024), wide, inner, 1024)!;
    expect(lastLeft + lastW + REVEAL_SIDE_AIR - to).toBeCloseTo(inner, 6);
    expect(revealRoom(lastLeft + lastW, wide, inner, 1024), 'enough room: no more').toBe(0);
    // a card the range reaches already, and a board that fits, need none
    expect(revealRoom(layout.cellX[0] + 8 + lastW, base, inner, 1024)).toBe(0);
    expect(revealRoom(900, null, inner, 1024)).toBe(0);
  });
  it('withEndRoom: more content after the last column; a board that fits stays without, no room changes nothing', () => {
    expect(withEndRoom(base, 40)).toEqual({ contentWidth: base.contentWidth + 40, frozenLeft: base.frozenLeft });
    expect(withEndRoom(null, 40)).toBeNull();
    expect(withEndRoom(base, 0)).toBe(base);
  });
});
