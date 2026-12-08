// r13-ms1 (MS1-E2): room above the read text when the anchor would need a scroll offset below 0 (the top of a pane), and its
// way out once the reader scrolled past it.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { anchorLift, liftScrolledPast } from '../../src/core/layout/readAnchor';

describe('anchorLift', () => {
  it('a target the scroll can reach: no room, the scroll goes there', () => {
    expect(anchorLift(50, 0)).toEqual({ lift: 0, scrollY: 50 });
    expect(anchorLift(0, 0)).toEqual({ lift: 0, scrollY: 0 });
  });

  it('below 0 (the toolbar pushed the text down at the top): the push becomes room above, the scroll stays at 0', () => {
    expect(anchorLift(-78, 0)).toEqual({ lift: 78, scrollY: 0 });
  });

  it('measured again with the room standing: it stays; a target above shrinks the room before the scroll moves', () => {
    expect(anchorLift(0, 78)).toEqual({ lift: 78, scrollY: 0 });
    expect(anchorLift(10, 78)).toEqual({ lift: 68, scrollY: 0 });
    expect(anchorLift(100, 78)).toEqual({ lift: 0, scrollY: 22 });
    expect(anchorLift(-5, 78)).toEqual({ lift: 83, scrollY: 0 });
  });

  it('the anchored line ends at its height: scroll − room change = target, both ≥ 0', () => {
    fc.assert(
      fc.property(fc.double({ min: -2000, max: 2000, noNaN: true }), fc.double({ min: 0, max: 500, noNaN: true }), (target, lift) => {
        const r = anchorLift(target, lift);
        expect(r.lift).toBeGreaterThanOrEqual(0);
        expect(r.scrollY).toBeGreaterThanOrEqual(0);
        expect(r.scrollY - (r.lift - lift)).toBeCloseTo(target, 6);
      }),
    );
  });
});

describe('liftScrolledPast', () => {
  it('the room still in view: it stays', () => {
    expect(liftScrolledPast(0, 78)).toBeUndefined();
    expect(liftScrolledPast(77, 78)).toBeUndefined();
  });

  it('scrolled past it: the room goes, the scroll takes it back (the text does not move)', () => {
    expect(liftScrolledPast(78, 78)).toBe(0);
    expect(liftScrolledPast(200, 78)).toBe(122);
  });

  it('no room: nothing to do', () => {
    expect(liftScrolledPast(300, 0)).toBeUndefined();
  });
});
