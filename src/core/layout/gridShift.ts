// The calendar's grid steps aside for the details over it (r14-ka2, Auftrag runde14-1.0.2-teil-b Paket KA2 requirement 6, E16;
// ENTWURF Ansatz A R4 „liegt der gewählte Tag darunter, rückt das Raster um ganze Tage nach“). From 768 to 1327 px the details
// stand over the calendar (InspectorOverlay); when the selected item's day lies under the panel, the days move by WHOLE days until
// that day stands wholly beside it – the days moved out of sight lie behind the strip (a shadow at its edge shows them) or, with
// the details on the left (the device's choice), beyond the right edge: one rule for both sides (Auftrag „Was gleich bleibt“ 4).
// Never further than the day itself allows (the first day cannot move left of the strip, the last not right of the edge). The
// calendar moves the days by transform only (translateX = −shift · column width, a spring), no render per frame; closing the
// details takes the shift back.

export interface GridShiftInput {
  /** Index of the selected item's day among the shown days (−1: not shown, nothing selected). */
  dayIndex: number;
  dayCount: number;
  columnWidth: number;
  /** Left edge of the first day column in the view's coordinates (the bar's width and the strip before it). */
  gridLeft: number;
  /** Width of the view under the details (the calendar). */
  viewWidth: number;
  /** Width of the view's right edge the details overlay covers (0: none). */
  coverRight: number;
  /** Width of the view's left edge the details overlay covers (0: none). */
  coverLeft: number;
}

/** Tolerance for the panel's edge (sub-pixel widths). */
const EDGE_SLACK = 0.5;

/**
 * Whole days the grid moves: positive = to the left (the first days go behind the strip), negative = to the right (details on the
 * left), 0 = the day stands free. The fewest days that bring the day wholly beside the panel, at most what the day allows.
 */
export function gridShiftDays(input: GridShiftInput): number {
  const { dayIndex, dayCount, columnWidth, gridLeft, viewWidth, coverRight, coverLeft } = input;
  if (dayIndex < 0 || dayIndex >= dayCount || !(columnWidth > 0)) return 0;
  if (coverRight > 0) {
    const free = viewWidth - coverRight;
    const right = gridLeft + (dayIndex + 1) * columnWidth;
    if (right <= free + EDGE_SLACK) return 0;
    return Math.min(dayIndex, Math.ceil((right - free - EDGE_SLACK) / columnWidth));
  }
  if (coverLeft > 0) {
    const left = gridLeft + dayIndex * columnWidth;
    if (left >= coverLeft - EDGE_SLACK) return 0;
    return -Math.min(dayCount - 1 - dayIndex, Math.ceil((coverLeft - left - EDGE_SLACK) / columnWidth));
  }
  return 0;
}
