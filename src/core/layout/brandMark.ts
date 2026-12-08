// The app's mark in the top bar (r14-ze, ME8; Robin N291 „natürlich auch das Logo ist noch alt“, N276 „das A aufgedruckt …
// Schaut am geilsten aus“): the small form of the icon's folded sheet (assets/marke/klein-32.svg: three pages, the bright band
// of the current week), flat – no tile, no fibre, no floor shadow. Art direction (.werkstatt/varianten-kopfzeile/ART-DIREKTION.md
// „Marke links“): in the 22 box a drawing 21 × 19 – three pages of 7 px, the folds upright on whole pixels, the fold offset 3 px,
// the band 4 px high and 6 px below a page's top edge; flush left and centred upright. Every corner stands on a whole pixel
// (2 px above the drawing, 1 px below: 0.5 px lower than the exact middle, which only half pixels could reach). In the dark a
// cut edge of 1 px runs along the top. Pure data – the colours are the tokens BRAND_MARK (src/ui/theme/tokens.ts), drawn by
// src/ui/app/Brand.tsx; tests/unit/brandMark.test.ts holds the measures, the contrasts and the tones against the icon.
// Überholt durch N291 (r14-ze): das Shoji-Gitter „Lichtband“ auf der Akzentfläche (r13-sn1, `MARK_FIELDS`).

/** Side of the mark's square box in the top bar (= BRAND_MARK_W in topbarFit). */
export const MARK_BOX = 22;
/** Width of one page of the folded sheet; three pages side by side. */
export const MARK_PAGE_W = 7;
export const MARK_PAGE_COUNT = 3;
/** How far a page's top edge falls from one fold to the next (the fallback of requirement 2 would be 2). */
export const MARK_FOLD = 3;
/** Height of a page (upright edge); the drawing is MARK_PAGE_H + MARK_FOLD high. */
export const MARK_PAGE_H = 16;
/** Room above the drawing in the box. */
export const MARK_TOP = 2;
/** The bright band: so far below a page's top edge, so high. */
export const MARK_BAND_TOP = 6;
export const MARK_BAND_H = 4;
/** The cut edge along the top (dark theme only). */
export const MARK_EDGE_H = 1;

/** One page: its upright edges at x0 and x1, its top edge from (x0, y0) to (x1, y1); lit = turned to the light. */
export interface MarkPage {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  lit: boolean;
}

/** Left to right: lit (rising), turned away (falling), lit (rising) – as in the icon. */
export const MARK_PAGES: readonly MarkPage[] = Array.from({ length: MARK_PAGE_COUNT }, (_, i) => {
  const rising = i % 2 === 0;
  return {
    x0: i * MARK_PAGE_W,
    x1: (i + 1) * MARK_PAGE_W,
    y0: MARK_TOP + (rising ? MARK_FOLD : 0),
    y1: MARK_TOP + (rising ? 0 : MARK_FOLD),
    lit: rising,
  };
});

/** The strip of one page from `from` to `from + h` below its top edge, as an SVG path. */
export function pageStrip(p: MarkPage, from: number, h: number): string {
  return `M${p.x0} ${p.y0 + from}L${p.x1} ${p.y1 + from}L${p.x1} ${p.y1 + from + h}L${p.x0} ${p.y0 + from + h}Z`;
}

/**
 * The same strip across all pages as one zigzag shape. One shape instead of three keeps the folds free of a seam: at a screen
 * factor of 1.25 a fold falls inside a device pixel, and two shapes meeting there would let the bar show through.
 */
export function sheetStrip(from: number, h: number): string {
  const top = MARK_PAGES.flatMap((p, i) => (i === 0 ? [[p.x0, p.y0 + from]] : []).concat([[p.x1, p.y1 + from]]));
  const bottom = [...top].reverse().map(([x, y]) => [x, y + h]);
  return [...top, ...bottom].map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join('') + 'Z';
}

/**
 * What the top bar draws, bottom to top: the whole sheet in the tone turned away, the lit pages over it (so a fold never shows
 * the bar), the band across all pages, and in the dark the cut edge.
 */
export const MARK_SHAPES = {
  sheet: sheetStrip(0, MARK_PAGE_H),
  lit: MARK_PAGES.filter((p) => p.lit).map((p) => pageStrip(p, 0, MARK_PAGE_H)),
  band: sheetStrip(MARK_BAND_TOP, MARK_BAND_H),
  edge: sheetStrip(0, MARK_EDGE_H),
} as const;

/** Every number in a path (to check that each corner stands on a whole pixel). */
export function pathNumbers(d: string): number[] {
  return (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
}
