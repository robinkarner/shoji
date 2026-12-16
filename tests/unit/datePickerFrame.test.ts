import { describe, expect, it } from 'vitest';

import {
  chipRows,
  contentWidth,
  DATE_BORDER,
  DATE_CELL_MOUSE,
  DATE_CELL_TOUCH,
  DATE_CHIP_GAP,
  DATE_CHIP_MOUSE,
  DATE_FIELD_GAP,
  DATE_FIELD_MOUSE,
  DATE_FIELD_TOUCH,
  DATE_KW_MIN,
  DATE_PICKER_WIDTH_MOUSE,
  DATE_PICKER_WIDTH_TOUCH,
  DATE_PREVIEW_GAP,
  DATE_PREVIEW_HEIGHT,
  DATE_PREVIEW_LINE,
  DATE_PREVIEW_LINES_MAX,
  DATE_QUICK_GAP,
  DATE_SHEET_INSET,
  DATE_TITLE_GAP,
  DATE_TITLE_ROW,
  datePickerFrame,
  datePickerGeometry,
  datePickerHeight,
} from '../../src/core/layout/datePickerFrame';
import { MENU_EDGE, MENU_GAP } from '../../src/core/layout/menuPlacement';

/** The grid's left edge measured from the window's outer edge. */
const gridInset = (g: { padX: number }) => DATE_BORDER + g.padX;
/** Room the 8 columns take. */
const gridWidth = (g: { kw: number; cell: number }) => g.kw + 7 * g.cell;

describe('datePickerGeometry (G26-E3, G26-E5)', () => {
  it('mouse: 280 px, eight 32-px columns, 11 px inside the border all round', () => {
    const g = datePickerGeometry(DATE_PICKER_WIDTH_MOUSE, false);
    expect(g).toMatchObject({ kw: DATE_CELL_MOUSE, cell: DATE_CELL_MOUSE, padX: 11, padY: 10, head: 32 });
    expect(gridWidth(g) + 2 * gridInset(g)).toBe(DATE_PICKER_WIDTH_MOUSE);
  });

  it('touch: 376 px, eight 44-px columns, 11 px inside the border', () => {
    const g = datePickerGeometry(DATE_PICKER_WIDTH_TOUCH, true);
    expect(g).toMatchObject({ kw: 44, cell: 44, padX: 11, head: 44 });
    expect(gridWidth(g) + 2 * gridInset(g)).toBe(DATE_PICKER_WIDTH_TOUCH);
  });

  it('sheet of a 390-px phone (374 px): inset 11, week column 44, cells 44', () => {
    const g = datePickerGeometry(390 - 2 * DATE_SHEET_INSET, true);
    expect(g).toMatchObject({ kw: 44, cell: 44 });
    expect(gridInset(g)).toBe(11);
  });

  it('375-px phone (359 px): first the inset shrinks to 4, then the week column to 43 – the cells stay 44', () => {
    const g = datePickerGeometry(375 - 2 * DATE_SHEET_INSET, true);
    expect(g.cell).toBe(DATE_CELL_TOUCH);
    expect(g.kw).toBe(43);
    expect(gridInset(g)).toBeGreaterThanOrEqual(4);
    expect(gridWidth(g) + 2 * gridInset(g)).toBeLessThanOrEqual(359);
  });

  it('360-px phone (344 px): the week column at its narrowest, 28 px; cells still 44', () => {
    const g = datePickerGeometry(360 - 2 * DATE_SHEET_INSET, true);
    expect(g).toMatchObject({ kw: DATE_KW_MIN, cell: DATE_CELL_TOUCH });
    expect(gridWidth(g) + 2 * gridInset(g)).toBeLessThanOrEqual(344);
  });

  it('below 360 px only the cells shrink, the grid still fits', () => {
    const g = datePickerGeometry(320 - 2 * DATE_SHEET_INSET, true);
    expect(g.kw).toBe(DATE_KW_MIN);
    expect(g.cell).toBeLessThan(DATE_CELL_TOUCH);
    expect(gridWidth(g) + 2 * gridInset(g)).toBeLessThanOrEqual(304);
  });

  it('every width from 300 to 400 px: the grid fits, the inset never under 4, cells 44 from 344 px on', () => {
    for (let w = 300; w <= 400; w++) {
      const g = datePickerGeometry(w, true);
      expect(gridWidth(g) + 2 * gridInset(g), `width ${w}`).toBeLessThanOrEqual(w);
      expect(gridInset(g), `width ${w}`).toBeGreaterThanOrEqual(4);
      expect(g.kw, `width ${w}`).toBeGreaterThanOrEqual(DATE_KW_MIN);
      if (w >= 344) expect(g.cell, `width ${w}`).toBe(DATE_CELL_TOUCH);
    }
  });
});

describe('datePickerHeight', () => {
  it('the same in every month (six rows): mouse 270, touch 354, the titled sheet 22 more', () => {
    expect(datePickerHeight(datePickerGeometry(280, false), false)).toBe(270);
    expect(datePickerHeight(datePickerGeometry(376, true), false)).toBe(354);
    expect(datePickerHeight(datePickerGeometry(374, true), true)).toBe(376);
  });
});

describe('datePickerFrame', () => {
  const desk = { width: 1440, height: 900 };
  const button = { x: 1150, y: 500, width: 140, height: 40 };

  it('docked from 768 px: left-aligned under its trigger, MENU_GAP below it', () => {
    const f = datePickerFrame({ anchor: button, viewport: desk, touch: false });
    expect(f).toMatchObject({ kind: 'docked', left: 1150, top: 544, width: 280, height: 270, side: 'below', titled: false });
    expect(f.top).toBe(button.y + button.height + MENU_GAP);
  });

  it('kept MENU_EDGE inside the window on the right', () => {
    const f = datePickerFrame({ anchor: { ...button, x: 1300 }, viewport: desk, touch: false });
    expect(f.left).toBe(1440 - 280 - MENU_EDGE);
  });

  it('the overlay at 820 px touch: 376 wide, held inside the window', () => {
    const f = datePickerFrame({ anchor: { x: 540, y: 600, width: 150, height: 44 }, viewport: { width: 820, height: 1180 }, touch: true });
    expect(f).toMatchObject({ kind: 'docked', width: 376, height: 354, side: 'below', top: 648 });
    expect(f.left).toBe(820 - 376 - MENU_EDGE);
  });

  it('no room below: above the trigger; room on neither side: as low as possible, never over the top', () => {
    const above = datePickerFrame({ anchor: { ...button, y: 700 }, viewport: desk, touch: false });
    expect(above).toMatchObject({ side: 'above', top: 700 - MENU_GAP - 270 });
    // r14-fo (E11): below 500 px high the phone's sheet – the lowest window with the docked frame is 500 px high
    const clamped = datePickerFrame({ anchor: { ...button, y: 200 }, viewport: { width: 1024, height: 500 }, touch: false });
    expect(clamped).toMatchObject({ side: 'clamped', top: 500 - 270 - MENU_EDGE });
  });

  it('exactly fitting below stays below (edge included)', () => {
    const y = 900 - MENU_EDGE - 270 - MENU_GAP - 40;
    expect(datePickerFrame({ anchor: { ...button, y }, viewport: desk, touch: false }).side).toBe('below');
    expect(datePickerFrame({ anchor: { ...button, y: y + 1 }, viewport: desk, touch: false }).side).toBe('above');
  });

  it('below 768 px a sheet: 8 px left, right and bottom, plus the safe area; with its heading', () => {
    const f = datePickerFrame({ anchor: button, viewport: { width: 390, height: 844 }, touch: true, safeBottom: 34 });
    expect(f).toMatchObject({ kind: 'sheet', left: 8, bottom: 8 + 34, width: 374, height: 376, titled: true });
    expect(f.top).toBeUndefined();
    expect(datePickerFrame({ viewport: { width: 767, height: 1000 }, touch: false }).kind).toBe('sheet');
  });

  it('content taller than the room (a small phone held sideways): cut to the room, it scrolls inside', () => {
    const sheet = datePickerFrame({ viewport: { width: 667, height: 375 }, touch: true });
    expect(sheet).toMatchObject({ kind: 'sheet', height: 375 - 2 * DATE_SHEET_INSET, scroll: true });
    expect(datePickerFrame({ viewport: { width: 390, height: 844 }, touch: true }).scroll).toBe(false);
    // r14-fo (E11): a window lower than 500 px is the phone's – the sheet, cut to its room (before: docked, cut to the window)
    const low = datePickerFrame({ anchor: { ...button, y: 100 }, viewport: { width: 1024, height: 250 }, touch: false });
    expect(low).toMatchObject({ kind: 'sheet', height: 250 - 2 * DATE_SHEET_INSET, scroll: true });
    // the iPhone across (844 × 390, home indicator 21): the sheet over the whole width, above the safe area
    expect(datePickerFrame({ anchor: button, viewport: { width: 844, height: 390 }, touch: true, safeBottom: 21 })).toMatchObject({ kind: 'sheet', left: 8, bottom: 8 + 21, width: 828 });
    // R14-FO-B1: with the notch's sides (47/47) the sheet stands between them, 8 px beyond each – the month cut to that width
    const across = datePickerFrame({ anchor: button, viewport: { width: 844, height: 390 }, touch: true, safeBottom: 21, safeSides: { left: 47, right: 47 } });
    expect(across).toMatchObject({ kind: 'sheet', left: 55, bottom: 29, width: 844 - 110 });
    expect(across.geometry).toEqual(datePickerFrame({ viewport: { width: 844 - 94, height: 390 }, touch: true }).geometry);
  });

  it('without a trigger: in the middle', () => {
    const f = datePickerFrame({ viewport: desk, touch: false });
    expect(f).toMatchObject({ kind: 'centred', left: (1440 - 280) / 2, top: (900 - 270) / 2 });
  });
});

describe('r13-g27: the text field, its preview and the quick choices above the month', () => {
  const mouse = datePickerGeometry(DATE_PICKER_WIDTH_MOUSE, false);
  const touchG = datePickerGeometry(DATE_PICKER_WIDTH_TOUCH, true);

  it('the field 40 px with the mouse, 44 at the touch; chip rows 28 px apart 4, at the touch 44 px touching', () => {
    expect(mouse).toMatchObject({ field: DATE_FIELD_MOUSE, chip: DATE_CHIP_MOUSE, chipRowGap: DATE_CHIP_GAP });
    expect(touchG).toMatchObject({ field: DATE_FIELD_TOUCH, chip: DATE_CELL_TOUCH, chipRowGap: 0 });
    expect(contentWidth(mouse)).toBe(256);
    expect(contentWidth(touchG)).toBe(352);
  });

  it('chipRows wraps greedily as flex-wrap does', () => {
    expect(chipRows([], 256)).toBe(0);
    expect(chipRows([100], 256)).toBe(1);
    expect(chipRows([126, 126], 256)).toBe(1); // 126 + 4 + 126 = 256: fits exactly
    expect(chipRows([126, 127], 256)).toBe(2);
    // the start's chips as measured at 1440 (Inter Medium 13 px): Heute · Morgen · Nächster Montag | In 1 Woche · In 2 Wochen
    expect(chipRows([55.1, 66, 125.4, 84.9, 95.3], 256)).toBe(2);
    expect(chipRows([60, 60, 120, 90, 90], 256, 6)).toBe(2); // 60 6 60 6 120 = 252 | 90 6 90
    expect(chipRows([300, 10], 256)).toBe(2); // too wide stands alone
  });

  it('the height: field, two preview lines kept free, the chips’ rows and the gap before the month', () => {
    // R13-G27-B2: the preview's room is one value – the estimate's and the line's own least height (DatePicker)
    expect(DATE_PREVIEW_HEIGHT).toBe(DATE_PREVIEW_LINES_MAX * DATE_PREVIEW_LINE);
    expect(DATE_PREVIEW_HEIGHT).toBe(36);
    const month = datePickerHeight(mouse, false);
    const top = DATE_FIELD_MOUSE + DATE_FIELD_GAP + DATE_PREVIEW_HEIGHT;
    expect(datePickerHeight(mouse, false, { field: true })).toBe(month + top + DATE_QUICK_GAP);
    const two = DATE_PREVIEW_GAP + 2 * DATE_CHIP_MOUSE + DATE_CHIP_GAP;
    expect(datePickerHeight(mouse, false, { field: true, quickWidths: [126, 127] })).toBe(month + top + two + DATE_QUICK_GAP);
    // the touch: two rows of 44-px buttons
    expect(datePickerHeight(touchG, false, { field: true, quickWidths: [200, 200] }) - datePickerHeight(touchG, false)).toBe(DATE_FIELD_TOUCH + DATE_FIELD_GAP + 2 * DATE_PREVIEW_LINE + DATE_PREVIEW_GAP + 2 * 44 + DATE_QUICK_GAP);
  });

  it('the month folded away (the phone while typing): only the heading, field, preview and chips', () => {
    const g = datePickerGeometry(374, true);
    const folded = datePickerHeight(g, true, { field: true, quickWidths: [200, 200], month: false });
    expect(folded).toBe(2 * DATE_BORDER + 2 * g.padY + DATE_TITLE_ROW + DATE_TITLE_GAP + DATE_FIELD_TOUCH + DATE_FIELD_GAP + 2 * DATE_PREVIEW_LINE + DATE_PREVIEW_GAP + 2 * 44);
    expect(folded).toBeLessThan(datePickerHeight(g, true) / 2 + 60);
  });

  it('below its trigger by the top, the room down to the edge; above it and clamped by the bottom edge', () => {
    const parts = { field: true, quickWidths: [125, 126] };
    const button = { x: 1150, y: 300, width: 140, height: 40 };
    const below = datePickerFrame({ anchor: button, viewport: { width: 1440, height: 900 }, touch: false, parts });
    expect(below).toMatchObject({ side: 'below', top: 344, room: 900 - 344 - MENU_EDGE });
    expect(below.bottom).toBeUndefined();
    const above = datePickerFrame({ anchor: { ...button, y: 700 }, viewport: { width: 1440, height: 900 }, touch: false, parts });
    expect(above).toMatchObject({ side: 'above', bottom: 900 - (700 - MENU_GAP), room: 700 - MENU_GAP - MENU_EDGE });
    expect(above.top).toBe(700 - MENU_GAP - above.height);
    const clamped = datePickerFrame({ anchor: { ...button, y: 200 }, viewport: { width: 1024, height: 500 }, touch: false, parts });
    expect(clamped).toMatchObject({ side: 'clamped', bottom: MENU_EDGE, room: 500 - 2 * MENU_EDGE });
  });

  it('the sheet rises over the on-screen keyboard (the larger of it and the safe area)', () => {
    const vp = { width: 390, height: 844 };
    const parts = { field: true, quickWidths: [200, 200], month: false };
    expect(datePickerFrame({ viewport: vp, touch: true, safeBottom: 34, keyboard: 0, parts })).toMatchObject({ bottom: 8 + 34, room: 844 - 8 - 34 - 8 });
    const up = datePickerFrame({ viewport: vp, touch: true, safeBottom: 34, keyboard: 336, parts });
    expect(up).toMatchObject({ kind: 'sheet', bottom: 8 + 336, room: 844 - 8 - 336 - 8, scroll: false });
    // the month unfolded over the keyboard does not fit: cut and scrolling
    expect(datePickerFrame({ viewport: vp, touch: true, keyboard: 336, parts: { field: true, quickWidths: [200, 200] } }).scroll).toBe(true);
  });
});
