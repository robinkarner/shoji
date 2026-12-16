import { describe, expect, it } from 'vitest';

import { LIFT_NEVER, LIFT_NOW, LIFT_WAIT, liftTiming } from '@/core/physics/pendingLift';

describe('liftTiming (r13-zh1, ZH1-E2)', () => {
  it('lifts at once when nothing lands and the data stand', () => {
    expect(liftTiming(true, false, false, false)).toBe(LIFT_NOW);
    expect(liftTiming(true, false, false, true)).toBe(LIFT_NOW);
  });

  it('waits while the previous drag lands or springs back', () => {
    expect(liftTiming(false, false, false, false)).toBe(LIFT_WAIT);
    expect(liftTiming(false, false, true, true)).toBe(LIFT_WAIT);
  });

  it('waits after the landing until the drop is laid out', () => {
    expect(liftTiming(true, false, true, true)).toBe(LIFT_WAIT);
  });

  it('lifts once the new layout stands, even before the controller saw the commit end', () => {
    expect(liftTiming(true, false, true, false)).toBe(LIFT_NOW);
  });

  it('never lifts beside a drag that is lifted or moved (a second finger)', () => {
    expect(liftTiming(false, true, false, false)).toBe(LIFT_NEVER);
    expect(liftTiming(true, true, true, true)).toBe(LIFT_NEVER);
  });
});
