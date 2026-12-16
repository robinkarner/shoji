// r14-al1 (E48, E49): which column the sheet „Neu“ of the one „+“ offers first (core/layout/newSheet.ts).

import { describe, expect, it } from 'vitest';

import { newSheetColumn, topWholeSection } from '@/core/layout/newSheet';

describe('newSheetColumn', () => {
  const shown = ['arbeit', 'sport', 'freunde'];
  it('offers the preferred column (the phone’s topmost section, the board’s chosen card) where it is shown', () => {
    expect(newSheetColumn(shown, 'sport', 'freunde')).toBe('freunde');
  });
  it('else the one chosen last in the sheet, else the first shown', () => {
    expect(newSheetColumn(shown, 'sport')).toBe('sport');
    expect(newSheetColumn(shown)).toBe('arbeit');
  });
  it('never a hidden column (as createTarget): a preferred or last one that is not shown falls through', () => {
    expect(newSheetColumn(shown, 'versteckt', 'auch-versteckt')).toBe('arbeit');
    expect(newSheetColumn(shown, 'sport', 'versteckt')).toBe('sport');
    expect(newSheetColumn([], 'sport')).toBeUndefined();
  });
});

describe('topWholeSection', () => {
  const tops = [0, 300, 520, 700];
  const heights = [290, 210, 170, 400];
  it('the topmost section wholly in view', () => {
    expect(topWholeSection(tops, heights, 0, 844)).toBe(0);
    expect(topWholeSection(tops, heights, 120, 700)).toBe(1);
    expect(topWholeSection(tops, heights, 310, 600)).toBe(2);
  });
  it('a section taller than the view: the first one in view; none: -1', () => {
    expect(topWholeSection(tops, heights, 720, 200)).toBe(3);
    expect(topWholeSection([], [], 0, 800)).toBe(-1);
  });
});
