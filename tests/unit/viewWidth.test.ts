// The width of a view beside its element panel (r14-gl1, G-E7): one rule for the web and the app, the measured width only as a check.

import { describe, expect, it } from 'vitest';

import { measuredWidthWins, VIEW_WIDTH_TOLERANCE, viewWidthBeside, viewWidthOf } from '@/core/layout/viewWidth';

describe('viewWidthBeside: the window less the safe sides and the panel', () => {
  it('the iPad across with the panel of 384 px: 796 – the width the board lays out for in the commit that opens the panel', () => {
    expect(viewWidthBeside(1180, 0, 0, 384)).toBe(796);
    expect(viewWidthBeside(1180, 0, 0, 0)).toBe(1180);
  });
  it('the safe sides count on both edges', () => {
    expect(viewWidthBeside(1180, 20, 24, 384)).toBe(752);
  });
  it('never below 0', () => {
    expect(viewWidthBeside(300, 10, 10, 400)).toBe(0);
  });
});

describe('viewWidthOf: the measured width counts only for its own rule and above the tolerance', () => {
  it('without a measurement the rule', () => {
    expect(viewWidthOf(796, null)).toBe(796);
  });
  it('a measurement within a pixel keeps the rule (rounding of the native layout)', () => {
    expect(viewWidthOf(796, { rule: 796, width: 796.5 })).toBe(796);
    expect(viewWidthOf(796, { rule: 796, width: 796 + VIEW_WIDTH_TOLERANCE })).toBe(796);
  });
  it('a measurement more than a pixel off for the same rule counts (split view, Stage Manager)', () => {
    expect(viewWidthOf(796, { rule: 796, width: 700 })).toBe(700);
  });
  it('a measurement of an earlier rule never counts: the panel opened since, its box was laid out for another panel', () => {
    expect(viewWidthOf(796, { rule: 1180, width: 1180 })).toBe(796);
    expect(viewWidthOf(1180, { rule: 796, width: 796 })).toBe(1180);
  });
});

describe('measuredWidthWins', () => {
  it('true only beyond the tolerance', () => {
    expect(measuredWidthWins(796, 797)).toBe(false);
    expect(measuredWidthWins(796, 797.5)).toBe(true);
    expect(measuredWidthWins(796, 794.9)).toBe(true);
  });
});
