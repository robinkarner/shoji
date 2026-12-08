// Letting go of a lifted element at its own place (Paket r14-gf3, Auftrag runde14-1.0.1 Paket GF3 requirement 1, decision E1;
// Robin N215-3 „wenn man dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist auch komplett
// unerwünscht“): with the mouse a click, at the touch a cancel. The controllers that use the rule: the board, the phone and the
// calendar (their native order in tests/components/liftReleaseWeekEdge.test.tsx and holdGestureSites.test.tsx).
// Sammelrunde Los 1.0.2-A (R14-NA-B2): the travel is the farthest way from the press point over the gesture (farthestTravel).

import { describe, expect, it } from 'vitest';

import { HOLD_SLOP } from '../../src/core/physics/holdPress';
import { farthestTravel, liftReleaseOpensMenu, liftReleaseTaps, liftShowsWeekStrips } from '../../src/core/physics/liftRelease';

const SLOP = 10;

/** The travel of a gesture through these points (offsets from the press point), as the controllers track it. */
const travelOf = (points: readonly [number, number][]) => points.reduce((t, [dx, dy]) => farthestTravel(t, dx, dy), 0);

describe('liftReleaseTaps (r14-gf3, E1)', () => {
  it('the mouse: lifted from 4 px and let go in place within the slop – a click (D4)', () => {
    expect(liftReleaseTaps(true, true, 0, SLOP)).toBe(true);
    expect(liftReleaseTaps(true, true, travelOf([[4, 0], [6, -7]]), SLOP)).toBe(true);
  });

  it('the touch: lifted by the hold and let go in place without travel – no tap, a cancel (N215-3)', () => {
    expect(liftReleaseTaps(false, true, 0, SLOP)).toBe(false);
    expect(liftReleaseTaps(false, true, travelOf([[3, 2]]), SLOP)).toBe(false);
  });

  it('never a tap away from the element’s own place or beyond the slop, whatever the pointer', () => {
    for (const mouse of [true, false]) {
      expect(liftReleaseTaps(mouse, false, 0, SLOP)).toBe(false);
      expect(liftReleaseTaps(mouse, true, travelOf([[10, 0]]), SLOP)).toBe(false);
      expect(liftReleaseTaps(mouse, true, travelOf([[8, 8]]), SLOP)).toBe(false);
    }
  });

  it('R14-NA-B2: pulled 80 px away and exactly back is a drag – no click, whatever the release point', () => {
    const outAndBack = travelOf([[4, 0], [40, 0], [80, 0], [40, 0], [0, 0]]);
    expect(outAndBack).toBe(80);
    expect(liftReleaseTaps(true, true, outAndBack, SLOP)).toBe(false);
    // a slow click that wobbles a few pixels back and forth stays a click
    expect(liftReleaseTaps(true, true, travelOf([[4, 1], [-3, 2], [1, 0]]), SLOP)).toBe(true);
  });
});

describe('liftReleaseOpensMenu (r14-mt, E26)', () => {
  it('held at the touch and let go at its place without a move since the lift – the menu opens (HOLD_SLOP 10 included)', () => {
    expect(HOLD_SLOP).toBe(10);
    expect(liftReleaseOpensMenu(true, true, 0)).toBe(true);
    // a finger's tremor after the lift, up to HOLD_SLOP
    expect(liftReleaseOpensMenu(true, true, travelOf([[2, 1], [-3, 2], [6, 8]]))).toBe(true);
  });

  it('a move beyond HOLD_SLOP since the lift is a drag – no menu, also when the finger came back', () => {
    expect(liftReleaseOpensMenu(true, true, travelOf([[8, 8]]))).toBe(false);
    expect(liftReleaseOpensMenu(true, true, travelOf([[40, 0], [0, 0]]))).toBe(false);
    expect(liftReleaseOpensMenu(true, true, 10.01)).toBe(false);
  });

  it('never with the mouse or a stylus that lifted by moving, never away from its place', () => {
    expect(liftReleaseOpensMenu(false, true, 0)).toBe(false);
    expect(liftReleaseOpensMenu(true, false, 0)).toBe(false);
  });
});

describe('liftShowsWeekStrips (r14-hw, E38)', () => {
  it('a hold that has not moved beyond HOLD_SLOP shows no strips – exactly where its release opens the menu', () => {
    for (const travel of [0, 4, travelOf([[2, 1], [-3, 2], [6, 8]]), HOLD_SLOP]) {
      expect(liftShowsWeekStrips(travel, 0)).toBe(false);
      expect(liftReleaseOpensMenu(true, true, travel)).toBe(true);
    }
  });

  it('dragged beyond HOLD_SLOP from the lift point the strips stand, also when the finger came back', () => {
    for (const travel of [10.01, travelOf([[8, 8]]), travelOf([[40, 0], [0, 0]])]) {
      expect(liftShowsWeekStrips(travel, 0)).toBe(true);
      expect(liftReleaseOpensMenu(true, true, travel)).toBe(false);
    }
  });

  it('an edge that counts shows them at once – a push into the zone it lifted in arms after 8 px, before HOLD_SLOP', () => {
    expect(liftShowsWeekStrips(8, 1)).toBe(true);
    expect(liftShowsWeekStrips(0, -1)).toBe(true);
  });
});
