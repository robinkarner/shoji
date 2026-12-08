// The rest height of a board card (r13-kh1, KH1-E2 to KH1-E4; Robin N162 V528: „wenn ich einen großen Bildschirm habe, wäre es
// vielleicht zu überlegen, … an eine gewisse Höhe Standardhöhe festzulegen, weil es ja dann schon sehr flach aussieht“). In a large
// layout – the density „kompakt“ with a fine pointer in a window of at least 1024 px – every card of a cell without compartment
// frames is at least as tall as a card with one title line and its meta line (R1 = cardHeight(1, true, 'compact'), 48 px), so the
// cards of a week stand in few, calm heights. Small layouts (touch – also with the density „kompakt“ chosen in the settings – and
// windows below 1024 px: Robin's „sehr kompakte Layouts“) and every cell with frames (a compartment's with its „Allgemein“, a
// project's stages, „Heute“ in today's week: „in ein Fach lege … kann es wieder angebracht sein“) keep the heights of before.
// One rule, in the cell layout (core/layout/cellColumns layoutCell, a worklet): the layout raises each place of a plain cell to
// the rest height, so the rest layout, the drag's gap and landing place, the holds and the keyboard lift follow it without a second
// copy. A card's own height (density cardHeight: title lines, meta line, extra rows) stays the natural one – the models carry it,
// and the lift reads it there (liftHeight), never the shown height: cardHeightOtherMeta read back from a raised 48 px would count a
// card without meta line as two title lines. A raised card without extra rows shows title and meta line in its vertical middle
// (CardView `centred`, KH1-E3); the board publishes that per card (shownTitles.ts, card faces).
// Pure TypeScript, worklets where the drag reads them.

import { BREAKPOINT_DESKTOP } from './breakpoints';
import { cardHeight, type Density } from './density';
import type { RowModel } from './relayoutWorklet';

/**
 * The rest height of a layout, 0 = none: the density „kompakt“ with a fine pointer in a window of at least 1024 px (KH1-E2),
 * computed from the density (KH1-E4: R1, chosen by the rule over R2 = the middle to the least height – r1 to r3 in the package's
 * evidence), never a fixed number.
 */
export function restHeight(o: { density: Density; finePointer: boolean; windowWidth: number }): number {
  if (o.density !== 'compact' || !o.finePointer || o.windowWidth < BREAKPOINT_DESKTOP) return 0;
  return cardHeight(1, true, o.density);
}

/** The height a place of a plain cell shows: the card's own height, at least the rest height (0 = none). */
export function shownHeight(natural: number, rest: number): number {
  'worklet';
  return natural < rest ? rest : natural;
}

/** Is a card of a plain cell taller than its content (KH1-E3: its title and meta line then stand in its middle)? */
export function isRaised(natural: number, rest: number): boolean {
  'worklet';
  return natural < rest;
}

/**
 * The lifted card's own height at the lift: its model's height (the natural one, as the board measured it) at `index` of the cell
 * in row `rowIndex`, column `columnIndex` of the models at the lift; `shown` (the slot's height) where the models have no such card.
 * The lift computes the landing heights from it (landHeight, cardHeightOtherMeta) – the layout raises the gap again in a plain cell.
 */
export function liftHeight(models: readonly RowModel[], rowIndex: number, columnIndex: number, index: number, shown: number): number {
  'worklet';
  if (rowIndex < 0 || rowIndex >= models.length) return shown;
  const cells = models[rowIndex].cells;
  if (columnIndex < 0 || columnIndex >= cells.length) return shown;
  const hs = cells[columnIndex].heights;
  return index >= 0 && index < hs.length ? hs[index] : shown;
}
