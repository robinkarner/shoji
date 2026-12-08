// r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW requirements 2 to 4, E24, E25): the sheet „Verschieben nach“ – its widths (two
// columns 682 ± 8 with a mouse, one column 402 ± 8), its start form, the five weeks of its bar and their paging, where it stands at
// an element (under, over, beside – never on it; two columns only where they fit whole) and how it follows its content.

import { describe, expect, it } from 'vitest';

import { bottomSheetHeight, followMoveSheet, moveSheetBounds, moveSheetColumnWidth, moveSheetStartForm, moveSheetWidth, placeMoveSheet, toastBesideSheet, weekBarFollow, weekBarPage, weekBarStart, weekBarWeeks } from '@/core/layout/moveSheet';

const VIEW = { width: 1440, height: 900 };

describe('moveSheet: forms and widths (E25)', () => {
  it('two columns 682 with a mouse, one column 402, the bottom sheet the window', () => {
    expect(moveSheetWidth('two')).toBe(682);
    expect(moveSheetWidth('one')).toBe(402);
    expect(moveSheetWidth('bottom', 390)).toBe(390);
    expect(moveSheetColumnWidth('two')).toBe(312);
    expect(moveSheetColumnWidth('one')).toBe(368);
    expect(moveSheetColumnWidth('bottom', 390)).toBe(358);
  });

  it('starts from below in the phone`s operation, in one column at the touch, in two with a mouse', () => {
    expect(moveSheetStartForm(true, true)).toBe('bottom');
    expect(moveSheetStartForm(true, false)).toBe('bottom');
    expect(moveSheetStartForm(false, true)).toBe('one');
    expect(moveSheetStartForm(false, false)).toBe('two');
  });
});

describe('moveSheet: the week bar (five weeks, ‹ › by five)', () => {
  it('the item`s week in the middle, across the turn of the year', () => {
    expect(weekBarStart('2026-W47')).toBe('2026-W45');
    expect(weekBarWeeks('2026-W45')).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49']);
    expect(weekBarWeeks(weekBarStart('2026-W53'))).toEqual(['2026-W51', '2026-W52', '2026-W53', '2027-W01', '2027-W02']);
  });

  it('‹ and › page by five weeks', () => {
    expect(weekBarPage('2026-W45', 1)).toBe('2026-W50');
    expect(weekBarPage('2026-W45', -1)).toBe('2026-W40');
  });

  it('a pick inside the bar keeps it; a week outside it (Andere …, Strg+Z) stands in its middle again', () => {
    expect(weekBarFollow('2026-W45', '2026-W48')).toBe('2026-W45');
    expect(weekBarFollow('2026-W45', '2026-W45')).toBe('2026-W45');
    expect(weekBarFollow('2026-W45', '2026-W49')).toBe('2026-W45');
    expect(weekBarFollow('2026-W45', '2026-W50')).toBe('2026-W48');
    expect(weekBarFollow('2026-W50', '2026-W47')).toBe('2026-W45');
  });
});

describe('moveSheet: place (E24)', () => {
  const room = { top: 57, free: 900 };
  const two = { width: 682, height: 560 };
  const one = { width: 402, height: 1000 };

  it('under the element where it fits whole – two columns', () => {
    const s = placeMoveSheet({ element: { x: 100, y: 120, width: 200, height: 40 }, room }, two, VIEW);
    expect(s).toMatchObject({ side: 'below', top: 164, whole: true, height: 560 });
  });

  // Sammelrunde Los 1.0.2-C (R14-MW-G4): the board's mock-up – the sheet at the card's left edge (x 113), not at the window's (x 8)
  it('under or over the element: at its left edge where it fits whole there, else its right edge flush with the element`s', () => {
    expect(placeMoveSheet({ element: { x: 113, y: 120, width: 200, height: 40 }, room }, two, VIEW)).toMatchObject({ side: 'below', left: 113 });
    expect(placeMoveSheet({ element: { x: 74, y: 120, width: 180, height: 40 }, room }, one, { width: 820, height: 1180 })).toMatchObject({ side: 'below', left: 74 });
    // too far right for the left edge: flush with the element's right edge, as the menus
    const right = { x: 1100, y: 120, width: 200, height: 40 };
    expect(placeMoveSheet({ element: right, room }, two, VIEW)).toMatchObject({ side: 'below', left: 1300 - 682 });
    // beside the element the place stays the menu's
    const card = { x: 1007, y: 426, width: 219, height: 102 };
    expect(placeMoveSheet({ element: card, room }, two, VIEW).left + two.width).toBeLessThanOrEqual(card.x);
  });

  it('neither under nor over: beside the element on the side with more room, never on it (the mock-up at 1440: left of the card)', () => {
    const card = { x: 1007, y: 426, width: 219, height: 102 };
    const s = placeMoveSheet({ element: card, room }, two, VIEW);
    expect(s.side).toBe('left');
    expect(s.whole).toBe(true);
    expect(s.left + two.width).toBeLessThanOrEqual(card.x);
    // centred on the card, inside the room under the head bar
    expect(s.top).toBeGreaterThanOrEqual(room.top);
    expect(s.top + s.height).toBeLessThanOrEqual(VIEW.height);
  });

  it('two columns that fit nowhere whole are no place – the host takes one column, cut to the room beside the element', () => {
    const card = { x: 600, y: 300, width: 240, height: 300 };
    const narrow = { width: 900, height: 900 };
    expect(placeMoveSheet({ element: card, room }, { width: 682, height: 560 }, narrow).whole).toBe(false);
    const s = placeMoveSheet({ element: card, room }, one, narrow);
    expect(s.whole).toBe(false);
    expect(s.height).toBeLessThan(one.height);
    // beside it: no overlap with the card
    expect(s.left + one.width <= card.x || s.left >= card.x + card.width).toBe(true);
  });

  // Sammelrunde Los 1.0.2-C (R14-MW-G3): the toast after a pick never on the sheet
  it('the toast beside the sheet: its default place where that is clear, above the sheet where it covers it, else under it', () => {
    const toast = { width: 358, height: 44, bottom: 24 };
    // the phone: the sheet from below up to y 420 – the toast 8 px over its top edge
    const phone = { width: 390, height: 844 };
    expect(toastBesideSheet({ left: 0, top: 420, width: 390, height: 424 }, phone, toast, 57)).toBe(844 - 420 + 8);
    // a mouse: a sheet high on the page leaves the toast in its place
    expect(toastBesideSheet({ left: 113, top: 164, width: 682, height: 560 }, VIEW, { ...toast, width: 520 }, 57)).toBe(24);
    // a sheet down to the window's foot (the profile „voll“): above it
    expect(toastBesideSheet({ left: 113, top: 300, width: 682, height: 592 }, VIEW, { ...toast, width: 520 }, 57)).toBe(900 - 300 + 8);
    // a sheet beside the toast's band leaves it alone
    expect(toastBesideSheet({ left: 1000, top: 300, width: 402, height: 592 }, VIEW, { ...toast, width: 520 }, 57)).toBe(24);
    // no room above (a sheet from the head bar to the foot): in its place
    expect(toastBesideSheet({ left: 113, top: 65, width: 682, height: 827 }, VIEW, { ...toast, width: 520 }, 57)).toBe(24);
  });

  it('the room: under the head bar and above the keyboard', () => {
    expect(moveSheetBounds({ element: { x: 0, y: 0, width: 1, height: 1 }, room }, 900, { top: 0, bottom: 0 })).toEqual({ lo: 65, hi: 892 });
    expect(moveSheetBounds({ point: { x: 0, y: 0 } }, 900, { top: 20, bottom: 10 }, 300)).toEqual({ lo: 28, hi: 592 });
  });

  it('follows its content: under the element its top stays, over it its bottom (cut where its side ends); beside it moves in the room', () => {
    const bounds = { lo: 65, hi: 892 };
    expect(followMoveSheet({ top: 164, height: 560, side: 'below' }, 600, bounds)).toEqual({ top: 164, height: 600 });
    expect(followMoveSheet({ top: 164, height: 560, side: 'below' }, 900, bounds)).toEqual({ top: 164, height: 728 });
    expect(followMoveSheet({ top: 100, height: 300, side: 'above' }, 340, bounds)).toEqual({ top: 65, height: 335 });
    expect(followMoveSheet({ top: 200, height: 300, side: 'above' }, 250, bounds)).toEqual({ top: 250, height: 250 });
    expect(followMoveSheet({ top: 400, height: 300, side: 'left' }, 900, bounds)).toEqual({ top: 65, height: 827 });
  });

  it('the keyboard leaves less than 160 px under the element: the sheet moves up as far as that, cut, its content scrolls', () => {
    // the keyboard's top at 600: under a card at 520 only 72 px were left
    expect(followMoveSheet({ top: 520, height: 300, side: 'below' }, 300, { lo: 65, hi: 592 })).toEqual({ top: 432, height: 160 });
  });

  it('the phone`s sheet: as tall as its content, at most up to the head bar', () => {
    expect(bottomSheetHeight(500.4, 844, 56)).toBe(501);
    expect(bottomSheetHeight(1200, 844, 56)).toBe(788);
  });
});
