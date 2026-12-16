// r12s/p12: reordering columns by dragging a head – target slot with hysteresis, offsets of the other columns, the limit of the
// hand, and where the column lands in the full order when some columns are hidden.

import { describe, expect, it } from 'vitest';

import { moveColumnOrders } from '../../src/core/domain/columns';
import { COLUMN_GAP } from '../../src/core/layout/breakpoints';
import {
  clampColumnDrag,
  COLUMN_DRAG_OVERSHOOT,
  COLUMN_DROP_HYSTERESIS,
  columnDropIndex,
  columnReorderOffsets,
  columnShiftFor,
  columnsReordered,
  columnStep,
  fullIndexForShownMove,
} from '../../src/core/layout/columnReorder';

const STEP = columnStep(300); // 312

describe('columnStep', () => {
  it('is the column width plus the gap', () => {
    expect(columnStep(300)).toBe(300 + COLUMN_GAP);
  });
});

describe('columnDropIndex', () => {
  it('stays on the source slot for small moves and picks the nearest slot for large ones', () => {
    expect(columnDropIndex(1, 0, 4, STEP, -1)).toBe(1);
    expect(columnDropIndex(1, 40, 4, STEP, -1)).toBe(1);
    expect(columnDropIndex(1, STEP * 0.6, 4, STEP, -1)).toBe(2);
    expect(columnDropIndex(1, STEP * 1.6, 4, STEP, -1)).toBe(3);
    expect(columnDropIndex(2, -STEP * 1.6, 4, STEP, -1)).toBe(0);
  });

  it('clamps to the first and the last slot', () => {
    expect(columnDropIndex(0, -500, 4, STEP, -1)).toBe(0);
    expect(columnDropIndex(3, 5000, 4, STEP, -1)).toBe(3);
  });

  it('keeps the current target until the centre is past the midpoint by the hysteresis', () => {
    const mid = STEP * 0.5;
    // from slot 1 towards 2: just past the midpoint the target stays 1 while it was 1 …
    expect(columnDropIndex(1, mid + COLUMN_DROP_HYSTERESIS - 1, 4, STEP, 1)).toBe(1);
    // … and changes once it is past by the hysteresis
    expect(columnDropIndex(1, mid + COLUMN_DROP_HYSTERESIS + 1, 4, STEP, 1)).toBe(2);
    // back: target 2 holds until the centre is the hysteresis below the midpoint
    expect(columnDropIndex(1, mid - COLUMN_DROP_HYSTERESIS + 1, 4, STEP, 2)).toBe(2);
    expect(columnDropIndex(1, mid - COLUMN_DROP_HYSTERESIS - 1, 4, STEP, 2)).toBe(1);
  });

  it('is the source for a single column or no geometry', () => {
    expect(columnDropIndex(0, 900, 1, STEP, -1)).toBe(0);
    expect(columnDropIndex(2, 900, 4, 0, -1)).toBe(2);
  });
});

describe('columnShiftFor', () => {
  it('moves the columns between source and target one step towards the source', () => {
    // dragged right from 0 to 2: columns 1 and 2 move left, 3 stays
    expect([0, 1, 2, 3].map((i) => columnShiftFor(i, 0, 2, STEP))).toEqual([0, -STEP, -STEP, 0]);
    // dragged left from 3 to 1: columns 1 and 2 move right, 0 stays
    expect([0, 1, 2, 3].map((i) => columnShiftFor(i, 3, 1, STEP))).toEqual([0, STEP, STEP, 0]);
  });

  it('moves nothing while the target is the source, and nothing without a drag', () => {
    expect([0, 1, 2].map((i) => columnShiftFor(i, 1, 1, STEP))).toEqual([0, 0, 0]);
    expect([0, 1, 2].map((i) => columnShiftFor(i, -1, 2, STEP))).toEqual([0, 0, 0]);
  });
});

describe('clampColumnDrag', () => {
  it('lets the column go only a little beyond the first and the last slot', () => {
    expect(clampColumnDrag(1, -2000, 4, STEP)).toBe(-STEP - COLUMN_DRAG_OVERSHOOT);
    expect(clampColumnDrag(1, 2000, 4, STEP)).toBe(2 * STEP + COLUMN_DRAG_OVERSHOOT);
    expect(clampColumnDrag(1, 100, 4, STEP)).toBe(100);
  });
});

describe('fullIndexForShownMove', () => {
  it('without hidden columns it is the shown target', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(fullIndexForShownMove(ids, ids, 'a', 2)).toBe(2);
    expect(fullIndexForShownMove(ids, ids, 'd', 0)).toBe(0);
    expect(moveColumnOrders(ids.map((id, order) => ({ id, order })), 'a', fullIndexForShownMove(ids, ids, 'a', 2)).map((c) => [c.id, c.after])).toEqual([
      ['b', 0],
      ['c', 1],
      ['a', 2],
    ]);
  });

  it('a hidden column keeps its place next to its neighbours', () => {
    // b is hidden: shown a c d; moving d to the front puts it before a, b stays between a and c
    const all = ['a', 'b', 'c', 'd'];
    const shown = ['a', 'c', 'd'];
    expect(fullIndexForShownMove(all, shown, 'd', 0)).toBe(0);
    // moving a behind c (shown slot 1 of c d): before d, i.e. after b and c
    expect(fullIndexForShownMove(all, shown, 'a', 1)).toBe(2);
    // moving a to the end of the shown ones: right after d
    expect(fullIndexForShownMove(all, shown, 'a', 2)).toBe(3);
  });

  it('columns the board has no room for stay behind the last shown one', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    const shown = ['a', 'b', 'c'];
    // a to the end of the shown: right after c, d and e stay behind
    expect(fullIndexForShownMove(all, shown, 'a', 2)).toBe(2);
  });

  it('unknown or unshown ids do not move', () => {
    expect(fullIndexForShownMove(['a', 'b'], ['a', 'b'], 'x', 0)).toBe(-1);
    expect(fullIndexForShownMove(['a', 'b', 'c'], ['a', 'b'], 'c', 0)).toBe(2);
  });
});

describe('columnReorderOffsets', () => {
  const shown = (ids: string[], width = 300) => ({ ids, lefts: ids.map((_, i) => 104 + i * columnStep(width)), width });

  it('gives every column the way back to where it stood when only the order changed', () => {
    const out = columnReorderOffsets(shown(['a', 'b', 'c', 'd']), shown(['a', 'c', 'd', 'b']));
    expect(out).toEqual({ a: 0, c: STEP, d: STEP, b: -2 * STEP });
  });

  it('is null without a pure reorder: same order, other columns, other width, nothing before', () => {
    expect(columnReorderOffsets(shown(['a', 'b']), shown(['a', 'b']))).toBeNull();
    expect(columnReorderOffsets(shown(['a', 'b']), shown(['b', 'x']))).toBeNull();
    expect(columnReorderOffsets(shown(['a', 'b', 'c']), shown(['b', 'a']))).toBeNull();
    expect(columnReorderOffsets(shown(['a', 'b'], 300), shown(['b', 'a'], 280))).toBeNull();
    expect(columnReorderOffsets(null, shown(['a']))).toBeNull();
  });
});

describe('columnsReordered', () => {
  const cols = (...ids: string[]) => ids.map((id, order) => ({ id, order }));
  it('is true for the same columns in another sequence by order', () => {
    expect(columnsReordered(cols('a', 'b', 'c'), cols('b', 'a', 'c'))).toBe(true);
  });
  it('is false for the same sequence, added or removed columns', () => {
    expect(columnsReordered(cols('a', 'b'), [{ id: 'a', order: 0 }, { id: 'b', order: 5 }])).toBe(false);
    expect(columnsReordered(cols('a', 'b'), cols('a', 'b', 'c'))).toBe(false);
    expect(columnsReordered(cols('a', 'b'), cols('a', 'x'))).toBe(false);
  });
});

describe('moveColumnOrders', () => {
  const cols = (...ids: string[]) => ids.map((id, order) => ({ id, order }));

  it('returns only the columns whose order changes, numbered without gaps', () => {
    expect(moveColumnOrders(cols('a', 'b', 'c', 'd'), 'c', 0)).toEqual([
      { id: 'c', before: 2, after: 0 },
      { id: 'a', before: 0, after: 1 },
      { id: 'b', before: 1, after: 2 },
    ]);
  });

  it('is empty when the column is already there or unknown', () => {
    expect(moveColumnOrders(cols('a', 'b'), 'b', 1)).toEqual([]);
    expect(moveColumnOrders(cols('a', 'b'), 'x', 0)).toEqual([]);
  });

  it('closes gaps left by earlier deletions and clamps the target', () => {
    const gappy = [
      { id: 'a', order: 0 },
      { id: 'b', order: 3 },
      { id: 'c', order: 7 },
    ];
    expect(moveColumnOrders(gappy, 'a', 9)).toEqual([
      { id: 'b', before: 3, after: 0 },
      { id: 'c', before: 7, after: 1 },
      { id: 'a', before: 0, after: 2 },
    ]);
  });
});
