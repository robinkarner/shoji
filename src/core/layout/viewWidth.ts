// The width of a view beside its element panel (r14-gl1, Auftrag runde14-1.1-grundlagen G-E7, N367
//): one rule for the web and the app – the window less the safe sides and
// the panel's width in the flow. Natively the board took its width from its own onLayout before, one pass after the panel: the
// first layout ran with the old width in a box narrower by the panel (1564 − 384 at the iPad across) and the panel covered the right
// columns until the second. The measured width is a check now (measuredWidthWins): it counts only where it differs by more than a
// pixel from the rule (split view, Stage Manager), and that is worth a note in the device log (G-E13, Paket GL5).

/** A measured width that differs from the rule by more than this (px) counts instead of the rule. */
export const VIEW_WIDTH_TOLERANCE = 1;

/** The room of a view beside its panel: the window less the safe sides and the panel's width in the flow, never below 0. */
export function viewWidthBeside(windowWidth: number, insetLeft: number, insetRight: number, panelWidth: number): number {
  return Math.max(0, windowWidth - insetLeft - insetRight - panelWidth);
}

/**
 * The width a view lays out for: the rule, unless a measurement made for this very rule (`measured.rule === rule`) differs from it
 * by more than VIEW_WIDTH_TOLERANCE – then the measured width. A measurement of an earlier rule (the panel opened since) never
 * counts: its box was laid out for another panel.
 */
export function viewWidthOf(rule: number, measured: { rule: number; width: number } | null): number {
  if (!measured || measured.rule !== rule) return rule;
  return Math.abs(measured.width - rule) > VIEW_WIDTH_TOLERANCE ? measured.width : rule;
}

/** Whether a measured width differs from the rule enough to count (and to be noted). */
export function measuredWidthWins(rule: number, measured: number): boolean {
  return Math.abs(measured - rule) > VIEW_WIDTH_TOLERANCE;
}
