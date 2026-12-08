// A tap beside the open details overlay, natively (Paket r14-gf13, Auftrag runde14-1.0.1 Paket GF13 requirements 2 and 3): a tap
// beside closes, an element that keeps the details open, a scroll, a pan, a zoom and the rest of the opening gesture do not. The
// rendered native views in tests/components/detailsTapBeside.test.tsx.

import { describe, expect, it } from 'vitest';

import { TAP_BESIDE_SLOP, type TapBeside, tapBesideCloses, tapBesideMove, tapBesideStart } from '../../src/core/physics/tapBeside';

const at = (x: number, y: number, fingers = 1) => ({ x, y, fingers });

/** One touch from its start through its moves to its end: does it close the overlay? */
function closes(start: { x: number; y: number; fingers: number }, moves: { x: number; y: number; fingers: number }[], end: { x: number; y: number; fingers: number }, kept = false, armed = true): boolean {
  let s: TapBeside = tapBesideStart(start, kept, armed);
  for (const m of moves) s = tapBesideMove(s, m);
  return tapBesideCloses(s, end);
}

describe('tapBeside (r14-gf13)', () => {
  it('a tap beside the panel closes it, also with a wobble within the slop', () => {
    expect(closes(at(100, 200), [], at(100, 200))).toBe(true);
    expect(closes(at(100, 200), [at(104, 203), at(106, 206)], at(106, 207))).toBe(true);
    expect(closes(at(100, 200), [], at(100 + TAP_BESIDE_SLOP, 200))).toBe(true);
  });

  it('a touch on an element that keeps the details open (panel, card, „+“, head, island, list row) never closes', () => {
    expect(closes(at(100, 200), [], at(100, 200), true)).toBe(false);
    expect(tapBesideStart(at(100, 200), true, true)).toBeNull();
  });

  it('a scroll, a pan or a drag beside keeps the details open – also when the finger comes back to where it went down', () => {
    expect(closes(at(100, 200), [at(100, 190), at(100, 150)], at(100, 120))).toBe(false);
    expect(closes(at(100, 200), [at(100, 150)], at(100, 200))).toBe(false);
    expect(closes(at(100, 200), [], at(100, 200 + TAP_BESIDE_SLOP + 1))).toBe(false);
  });

  it('a zoom (a second finger) keeps the details open', () => {
    expect(tapBesideStart(at(100, 200, 2), false, true)).toBeNull();
    expect(closes(at(100, 200), [at(101, 200, 2)], at(101, 200))).toBe(false);
  });

  it('the rest of the opening gesture (not yet armed) does not close', () => {
    expect(closes(at(100, 200), [], at(100, 200), false, false)).toBe(false);
  });

  it('a touch taken by a native gesture (touchCancel: no state) never closes', () => {
    expect(tapBesideCloses(null, at(100, 200))).toBe(false);
    expect(tapBesideMove(null, at(100, 200))).toBeNull();
  });
});
