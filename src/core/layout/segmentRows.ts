// Rows of a stretched segmented control at the touch (P08-B8, Sammel-Nachbesserung Los B): every cell keeps its 44-px target
// (Plan §7.2, D7). When the cells do not fit beside each other – the details' day row has eight, the 320-px overlay leaves 288 px –
// the track wraps into as few rows as possible with the cells spread evenly over them. Pure, deterministic.
// r14-gf8 (Robin N218-1 „Sa 21 und So 22 landen über der Überschrift ZEIT“): the rows are laid out as rows of their own
// (`splitRows`), never by flex wrapping with percentage bases – natively Yoga resolved the percentage only in its second pass and
// put six cells in the first line, two outside the track. With a mouse a cell needs the room of its widest text (`cellMinWidth`),
// so a narrow width wraps there as well instead of cutting „1.11.“.

/**
 * Cells per row when `count` cells of at least `minCell` px share `width`: all in one row when they fit, else as few rows as
 * possible with the cells spread evenly over them (8 in 288 px → 4 + 4, not 6 + 2).
 */
export function rowCells(count: number, width: number, minCell: number): number {
  if (count <= 0) return 0;
  const fit = Math.max(1, Math.floor(width / minCell));
  if (fit >= count) return count;
  const rows = Math.ceil(count / fit);
  return Math.ceil(count / rows);
}

/**
 * The indices of `count` cells in rows of `perRow` (the last row the shorter one): 8 by 4 → [0–3] [4–7], 7 by 4 → [0–3] [4–6].
 * A `perRow` below 1 gives one row with every cell.
 */
export function splitRows(count: number, perRow: number): number[][] {
  if (count <= 0) return [];
  const step = perRow >= 1 ? Math.floor(perRow) : count;
  const rows: number[][] = [];
  for (let start = 0; start < count; start += step) rows.push(Array.from({ length: Math.min(step, count - start) }, (_, i) => start + i));
  return rows;
}

/**
 * The least width of a stretched cell: its widest text (`textWidths`, the semibold widths of its lines), the face's padding on
 * both sides and the cell's own room around the face (`cellPad`, both sides together), at least `minTarget` (44 at the touch).
 */
export function cellMinWidth(textWidths: readonly number[], facePad: number, cellPad: number, minTarget = 0): number {
  const text = textWidths.length ? Math.max(...textWidths) : 0;
  return Math.max(minTarget, Math.ceil(text + 2 * facePad + cellPad));
}
