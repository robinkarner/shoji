// P08-B8 (Sammel-Nachbesserung Los B): the details' day row at the touch wraps into balanced rows instead of being cut.

import { describe, expect, it } from 'vitest';

import { cellMinWidth, rowCells, splitRows } from '../../src/core/layout/segmentRows';

describe('rowCells', () => {
  it('all in one row while they fit at the least cell width', () => {
    expect(rowCells(8, 8 * 44, 44)).toBe(8);
    expect(rowCells(3, 400, 44)).toBe(3);
  });
  it('the day row in the 320-px overlay (288 px for 8 cells of 44): two rows of four, not six and two', () => {
    expect(rowCells(8, 288, 44)).toBe(4);
  });
  it('more rows when two do not hold them; one cell per row at the least', () => {
    // two fit in 130 px: four rows of two
    expect(rowCells(8, 130, 44)).toBe(2);
    // seven fit in 320 px: two rows of four (not seven and one)
    expect(rowCells(8, 320, 44)).toBe(4);
    expect(rowCells(8, 40, 44)).toBe(1);
    expect(rowCells(0, 100, 44)).toBe(0);
  });
  // r14-gf8 (Robin N218-1): the repeat editor's seven weekdays at the touch – one row on the phone, four and three in the panel
  it('the seven weekdays: one row at 358 px, four and three at 288 px (never six and one)', () => {
    // 44-px targets with a 4-px gap: the row's width + gap over the cell + gap
    expect(rowCells(7, 358 + 4, 44 + 4)).toBe(7);
    expect(rowCells(7, 288 + 4, 44 + 4)).toBe(4);
  });
});

// r14-gf8: the rows are Views of their own – the indices per row, the last row the shorter one
describe('splitRows', () => {
  it('splits the cells into rows of perRow, the last one shorter', () => {
    expect(splitRows(8, 4)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ]);
    expect(splitRows(7, 4)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6],
    ]);
    expect(splitRows(3, 3)).toEqual([[0, 1, 2]]);
  });
  it('no cells give no rows; a perRow below one gives one row', () => {
    expect(splitRows(0, 4)).toEqual([]);
    expect(splitRows(3, 0)).toEqual([[0, 1, 2]]);
  });
  it('every index exactly once, in order; as few rows as fit, none wider than the width allows', () => {
    for (let count = 1; count <= 12; count++)
      for (let w = 40; w <= 600; w += 37) {
        const fit = Math.max(1, Math.floor(w / 44));
        const rows = splitRows(count, rowCells(count, w, 44));
        expect(rows.flat()).toEqual(Array.from({ length: count }, (_, i) => i));
        expect(rows).toHaveLength(Math.ceil(count / fit));
        for (const r of rows) expect(r.length).toBeLessThanOrEqual(fit);
      }
  });
});

describe('cellMinWidth', () => {
  it('the widest text, the face padding on both sides and the cell room, rounded up', () => {
    expect(cellMinWidth([18, 29.4, 16], 1, 2)).toBe(34);
  });
  it('at least the touch target', () => {
    expect(cellMinWidth([20], 1, 2, 44)).toBe(44);
    expect(cellMinWidth([75], 1, 2, 44)).toBe(79);
  });
  it('no texts: the paddings, or the target', () => {
    expect(cellMinWidth([], 2, 2)).toBe(6);
    expect(cellMinWidth([], 2, 2, 44)).toBe(44);
  });
});
