// The jump to a section of a scrolled page (core/layout/sectionJump; r14-gf17 „Spalten verwalten“ → `/settings?abschnitt=spalten`,
// Nacharbeit Abnahme Los 1.0.1): where a jump ends, and which scroll counts as the person's own (after it the page no longer jumps).
// The red case of the acceptance: a jump the content's end held short (1172 of then 1172), its own scroll event read only after the
// content grew by 28 px (end 1200) – not the person's.

import { describe, expect, it } from 'vitest';

import { jumpEnd, leavesJump } from '../../src/core/layout/sectionJump';

describe('jumpEnd', () => {
  it('the target, where the content reaches far enough', () => {
    expect(jumpEnd(1256, 4000, 1180)).toBe(1256);
  });

  it('the content end holds it short', () => {
    expect(jumpEnd(1350, 2352, 1180)).toBe(1172);
  });

  it('never below 0 (content shorter than the view)', () => {
    expect(jumpEnd(400, 600, 1180)).toBe(0);
  });

  it('unknown sizes: null', () => {
    expect(jumpEnd(1256, null, 1180)).toBeNull();
    expect(jumpEnd(1256, 4000, null)).toBeNull();
  });
});

describe('leavesJump', () => {
  const view = 1180;

  it('at the target: the jump’s own place', () => {
    expect(leavesJump({ offset: 1256, target: 1256, reached: 1256, contentHeight: 4000, viewHeight: view })).toBe(false);
    expect(leavesJump({ offset: 1256.6, target: 1256, reached: null, contentHeight: 4000, viewHeight: view })).toBe(false);
  });

  it('short of the target at the current end: the end holds it short', () => {
    expect(leavesJump({ offset: 1172, target: 1350, reached: null, contentHeight: 2352, viewHeight: view })).toBe(false);
  });

  it('the acceptance case: the jump reached 1172, its event comes after the content grew to an end of 1200 – still the jump’s', () => {
    const reached = jumpEnd(1350, 2352, view);
    expect(reached).toBe(1172);
    expect(leavesJump({ offset: 1172, target: 1350, reached, contentHeight: 2380, viewHeight: view })).toBe(false);
  });

  it('without the reached place the same event counted as the person’s (the old rule)', () => {
    expect(leavesJump({ offset: 1172, target: 1350, reached: null, contentHeight: 2380, viewHeight: view })).toBe(true);
  });

  it('the person scrolls up: leaves the jump', () => {
    expect(leavesJump({ offset: 900, target: 1256, reached: 1256, contentHeight: 4000, viewHeight: view })).toBe(true);
    expect(leavesJump({ offset: 1100, target: 1350, reached: 1172, contentHeight: 2380, viewHeight: view })).toBe(true);
  });

  it('the person scrolls down past the target: leaves the jump', () => {
    expect(leavesJump({ offset: 1400, target: 1256, reached: 1256, contentHeight: 4000, viewHeight: view })).toBe(true);
  });
});
