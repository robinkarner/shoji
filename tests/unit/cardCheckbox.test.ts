// r12s/p04: geometry of the round checkbox on cards, calendar blocks and tray chips, and the title width that leaves room for
// it (core/layout/cardCheckbox.ts). The board measures titles with cardTextWidth(cellSlotWidth(…)); the card renders them in
// the same width – otherwise it would spring after loading (Runde 11 D9).
// r12fs/fs7 (Robin N056 Punkt 1, FS-E1): the card's circle 20 px in the vertical middle of the card at every height; the tick
// with the circle's parity (checkTickSize); the block's circle on its first title line (7 / compact 6).
// r14-ks (E22, Robin N236; L-78): no grip any more – no dots, no 44-px grip of the mobile web, no grip in calendar blocks and tray
// chips. The checkbox stands where it stood natively and with the mouse (17 px in), in every input mode, and the title keeps the
// 32-px reserve everywhere (before 61 beside the mobile web's grip).
// r14-gk (E41, Robin N293: „Kalender würde ich sie eher ganz weglassen“; L-78): the corner dots of r14-gp stay on the board's cards
// only – the calendar's forms (blocks, chips, its ghost) and their cases are gone; the title widths and checkbox geometry keep
// their fixed values.

import { describe, expect, it } from 'vitest';

import { type BlockTextMetrics, blockTextLayout } from '../../src/core/layout/blockTextLayout';
import { isPhoneLayout } from '../../src/core/layout/breakpoints';
import * as cardCheckbox from '../../src/core/layout/cardCheckbox';
import {
  BLOCK_BORDER,
  BLOCK_CHECKBOX_MIN_ROOM,
  BLOCK_CHECKBOX_MIN_WIDTH,
  BLOCK_PAD_Y,
  BLOCK_PAD_Y_COMPACT,
  blockCheckboxGeometry,
  blockCheckboxTop,
  CARD_BORDER,
  CARD_CHECKBOX_HIT_MOUSE,
  CARD_CHECKBOX_RIGHT,
  CARD_CHECKBOX_SIZE,
  CARD_PAD_LEFT,
  CARD_PAD_RIGHT,
  cardBodyReserve,
  cardCheckboxGeometry,
  cardCheckboxRect,
  cardGripDots,
  cardTextWidth,
  CHECKBOX_TEXT_GAP,
  chipCheckboxGeometry,
  chipMinWidth,
  CHECKBOX_CLIP_AIR,
  checkboxClipMinWidth,
  checkTickSize,
  chipTextReserve,
  GRIP_DOTS_AIR,
  GRIP_DOTS_INSET,
  GRIP_DOTS_SIZE,
  GRIP_DOTS_TOUCH_OPACITY,
  gripDotsOpacity,
  gripDotsPlace,
  PRESS_RETENTION_PX,
  pressReleasedOn,
  SMALL_CHECKBOX_HIT_MOUSE,
  SMALL_CHECKBOX_SIZE,
} from '../../src/core/layout/cardCheckbox';
import { CELL_PADDING, cellSlotWidth, layoutCell, SUB_GAP } from '../../src/core/layout/cellColumns';
import { type CompactBlockMetrics, compactTextWidth } from '../../src/core/layout/compactBlock';
import { cardHeight, DENSITY, type Density } from '../../src/core/layout/density';
import { repeatPlace, routineExtraHeight, routineRowTextRight, routineShape, routineTitleWidth } from '../../src/core/layout/routineCard';
import { wrapLineCount } from '../../src/core/layout/textWrap';

const TOUCH = 44;
const DENSITIES: Density[] = ['compact', 'comfortable'];

/** Monospaced stand-in for the canvas measurement: 7 px per character. */
const mono7 = (t: string) => 7 * Array.from(t).length;

describe('no grip (r14-ks, E22)', () => {
  // r14-gp (E35, Robin N265; L-78): the corner dots are back (GRIP_DOTS_INSET, GRIP_DOTS_SIZE, gripDotsPlace below), the grip stays
  // gone – no grip width, no right offset beside it, no place of the dots in the middle of a grip (the old gripDotsRect)
  it('the core keeps nothing the grip needed: no grip width, no right offset beside it, no place of dots in a grip', () => {
    const names = Object.keys(cardCheckbox);
    for (const gone of ['GRIP_HANDLE_WIDTH', 'CARD_CHECKBOX_RIGHT_HANDLE', 'gripDotsRect']) expect(names, gone).not.toContain(gone);
  });

  // r14-gk (E41, Robin N293 „Das sind halt einfach Einträge“; L-78: r14-gp placed dots in blocks, all-day items, sections, tray
  // chips and the calendar's ghost): the calendar keeps no dots – no form places any there; the board's card keeps cardGripDots
  it('the calendar has no corner dots: no place for a block, its signs’ rows, a chip or the calendar’s line – the board’s card keeps its', () => {
    const names = Object.keys(cardCheckbox);
    for (const gone of ['blockGripDots', 'blockSignRows', 'chipGripDots', 'GRIP_DOTS_INSET_CALENDAR']) expect(names, gone).not.toContain(gone);
    for (const kept of ['gripDotsPlace', 'cardGripDots', 'gripDotsOpacity', 'GRIP_DOTS_SIZE', 'GRIP_DOTS_INSET']) expect(names, kept).toContain(kept);
  });
});

// r14-gp (Auftrag runde14-1.0.2-teil-c Paket GP, requirement 4): the dots take no width – every function that measures or draws a
// title and every checkbox geometry gives exactly the values after r14-ks (fixed numbers, written down before the dots came);
// r14-gk (requirement 2): unchanged again with the calendar's dots gone – the calendar's titles and circles as before r14-gp
describe('unchanged after r14-ks: title widths and checkbox geometry (r14-gp requirement 4)', () => {
  /** DayColumn BLOCK_TEXT and COMPACT_METRICS (the tokens' values, as in blockTextLayout.test.ts and compactBlock.test.ts). */
  const BLOCK: BlockTextMetrics = { border: 1, padY: 5, titleLine: 16, timeLine: 16, narrowBelow: 84, padX: 8, padXNarrow: 5, checkboxReserve: 18, minWrapWidth: 60 };
  const COMPACT: CompactBlockMetrics = { borderLeft: 3, borderRight: 1, padX: 8, padXNarrow: 5, narrowBelow: 84, checkboxReserve: 18, checkboxMinWidth: 51, clipReserve: 16, oneLineH: 26, titleLine: 16, timeLine: 16, maxLines: 6, minWrapWidth: 60 };

  it('card: reserve 32, text width 243 in a 300-px slot, 105 in a 178-px column', () => {
    expect(cardBodyReserve()).toBe(32);
    expect(cardTextWidth(300)).toBe(243);
    expect(cardTextWidth(cellSlotWidth(178, 1))).toBe(105);
  });

  it('routine card: the plain width, less 18 for `Repeat` without points', () => {
    expect(routineTitleWidth(240, undefined)).toBe(183);
    expect(routineTitleWidth(240, routineShape({ points: true, current: true, counts: true, goalTarget: 30 }))).toBe(183);
    expect(routineTitleWidth(240, routineShape({ points: false, current: false, counts: false }))).toBe(165);
  });

  it('block in the hour grid: the title wraps in 104 / 122 / 40 / 58 px', () => {
    const w = (width: number, checkbox: boolean) => blockTextLayout({ height: 60, width, hasTime: true, checkbox }, BLOCK).textWidth;
    expect(w(140, true)).toBe(104);
    expect(w(140, false)).toBe(122);
    expect(w(70, true)).toBe(40);
    expect(w(70, false)).toBe(58);
  });

  it('compact block (all-day row, section, compactItemSize): 102 / 120 / 38 / 43 px', () => {
    expect(compactTextWidth({ width: 140, clip: false }, COMPACT)).toBe(102);
    expect(compactTextWidth({ width: 140, clip: false, checkbox: false }, COMPACT)).toBe(120);
    expect(compactTextWidth({ width: 70, clip: false }, COMPACT)).toBe(38);
    expect(compactTextWidth({ width: 50, clip: false }, COMPACT)).toBe(43);
  });

  it('tray chip: text reserve 28, least width 44 / 88', () => {
    expect(chipTextReserve()).toBe(28);
    expect(chipMinWidth(SMALL_CHECKBOX_HIT_MOUSE)).toBe(44);
    expect(chipMinWidth(TOUCH)).toBe(88);
  });

  it('checkbox geometry: card 17 / 20, block 5 / 7 / 14, chip 9 / 14', () => {
    expect(cardCheckboxGeometry('compact', TOUCH).visual).toEqual({ right: 17, size: 20 });
    expect(blockCheckboxGeometry({ width: 140, oneRow: false, hitSize: TOUCH, compact: false, titleLine: 16 })?.visual).toEqual({ right: 5, top: 7, size: 14 });
    expect(blockCheckboxGeometry({ width: 140, oneRow: false, hitSize: TOUCH, compact: true, titleLine: 16 })?.visual).toEqual({ right: 5, top: 6, size: 14 });
    expect(chipCheckboxGeometry(TOUCH).visual).toEqual({ right: 9, top: undefined, size: 14 });
  });
});

// r14-gp (E35, Robin N265 „ganz oben dezent im Eck, ganz klein … kaum Breite nehmend“): the dots' place and their visibility –
// since r14-gk (E41, N293) on the board's cards only
describe('corner dots on the board (r14-gp, E35)', () => {
  type Box = { top: number; right: number; width: number; height: number };
  /** The air between two boxes along the axis where they lie apart (negative: they overlap on both axes). */
  const air = (a: Box, b: Box) => Math.max(b.right - (a.right + a.width), a.right - (b.right + b.width), b.top - (a.top + a.height), a.top - (b.top + b.height));
  /** The text's box: from its right end over the host's whole height. */
  const text = (textRight: number, height: number): Box => ({ top: 0, right: textRight, width: 1000, height });
  /** A host's dots keep 2 px to its text and checkbox and lie inside its border. */
  function expectClear(r: Box, o: { height: number; border: number; textRight: number; check: Box | null }, tag: string) {
    expect(air(r, text(o.textRight, o.height)), `${tag}: air to the text`).toBeGreaterThanOrEqual(GRIP_DOTS_AIR);
    if (o.check) expect(air(r, o.check), `${tag}: air to the checkbox`).toBeGreaterThanOrEqual(GRIP_DOTS_AIR);
    expect(r.right, tag).toBeGreaterThanOrEqual(o.border);
    expect(r.top, tag).toBeGreaterThanOrEqual(o.border);
    expect(r.top + r.height, tag).toBeLessThanOrEqual(o.height - o.border);
  }

  it('the form before r14-ks: 2 × 2 dots of 2 px with 2 px between (6 × 6), 6 px inside the border, 2 px of air, 0.35 at the touch', () => {
    expect(GRIP_DOTS_SIZE).toBe(2 + 2 + 2);
    expect(GRIP_DOTS_INSET).toBe(6);
    expect(GRIP_DOTS_AIR).toBe(2);
    expect(GRIP_DOTS_TOUCH_OPACITY).toBe(0.35);
  });

  it('board card, compact and comfortable: top right, outer 7–13 px as before r14-ks, 4 px left of the circle, at every height', () => {
    for (const d of DENSITIES) {
      const least = DENSITY[d].cardMinHeight;
      expect(cardGripDots(least), d).toEqual({ top: 7, right: 7, width: 6, height: 6, corner: 'top' });
      for (let h = least; h <= 200; h++) {
        const r = cardGripDots(h)!;
        const circle = cardCheckboxRect(cardCheckboxGeometry(d, TOUCH), h);
        expectClear(r, { height: h, border: CARD_BORDER, textRight: CARD_BORDER + CARD_PAD_RIGHT + cardBodyReserve(), check: circle }, `${d}/${h}`);
        expect(circle.right - (r.right + r.width), `${d}/${h}`).toBe(4);
      }
    }
  });

  it('routine with points: one place on the card (top right), clear of `Repeat` in the circle’s column, the today row and its circle', () => {
    const shape = routineShape({ points: true, current: true, counts: true, goalTarget: 30 });
    for (const d of DENSITIES) {
      const h = cardHeight(1, false, d, routineExtraHeight(shape.rows, d));
      const r = cardGripDots(h)!;
      expect(r).toEqual({ top: 7, right: 7, width: 6, height: 6, corner: 'top' });
      const repeat = repeatPlace(shape, d);
      const column: Box = { top: repeat.top, right: repeat.right, width: repeat.width, height: h - repeat.top - repeat.bottom };
      expect(air(r, column), d).toBeGreaterThanOrEqual(GRIP_DOTS_AIR);
      // the points' row and the today row end their text at routineRowTextRight, the today circle stands in the same column
      expect(air(r, text(routineRowTextRight(), h)), d).toBeGreaterThanOrEqual(GRIP_DOTS_AIR);
    }
  });

  // r14-gk (E41): the one rule for any host, now that the board's card is its only user – top right beside the checkbox, else none;
  // never into the text's box. Sammelrunde Los 1.0.2-D (R14-GK-B1, L-78: without the bottom corner, which only a calendar block's
  // circle at its top right needed; the values of cardGripDots above are the same)
  it('the rule: top right beside the checkbox, else none – 2 px of air to text and checkbox', () => {
    const atTop: Box = { top: 7, right: 5, width: 14, height: 14 };
    // a circle at the top right: the corner would stand on it
    expect(gripDotsPlace({ height: 60, border: 1, inset: GRIP_DOTS_INSET, textRight: 43, check: atTop })).toBeNull();
    // no checkbox: top right, wherever the text leaves 2 px of air
    expect(gripDotsPlace({ height: 30, border: 1, inset: GRIP_DOTS_INSET, textRight: 43, check: null })).toEqual({ top: 7, right: 7, width: 6, height: 6, corner: 'top' });
    // a host too low for the dots, the text's box ending at 9 (7 + 6 + 2 > 9): none
    expect(gripDotsPlace({ height: 12, border: 1, inset: GRIP_DOTS_INSET, textRight: 43, check: null })).toBeNull();
    expect(gripDotsPlace({ height: 60, border: 1, inset: GRIP_DOTS_INSET, textRight: 9, check: null })).toBeNull();
  });

  it('visibility: mouse 0, over the element 1; touch 0.35 natively and in the mobile web; the phone’s operation draws none', () => {
    expect(gripDotsOpacity({ input: 'mouse', phone: false, hovered: false })).toBe(0);
    expect(gripDotsOpacity({ input: 'mouse', phone: false, hovered: true })).toBe(1);
    for (const input of ['touch', 'grip'] as const) for (const hovered of [false, true]) expect(gripDotsOpacity({ input, phone: false, hovered }), input).toBe(0.35);
    for (const input of ['mouse', 'touch', 'grip'] as const) for (const hovered of [false, true]) expect(gripDotsOpacity({ input, phone: true, hovered }), input).toBeNull();
    // the phone's operation by isPhoneLayout (E11): 390 × 844, 744 × 1133 and 844 × 390 are phones; 820 × 1180, 768 × 1024 and 1440 are not
    expect([isPhoneLayout(390, 844), isPhoneLayout(744, 1133), isPhoneLayout(844, 390)]).toEqual([true, true, true]);
    expect([isPhoneLayout(820, 1180), isPhoneLayout(768, 1024), isPhoneLayout(1440, 900)]).toEqual([false, false, false]);
  });
});

describe('cardCheckboxGeometry', () => {
  it('mouse: 20 px at the right, 17 px in (r12fs/fs7: 18 → 20), hit 26 px around it, no overhang', () => {
    const g = cardCheckboxGeometry('compact', CARD_CHECKBOX_HIT_MOUSE);
    expect(CARD_CHECKBOX_SIZE).toBe(20);
    expect(CARD_CHECKBOX_HIT_MOUSE).toBe(26);
    expect(g.visual).toEqual({ right: 17, size: 20 });
    expect(g.hit).toEqual({ right: 14, width: 26, height: 26 });
    expect(g.overhang).toBe(0);
  });

  it('the circle stands in the vertical middle of the card at every height (one line, several lines, with the meta line)', () => {
    for (const d of DENSITIES)
      for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH])
        for (const lines of [1, 2, 3, 4])
          for (const meta of [false, true]) {
            const h = cardHeight(lines, meta, d);
            const r = cardCheckboxRect(cardCheckboxGeometry(d, hitSize), h);
            expect(r.top + r.height / 2, `${d}/${hitSize}/${lines}/${meta}`).toBe(h / 2);
            expect(r.width).toBe(20);
          }
    // the compact one-line card (32 px): 6 px above and below the circle
    expect(cardCheckboxRect(cardCheckboxGeometry('compact', CARD_CHECKBOX_HIT_MOUSE), 32).top).toBe(6);
  });

  it('touch, comfortable: 44-px hit area, no overhang (the card is at least 44 px tall)', () => {
    const g = cardCheckboxGeometry('comfortable', TOUCH);
    expect(g.visual).toEqual({ right: 17, size: 20 });
    expect(g.hit).toEqual({ right: 5, width: 44, height: 44 });
    expect(g.overhang).toBe(0);
  });

  it('touch, compact (P04-B2): the 44-px area reaches out by half the card gap, like hitSlop (Plan §7.2), and no further', () => {
    const g = cardCheckboxGeometry('compact', TOUCH);
    expect(g.overhang).toBe(DENSITY.compact.cardGap / 2);
    expect(g.overhang).toBe(4);
    expect(g.hit).toEqual({ right: 5, width: 44, height: 44 });
    // a one-line card: 4 + 32 + 4 = 40 px (the area's height is clamped to it), the pitch of a stack of one-line cards – its
    // middle is the card's and the circle's
    const tall = DENSITY.compact.cardMinHeight + 2 * g.overhang;
    expect(tall).toBe(DENSITY.compact.cardMinHeight + DENSITY.compact.cardGap);
    expect(tall / 2 - g.overhang).toBe(cardCheckboxRect(g, DENSITY.compact.cardMinHeight).top + g.visual.size / 2);
    // two stacked cards meet in the middle of the gap: no press goes to the farther card; the cell padding above the first
    // card holds the overhang as well
    expect(2 * g.overhang).toBeLessThanOrEqual(DENSITY.compact.cardGap);
    expect(g.overhang).toBeLessThanOrEqual(CELL_PADDING);
  });

  it('one place in every input mode (r14-ks, L-78: before 46 px in beside the mobile web’s grip): the circle 17 px in, as natively and with the mouse', () => {
    for (const d of DENSITIES)
      for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH]) {
        const g = cardCheckboxGeometry(d, hitSize);
        expect(g.visual.right, `${d}/${hitSize}`).toBe(CARD_CHECKBOX_RIGHT);
        expect(g.visual.right).toBe(17);
      }
  });

  it('the visual always lies inside its hit area horizontally, the hit area never leaves the card on the right', () => {
    for (const d of DENSITIES) {
      for (const hitSize of [0, CARD_CHECKBOX_HIT_MOUSE, TOUCH, 60]) {
        const { visual: v, hit: h, overhang } = cardCheckboxGeometry(d, hitSize);
        const tag = `${d}/${hitSize}`;
        expect(h.width, tag).toBeGreaterThanOrEqual(v.size);
        expect(h.height, tag).toBeGreaterThanOrEqual(v.size);
        expect(h.right, tag).toBeGreaterThanOrEqual(0);
        // the overhang exists only where the card is lower than the area, at most half the card gap
        expect(overhang, tag).toBe(Math.min(DENSITY[d].cardGap / 2, Math.max(0, (Math.max(hitSize, v.size) - DENSITY[d].cardMinHeight) / 2)));
        expect(v.right, tag).toBeGreaterThanOrEqual(h.right);
        expect(v.right + v.size, tag).toBeLessThanOrEqual(h.right + h.width);
        // vertically both are centred on the card: the clamped area (card + 2 × overhang) still holds the circle
        expect(Math.min(h.height, DENSITY[d].cardMinHeight + 2 * overhang), tag).toBeGreaterThanOrEqual(v.size);
      }
    }
  });

  it('the circle lies inside the card at every density and height', () => {
    for (const d of DENSITIES)
      for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH])
        for (let h = 32; h <= 200; h++) {
          const circle = cardCheckboxRect(cardCheckboxGeometry(d, hitSize), h);
          const tag = `${d}/${hitSize}/${h}`;
          expect(circle.top, tag).toBeGreaterThanOrEqual(CARD_BORDER);
          expect(circle.top + circle.height, tag).toBeLessThanOrEqual(h - CARD_BORDER);
          expect(circle.right, tag).toBeGreaterThan(CARD_BORDER + CARD_PAD_RIGHT - 4);
        }
  });
});

describe('checkTickSize (the tick in the done fill)', () => {
  it('same parity as the circle, so the rest on both sides is a whole pixel: 20 → 14, 18 → 12, 14 → 10', () => {
    expect(checkTickSize(20)).toBe(14);
    expect(checkTickSize(18)).toBe(12);
    expect(checkTickSize(14)).toBe(10);
    for (let size = 10; size <= 40; size++) {
      const t = checkTickSize(size);
      expect(((size - t) / 2) % 1, `${size}`).toBe(0);
    }
  });

  it('about 70 % of the circle (0.65–0.72) for every size in use – larger than the old 62 %', () => {
    for (const size of [SMALL_CHECKBOX_SIZE, 18, CARD_CHECKBOX_SIZE]) {
      const share = checkTickSize(size) / size;
      expect(share, `${size}`).toBeGreaterThanOrEqual(0.65);
      expect(share, `${size}`).toBeLessThanOrEqual(0.72);
      expect(checkTickSize(size), `${size}`).toBeGreaterThan(Math.round(size * 0.62));
    }
  });
});

describe('title width (cardTextWidth, cardBodyReserve)', () => {
  it('the body ends the gap before the checkbox: reserve 32 px in every input mode (r14-ks: before 61 beside the 44-px grip)', () => {
    expect(cardBodyReserve()).toBe(32);
    expect(CARD_BORDER + CARD_PAD_RIGHT + cardBodyReserve()).toBe(CARD_CHECKBOX_RIGHT + CARD_CHECKBOX_SIZE + CHECKBOX_TEXT_GAP);
  });

  it('text width = slot minus border, paddings and reserve – the card body (CardView) has exactly this width', () => {
    expect(cardTextWidth(300)).toBe(243);
    for (const slot of [150, 222.5, 321, 480]) {
      expect(cardTextWidth(slot)).toBe(slot - 2 * CARD_BORDER - CARD_PAD_LEFT - CARD_PAD_RIGHT - cardBodyReserve());
      // the title's right edge (outer coordinates) lies the gap left of the checkbox
      const { visual } = cardCheckboxGeometry('compact', CARD_CHECKBOX_HIT_MOUSE);
      expect(CARD_BORDER + CARD_PAD_LEFT + cardTextWidth(slot)).toBe(slot - visual.right - visual.size - CHECKBOX_TEXT_GAP);
    }
  });

  it('the title runs up to the checkbox at the touch too: 29 px more than beside the old grip (the card of a 178-px column: 76 → 105)', () => {
    const slot = cellSlotWidth(178, 1);
    expect(cardTextWidth(slot)).toBe(105);
    expect(cardTextWidth(slot) - (slot - 2 * CARD_BORDER - CARD_PAD_LEFT - CARD_PAD_RIGHT - 61)).toBe(29);
  });

  it('textWrap at the new width: a title that filled one line before the checkbox now wraps – the board measures it so', () => {
    const slot = 300;
    const oldWidth = slot - 2 - 13 - 10 - 14; // before r12s/p04: 14-px reserve for tick and grip
    const title = 'x'.repeat(Math.floor(oldWidth / 7)); // fills the old width exactly
    expect(wrapLineCount(title, oldWidth, mono7)).toBe(1);
    expect(wrapLineCount(title, cardTextWidth(slot), mono7)).toBe(2);
    // a title that fits the new width stays on one line
    expect(wrapLineCount('x'.repeat(Math.floor(cardTextWidth(slot) / 7)), cardTextWidth(slot), mono7)).toBe(1);
  });
});

describe('cellSlotWidth (one formula for layout and measurement, core:K08)', () => {
  it('equals the slot width layoutCell lays out, with one and with two sub-columns', () => {
    for (const cellWidth of [180, 321, 467, 468, 700]) {
      for (const count of [1, 2, 5]) {
        const cell = layoutCell(Array.from({ length: count }, () => 44), cellWidth, 2, 8);
        expect(cellSlotWidth(cellWidth, cell.subColumns), `${cellWidth}/${count}`).toBe(cell.slotWidth);
      }
    }
    expect(cellSlotWidth(500, 1)).toBe(500 - 2 * CELL_PADDING);
    expect(cellSlotWidth(500, 2)).toBe((500 - 2 * CELL_PADDING - SUB_GAP) / 2);
  });
});

describe('blockCheckboxGeometry (calendar)', () => {
  /** The block title's line height (LINE.block in tokens.ts). */
  const LINE_BLOCK = 16;
  const block = (o: { width: number | undefined; oneRow: boolean; hitSize: number; compact?: boolean }) => blockCheckboxGeometry({ compact: false, titleLine: LINE_BLOCK, ...o });

  it('tall timed block: 14 px at the top right, mouse hit 22 px, touch 44 px inside the block', () => {
    const mouse = block({ width: 140, oneRow: false, hitSize: SMALL_CHECKBOX_HIT_MOUSE })!;
    expect(mouse.visual).toEqual({ right: 5, top: 7, size: SMALL_CHECKBOX_SIZE });
    expect(mouse.hit).toEqual({ right: 1, width: 22, top: 3, height: 22 });
    expect(mouse.interactive).toBe(true);
    const touch = block({ width: 140, oneRow: false, hitSize: TOUCH })!;
    expect(touch.hit).toEqual({ right: 0, width: 44, top: 0, height: 44 });
    expect(touch.visual.top! - touch.hit.top!).toBe(7);
    expect(touch.interactive).toBe(true);
  });

  it('r12fs/fs7: the circle in the middle of the first title line – normal 7, compact 6 (border + padding + half the rest)', () => {
    expect(blockCheckboxTop(false, LINE_BLOCK)).toBe(7);
    expect(blockCheckboxTop(true, LINE_BLOCK)).toBe(6);
    for (const compact of [false, true]) {
      const g = block({ width: 140, oneRow: false, hitSize: SMALL_CHECKBOX_HIT_MOUSE, compact })!;
      const lineMiddle = BLOCK_BORDER + (compact ? BLOCK_PAD_Y_COMPACT : BLOCK_PAD_Y) + LINE_BLOCK / 2;
      expect(g.visual.top! + g.visual.size / 2, `compact ${compact}`).toBe(lineMiddle);
      // a whole pixel: no half pixel for the browser to round
      expect(g.visual.top! % 1).toBe(0);
    }
  });

  it('the block’s middle stays its own target: where the 44-px touch area would reach over it, the checkbox only shows the state', () => {
    const touch = (width: number) => block({ width, oneRow: true, hitSize: TOUCH })!;
    expect(touch(88).interactive).toBe(true);
    expect(touch(87).interactive).toBe(false);
    // r14-ks (L-78): an iPad week column (≈ 130 px) in the mobile web toggles now – the 44-px grip beside it is gone
    expect(touch(130).interactive).toBe(true);
    // with a mouse every block that shows a checkbox can toggle it
    for (const width of [51, 60, 84, 140]) expect(block({ width, oneRow: true, hitSize: SMALL_CHECKBOX_HIT_MOUSE })!.interactive).toBe(true);
  });

  it('one-row block: centred vertically, hit area over the full height', () => {
    const g = block({ width: 140, oneRow: true, hitSize: SMALL_CHECKBOX_HIT_MOUSE })!;
    expect(g.visual.top).toBeUndefined();
    expect(g.hit.top).toBeUndefined();
    expect(g.hit.height).toBeUndefined();
  });

  it('one place in every input mode (r14-ks: no grip beside it): 5 px in, the hit area inside the block', () => {
    for (const hitSize of [SMALL_CHECKBOX_HIT_MOUSE, TOUCH]) {
      const g = block({ width: 160, oneRow: false, hitSize })!;
      expect(g.visual.right).toBe(5);
      expect(g.hit.right).toBeGreaterThanOrEqual(0);
    }
  });

  it('too narrow a block shows none: its title keeps at least 32 px beside the circle', () => {
    const at = (width: number | undefined) => block({ width, oneRow: true, hitSize: SMALL_CHECKBOX_HIT_MOUSE });
    expect(BLOCK_CHECKBOX_MIN_WIDTH).toBe(5 + SMALL_CHECKBOX_SIZE + BLOCK_CHECKBOX_MIN_ROOM);
    expect(at(BLOCK_CHECKBOX_MIN_WIDTH - 1)).toBeNull();
    expect(at(BLOCK_CHECKBOX_MIN_WIDTH)).not.toBeNull();
    expect(at(undefined)).not.toBeNull();
  });
});

describe('chipCheckboxGeometry (tray chip)', () => {
  it('a chip is at least twice its hit area wide: a tap in its middle selects it (r14-ks: no grip added at the touch)', () => {
    expect(chipMinWidth(SMALL_CHECKBOX_HIT_MOUSE)).toBe(44);
    expect(chipMinWidth(TOUCH)).toBe(88);
  });

  it('at the end of the chip, centred; the text keeps the gap before it', () => {
    const g = chipCheckboxGeometry(SMALL_CHECKBOX_HIT_MOUSE);
    expect(g.visual).toEqual({ right: 9, top: undefined, size: 14 });
    expect(g.hit).toEqual({ right: 5, width: 22, top: undefined, height: undefined });
    expect(g.interactive).toBe(true);
    expect(chipCheckboxGeometry(TOUCH).hit).toEqual({ right: 0, width: 44, top: undefined, height: undefined });
    // 1-px border + reserve = up to the checkbox plus the gap
    expect(1 + chipTextReserve()).toBe(g.visual.right + g.visual.size + CHECKBOX_TEXT_GAP);
  });
});

describe('checkboxClipMinWidth (P11-B3: the ring is never cut)', () => {
  it('the clip box holds the ring and the air left of it: 39 px in every input mode', () => {
    for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH]) {
      expect(checkboxClipMinWidth(cardCheckboxGeometry('compact', hitSize))).toBe(CARD_CHECKBOX_RIGHT + CARD_CHECKBOX_SIZE + CHECKBOX_CLIP_AIR);
      expect(checkboxClipMinWidth(cardCheckboxGeometry('compact', hitSize))).toBe(39);
    }
  });
  it('at every card width the ring lies inside the clip box (45 % of the card, at least the minimum)', () => {
    for (const d of DENSITIES)
      for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH]) {
        const g = cardCheckboxGeometry(d, hitSize);
        for (let card = 60; card <= 480; card++) {
          const clip = Math.max(0.45 * card, checkboxClipMinWidth(g));
          expect(g.visual.right + g.visual.size, `${d} hit=${hitSize} card ${card}`).toBeLessThanOrEqual(clip - CHECKBOX_CLIP_AIR);
        }
      }
  });
  it('a narrow card needs it: at 80 px 45 % are 36 px, the ring reaches 37 px in', () => {
    const g = cardCheckboxGeometry('comfortable', TOUCH);
    expect(0.45 * 80).toBe(36);
    expect(g.visual.right + g.visual.size).toBe(37);
    expect(checkboxClipMinWidth(g)).toBeGreaterThan(0.45 * 80);
  });
  it('r13-ab (P04-B6): a release on the box or within 20 px around it presses it, one beyond does not', () => {
    const box = { left: 100, top: 200, right: 122, bottom: 222 };
    expect(PRESS_RETENTION_PX).toBe(20);
    for (const [x, y] of [
      [111, 211],
      [100, 200],
      [80, 180],
      [142, 242],
    ] as const)
      expect(pressReleasedOn(box, x, y), `${x}/${y}`).toBe(true);
    // the drag of r12-p04:760: pressed in the middle, released 120 px below
    for (const [x, y] of [
      [111, 331],
      [79, 211],
      [143, 211],
      [111, 179],
      [111, 243],
    ] as const)
      expect(pressReleasedOn(box, x, y), `${x}/${y}`).toBe(false);
    expect(pressReleasedOn(box, 111, 251, 30)).toBe(true);
  });
  it('the title never reaches the ring: it ends CHECKBOX_TEXT_GAP before it at every width', () => {
    for (const hitSize of [CARD_CHECKBOX_HIT_MOUSE, TOUCH]) {
      const g = cardCheckboxGeometry('comfortable', hitSize);
      for (const card of [134, 152, 155, 192, 300]) {
        const titleRight = CARD_BORDER + CARD_PAD_LEFT + cardTextWidth(card);
        expect(card - g.visual.right - g.visual.size - titleRight).toBe(CHECKBOX_TEXT_GAP);
      }
    }
  });
});
