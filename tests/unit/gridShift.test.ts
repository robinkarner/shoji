import { describe, expect, it } from 'vitest';

import { type GridShiftInput, gridShiftDays } from '@/core/layout/gridShift';
import { PANEL_STAGE_WIDTHS } from '@/core/layout/panelWidth';

// r14-ka2 (requirement 6, E16): the details over the calendar (768–1327 px) – a selected day under the panel moves the grid by
// whole days until it stands beside it; one rule for both sides
const STRIP = 44;
/** r14-sl1 (E17): the details over the calendar at 1180 and 820 – the narrow stage, 384 px (überholt: 320, inspectorWidthFor). */
const DETAILS = PANEL_STAGE_WIDTHS.compact.narrow;

/** iPad across 1180 × 820 with the bar (248) and the strip, week: the details cover the right 384 px. */
function ipadAcross(dayIndex: number, extra: Partial<GridShiftInput> = {}): GridShiftInput {
  const gridLeft = 248 + STRIP;
  const columnWidth = (1180 - gridLeft - 1) / 7;
  return { dayIndex, dayCount: 7, columnWidth, gridLeft, viewWidth: 1180, coverRight: DETAILS, coverLeft: 0, ...extra };
}

describe('gridShiftDays – whole days beside the details', () => {
  it('a day left of the panel stays; Friday at the iPad across moves the grid until it stands wholly beside the panel', () => {
    expect(gridShiftDays(ipadAcross(0))).toBe(0);
    // r14-sl1 (L-78): beside the 384-px details Wednesday is the last day that stays (with 320 it was Thursday)
    expect(gridShiftDays(ipadAcross(2))).toBe(0);
    expect(gridShiftDays(ipadAcross(3))).toBe(1);
    const shift = gridShiftDays(ipadAcross(4));
    expect(shift).toBeGreaterThan(0);
    const g = ipadAcross(4);
    const right = g.gridLeft + (4 + 1 - shift) * g.columnWidth;
    expect(right).toBeLessThanOrEqual(g.viewWidth - g.coverRight + 0.5);
    // one day less would leave it under the panel: the fewest whole days
    expect(g.gridLeft + (4 + 1 - (shift - 1)) * g.columnWidth).toBeGreaterThan(g.viewWidth - g.coverRight + 0.5);
  });

  it('iPad upright 820 × 1180 with the drawer (no bar), week: Wednesday stays, Thursday moves one day (the panel is 384 since r14-sl1; with 320 Thursday stayed)', () => {
    const gridLeft = STRIP;
    const columnWidth = (820 - gridLeft - 1) / 7;
    const at = (dayIndex: number) => gridShiftDays({ dayIndex, dayCount: 7, columnWidth, gridLeft, viewWidth: 820, coverRight: DETAILS, coverLeft: 0 });
    expect(at(2)).toBe(0);
    expect(at(3)).toBe(1);
    expect(at(4)).toBe(2);
    expect(at(6)).toBe(4);
  });

  it('never further than the day allows; no overlay, no day or no width – no shift', () => {
    expect(gridShiftDays({ dayIndex: 0, dayCount: 1, columnWidth: 700, gridLeft: 44, viewWidth: 800, coverRight: 320, coverLeft: 0 })).toBe(0);
    expect(gridShiftDays({ dayIndex: 1, dayCount: 3, columnWidth: 250, gridLeft: 44, viewWidth: 800, coverRight: 700, coverLeft: 0 })).toBe(1);
    expect(gridShiftDays(ipadAcross(6, { coverRight: 0 }))).toBe(0);
    expect(gridShiftDays(ipadAcross(-1))).toBe(0);
    expect(gridShiftDays(ipadAcross(7))).toBe(0);
    expect(gridShiftDays(ipadAcross(3, { columnWidth: 0 }))).toBe(0);
  });

  it('details on the left: the mirror – the grid moves right, Monday under the panel stands beside it', () => {
    const gridLeft = 44;
    const columnWidth = (820 - gridLeft - 1) / 7;
    const shift = gridShiftDays({ dayIndex: 0, dayCount: 7, columnWidth, gridLeft, viewWidth: 820, coverRight: 0, coverLeft: 320 });
    expect(shift).toBeLessThan(0);
    expect(gridLeft + (0 - shift) * columnWidth).toBeGreaterThanOrEqual(320 - 0.5);
    expect(gridShiftDays({ dayIndex: 6, dayCount: 7, columnWidth, gridLeft, viewWidth: 820, coverRight: 0, coverLeft: 320 })).toBe(0);
    // at most to the last day
    expect(gridShiftDays({ dayIndex: 5, dayCount: 7, columnWidth: 100, gridLeft: 0, viewWidth: 700, coverRight: 0, coverLeft: 690 })).toBe(-1);
  });
});
