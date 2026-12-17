import { describe, expect, it } from 'vitest';

import { TOAST_CLEAR_EDGE, TOAST_CLEAR_GAP, toastClearOf } from '../../src/core/layout/toastClear';

// The iPad across of the Gebrauchsprobe (GP3, GP-19): 1180 × 820, the toast „Kartengröße geändert · Rückgängig“ 292 × 47 at 82 px
// above the window's foot (over the pinboard's toolbar), the head bar's foot at 60.
const VIEW = { width: 1180, height: 820 };
const TOAST = { width: 292, height: 47, bottom: 82 };
const MIN_TOP = 60;

describe('toastClearOf (GP3: the toast never covers the card just changed)', () => {
  it('stays where it is when the rectangle is clear of it', () => {
    expect(toastClearOf({ rect: { left: 200, top: 280, width: 240, height: 70 }, minTop: MIN_TOP }, VIEW, TOAST)).toEqual({ bottom: 82 });
    // across the toast's middle but above it
    expect(toastClearOf({ rect: { left: 500, top: 100, width: 240, height: 500 }, minTop: MIN_TOP }, VIEW, TOAST)).toEqual({ bottom: 82 });
  });

  it('the note pulled long down to the toolbar (GP-19): the toast stands beside it at its height, on the side nearer the middle', () => {
    const rect = { left: 590, top: 445, width: 242, height: 307 };
    const spot = toastClearOf({ rect, minTop: MIN_TOP }, VIEW, TOAST);
    expect(spot).toEqual({ bottom: 82, left: 590 - TOAST_CLEAR_GAP - 292 });
    // nothing of the note under it
    expect(spot.left! + TOAST.width).toBeLessThanOrEqual(rect.left - TOAST_CLEAR_GAP);
  });

  it('the side with room when the other is too narrow', () => {
    // a note at the window's left: only the right side
    const left = toastClearOf({ rect: { left: 300, top: 500, width: 260, height: 300 }, minTop: MIN_TOP }, VIEW, TOAST);
    expect(left).toEqual({ bottom: 82, left: 300 + 260 + TOAST_CLEAR_GAP });
    // a note at the window's right: only the left side
    const right = toastClearOf({ rect: { left: 700, top: 500, width: 460, height: 300 }, minTop: MIN_TOP }, VIEW, TOAST);
    expect(right).toEqual({ bottom: 82, left: 700 - TOAST_CLEAR_GAP - 292 });
    expect(right.left!).toBeGreaterThanOrEqual(TOAST_CLEAR_EDGE);
  });

  it('no room beside a wide card: above it, under the head bar', () => {
    const rect = { left: 100, top: 400, width: 980, height: 380 };
    expect(toastClearOf({ rect, minTop: MIN_TOP }, VIEW, TOAST)).toEqual({ bottom: VIEW.height - rect.top + TOAST_CLEAR_GAP });
  });

  it('a card that fills the window: the toast keeps its place (nothing better)', () => {
    expect(toastClearOf({ rect: { left: 0, top: 60, width: 1180, height: 760 }, minTop: MIN_TOP }, VIEW, TOAST)).toEqual({ bottom: 82 });
  });
});
