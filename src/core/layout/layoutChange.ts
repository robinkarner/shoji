// Where two board layouts start to differ (r12s/p07, Prüfung 1, P07-B7): the board's reading anchor corrects the scroll only
// when something changed above the top edge of the view. A single change below it – a card checked off, added or moved in a
// week further down – moves nothing above it: the content below the change closes up or makes room, as in a document (CSS
// scroll anchoring has the same effect). Before, the week at the top edge kept its fraction, so a card leaving that week pulled
// the content above it down by part of its height (measured: 8 px for a 32-px card; with the current-week rule 40 px).

import type { BoardLayout, Slot } from './boardLayout';

/**
 * Smallest content y (px from the top of the board) at which `next` differs from `prev` in what is drawn – a row's top or
 * height, a card's place or size; 0 when the columns themselves changed (width, left edges, KW column, rows): everything may
 * reflow. `Infinity` = the same geometry.
 */
export function layoutChangeTop(prev: BoardLayout, next: BoardLayout): number {
  if (prev.columnWidth !== next.columnWidth || prev.kwColumnWidth !== next.kwColumnWidth || !sameNumbers(prev.cellX, next.cellX)) return 0;
  if (prev.rows.length !== next.rows.length) return 0;
  for (let r = 0; r < next.rows.length; r++) {
    const a = prev.rows[r];
    const b = next.rows[r];
    if (a.week !== b.week || a.cells.length !== b.cells.length) return 0;
    if (a.top !== b.top) return Math.min(a.top, b.top);
    let first = Infinity;
    for (let c = 0; c < b.cells.length; c++) {
      if (a.cells[c].columnId !== b.cells[c].columnId) return a.top;
      first = Math.min(first, firstSlotChange(a.cells[c].slots, b.cells[c].slots));
    }
    if (first < Infinity) return a.top + first;
    // same cards, other height (the cell's footer): the change sits at the bottom of the row
    if (a.height !== b.height) return a.top + Math.min(a.height, b.height);
  }
  return Infinity;
}

/**
 * y within the row from which the slots of one cell differ: from the first slot that is not the same on, the smallest y of
 * all later slots of both lists (in two sub-columns a later slot may sit higher than an earlier one).
 */
function firstSlotChange(a: readonly Slot[], b: readonly Slot[]): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && sameSlot(a[i], b[i])) i++;
  if (i === a.length && i === b.length) return Infinity;
  let y = Infinity;
  for (let k = i; k < a.length; k++) y = Math.min(y, a[k].y);
  for (let k = i; k < b.length; k++) y = Math.min(y, b[k].y);
  return y;
}

/** A card's or row's vertical span in the board's content (px). */
export interface Span {
  top: number;
  height: number;
}

/**
 * The scroll after a relayout that keeps the chosen card in view (Runde 11: it keeps its spot on the screen – the eye lies there),
 * with one exception (Nachbesserung r14-sl1, R14-SL1-G4; G4 „Ruhe“, G2): a week that stood flush under the heads (`flushTop`: its
 * new top) stays flush where the chosen card stands wholly in view with it – opening the panel beside the board, or its new stage,
 * left a strip of the week before above it (18–20 px at 820) and the jump „zu heute“ in place of „WOCHE“. `viewH`: the visible
 * height under the column heads. The board passes `flushTop` only after a new column width (the panel, its stage, the window): a
 * change of the content at the same width keeps the card's spot.
 */
export function selectionAnchorTop(y: number, viewH: number, selOld: Span, selNew: Span, flushTop?: number): number {
  if (flushTop !== undefined && selNew.top >= flushTop - 0.5 && selNew.top + selNew.height <= flushTop + viewH + 0.5) return flushTop;
  return Math.max(0, y + selNew.top - selOld.top);
}

function sameSlot(a: Slot, b: Slot): boolean {
  return a.itemId === b.itemId && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
