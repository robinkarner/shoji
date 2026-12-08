import { describe, expect, it } from 'vitest';

import { type RangeSectionMetrics, rangeDockRect, rangeSlotRect, sectionBox } from '../../src/core/layout/rangeSections';
import { allDayPackId, groupRun, sectionInsertPack, sectionPackGeometry, sectionPackId, sectionSortGroup } from '../../src/core/layout/sectionReflow';
import { chipAtPosition, packCount, traySlotAt, trayShifts } from '../../src/core/layout/trayReflow';
import { mulberry32 } from '../../src/core/store/seed';

// r13-kd6b (Paket KD6b requirement 4): index and offset of sorting in a time-range section – one or two columns, row by row, each
// row as tall as its tallest block. The measures of DayColumn (RANGE_SECTION_METRICS: padding 4/6/4, gap 4, blocks 26 px, a time
// line 16, a title line 16).
const M: RangeSectionMetrics = { edge: 1, padX: 4, padTop: 6, padBottom: 4, gap: 4, moreLineH: 18, blockH: 26, timeLineH: 16, titleLineH: 16, dockH: 26, dockMinH: 12, maxColumns: 2 };
const DAY = 600; // the day view at 1440: two blocks side by side
const WEEK = 150; // a week day column: one block per row
const TALL = 2000; // a section without „+ n weitere“
const DZ = 4;

/** Independent oracle: the grid of `heights` in `cols` columns of width `w` (row by row, row height = the tallest block). */
function grid(heights: readonly number[], cols: number, w: number, gap: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let y = 0;
  for (let r = 0; r * cols < heights.length; r++) {
    const row = heights.slice(r * cols, r * cols + cols);
    row.forEach((_, c) => out.push({ x: c * (w + gap), y }));
    y += Math.max(...row) + gap;
  }
  return out;
}

/** The order after moving slot `src` to `dst` (position q holds chipAtPosition(q)). */
function moved<T>(xs: readonly T[], src: number, dst: number): T[] {
  return xs.map((_, q) => xs[chipAtPosition(q, src, dst)]);
}

describe('sectionPackGeometry – the section as a pack', () => {
  it('rests where the day column and the landing place lay the blocks out (rangeSlotRect), in one and two columns', () => {
    const heights = [42, 26, 58, 26, 26, 42, 26];
    for (const width of [DAY, WEEK]) {
      const p = sectionPackGeometry(heights, width, TALL, M);
      expect(packCount(p)).toBe(heights.length);
      for (let i = 0; i < heights.length - 1; i++) {
        const r = rangeSlotRect({ heights, at: i, width, sectionHeight: TALL }, M);
        expect({ x: p.xs[i] + M.padX, y: p.ys[i] + M.padTop, w: p.ws[i] }, `${width} block ${i}`).toEqual({ x: r.left, y: r.top, w: r.width });
      }
    }
  });

  it('holds only the visible blocks of a full section (the first `fit`, „+ n weitere“ below)', () => {
    const heights = [26, 26, 26, 26, 26, 26, 26, 26, 26];
    const h = 130;
    for (const width of [DAY, WEEK]) {
      const fit = sectionBox(heights, width, h, M).fit;
      expect(fit).toBeLessThan(heights.length);
      expect(packCount(sectionPackGeometry(heights, width, h, M))).toBe(fit);
    }
  });

  it('trayShifts lays every move out as the grid of the new order – one and two columns, mixed heights, all source and target slots', () => {
    const rnd = mulberry32(6);
    for (let n = 0; n < 60; n++) {
      const count = 2 + Math.floor(rnd() * 7);
      const heights = Array.from({ length: count }, () => [26, 42, 58, 74][Math.floor(rnd() * 4)]);
      for (const width of [DAY, WEEK]) {
        const p = sectionPackGeometry(heights, width, TALL, M);
        const box = sectionBox(heights, width, TALL, M);
        const w = box.cols === 2 ? box.itemWidth : box.inner;
        for (let src = 0; src < count; src++) {
          for (let dst = 0; dst < count; dst++) {
            const s = trayShifts(p, src, dst);
            const order = moved(
              heights.map((_, k) => k),
              src,
              dst,
            );
            const cells = grid(
              order.map((k) => heights[k]),
              box.cols,
              w,
              M.gap,
            );
            order.forEach((k, q) => {
              expect(p.xs[k] + s.dx[k], `x ${width} ${src}→${dst} chip ${k}`).toBeCloseTo(cells[q].x, 6);
              expect(p.ys[k] + s.dy[k], `y ${width} ${src}→${dst} chip ${k}`).toBeCloseTo(cells[q].y, 6);
            });
          }
        }
      }
    }
  });

  it('traySlotAt: the cell under the point in the shown layout is the slot, in every move (one and two columns, mixed heights)', () => {
    const heights = [26, 74, 26, 42, 58, 26, 26];
    for (const width of [DAY, WEEK]) {
      const p = sectionPackGeometry(heights, width, TALL, M);
      const box = sectionBox(heights, width, TALL, M);
      const w = box.cols === 2 ? box.itemWidth : box.inner;
      for (let src = 0; src < heights.length; src++) {
        for (let cur = 0; cur < heights.length; cur++) {
          const s = trayShifts(p, src, cur);
          // the cells of the shown order, probed at the row's middle, past the shown neighbour's middle by twice the dead zone
          // (in x in two columns, in y in one) towards the side the source has to pass it on
          const order = moved(
            heights.map((_, k) => k),
            src,
            cur,
          );
          const cells = grid(
            order.map((k) => heights[k]),
            box.cols,
            w,
            M.gap,
          );
          cells.forEach((c, q) => {
            const rowH = Math.max(...order.filter((_, j) => Math.floor(j / box.cols) === Math.floor(q / box.cols)).map((k) => heights[k]));
            const past = q < cur ? -2 * DZ : q > cur ? 2 * DZ : 0;
            const x = c.x + w / 2 + (box.cols === 2 ? past : 0);
            const y = c.y + rowH / 2 + (box.cols === 2 ? 0 : past);
            expect(traySlotAt(p, s.dx, s.dy, src, 0, heights.length, cur, x, y, DZ), `${width}: ${src} shown at ${cur}, point in cell ${q}`).toBe(q);
          });
        }
      }
    }
  });

  it('one column: below the last block is the end, above the first the start – the section bounds it, not a band', () => {
    const heights = [26, 26, 26];
    const p = sectionPackGeometry(heights, WEEK, TALL, M);
    expect(traySlotAt(p, [], [], 0, 0, 3, 0, 20, 400, DZ)).toBe(2);
    expect(traySlotAt(p, [], [], 2, 0, 3, 2, 20, -40, DZ)).toBe(0);
  });

  it('a point below a short block but within its row (beside a tall one) stays in that row – the row is as tall as its tallest block', () => {
    // row 0: a 26-px block left, a 74-px block right; the source is the last block (row 1, right)
    const heights = [26, 74, 26, 26];
    const p = sectionPackGeometry(heights, DAY, TALL, M);
    const box = sectionBox(heights, DAY, TALL, M);
    // 50 px down in the left column: below block 0's foot (26), within row 0 (74) – the slot of block 0 (with each block's own
    // height the point lay after block 0: slot 1)
    expect(traySlotAt(p, [], [], 3, 0, 4, 3, box.itemWidth / 4, 50, DZ)).toBe(0);
    // in the right column of that row: the slot of block 1
    expect(traySlotAt(p, [], [], 3, 0, 4, 3, box.itemWidth + M.gap + box.itemWidth / 4, 50, DZ)).toBe(1);
  });

  it('hysteresis: the slot flips only the dead zone past a neighbour’s middle (one column)', () => {
    const heights = [26, 26, 26];
    const p = sectionPackGeometry(heights, WEEK, TALL, M);
    // block 0 drawn down; block 1's middle at 30 + 13 = 43
    const at0 = trayShifts(p, 0, 0);
    expect(traySlotAt(p, at0.dx, at0.dy, 0, 0, 3, 0, 20, 43 + DZ - 1, DZ)).toBe(0);
    expect(traySlotAt(p, at0.dx, at0.dy, 0, 0, 3, 0, 20, 43 + DZ + 1, DZ)).toBe(1);
    // shown at slot 1 (block 1 moved up to 0): back up only the dead zone past its shown middle (13)
    const at1 = trayShifts(p, 0, 1);
    expect(traySlotAt(p, at1.dx, at1.dy, 0, 0, 3, 1, 20, 13 - DZ + 1, DZ)).toBe(1);
    expect(traySlotAt(p, at1.dx, at1.dy, 0, 0, 3, 1, 20, 13 - DZ - 1, DZ)).toBe(0);
  });

  it('the blocks with a clock time and the routine days at the start never move: the sortable group begins after them', () => {
    expect(sectionSortGroup([true, true, false, false, false])).toEqual({ lo: 2, hi: 5 });
    expect(sectionSortGroup([false, false])).toEqual({ lo: 0, hi: 2 });
    expect(sectionSortGroup([true])).toEqual({ lo: 1, hi: 1 });
    // a move inside the group leaves the fixed blocks at rest (two columns)
    const heights = [42, 42, 26, 26, 26];
    const p = sectionPackGeometry(heights, DAY, TALL, M);
    const s = trayShifts(p, 4, 2);
    expect([s.dx[0], s.dy[0], s.dx[1], s.dy[1]]).toEqual([0, 0, 0, 0]);
    // the slot stays in the group even with the point over the fixed row
    expect(traySlotAt(p, s.dx, s.dy, 4, 2, 5, 2, 10, 10, DZ)).toBe(2);
    expect(sectionPackId('2026-11-04', 'r1')).toBe('s|2026-11-04|r1');
  });
});

// r13-kd6b (requirement 3): an item from elsewhere takes an index in a section – the section's pack with the item appended as its
// last slot; moving that slot opens the gap, its shown rectangle is the landing place (at rest: below the last block, V291-B)
describe('sectionInsertPack – an item from elsewhere takes the index shown', () => {
  it('at rest the appended slot stands where rangeDockRect puts the landing place; moved, the blocks from the index on make room', () => {
    for (const [width, heights] of [[WEEK, [26, 42, 26]], [DAY, [26, 42, 26]], [DAY, [26, 42, 26, 58]]] as const) {
      const p = sectionInsertPack(heights, 26, width, TALL, M);
      expect(p).not.toBeNull();
      if (!p) continue;
      const n = heights.length;
      const dock = rangeDockRect({ heights, width, sectionHeight: TALL, dockH: 26 }, M);
      // the pack's rectangles are relative to the first block (padX, padTop of the section)
      expect([M.padX + p.xs[n], M.padTop + p.ys[n], p.ws[n], p.hs[n]]).toEqual([dock.left, dock.top, dock.width, dock.height]);
      const cols = width === DAY ? 2 : 1;
      const w = p.ws[0];
      for (let at = 0; at <= n; at++) {
        const s = trayShifts(p, n, at);
        const want = grid(moved([...heights, 26], n, at), cols, w, M.gap);
        // every block (and the appended place) stands in the independent grid of the order with the item at `at`
        for (let q = 0; q <= n; q++) {
          const k = chipAtPosition(q, n, at);
          expect([p.xs[k] + s.dx[k], p.ys[k] + s.dy[k]]).toEqual([want[q].x, want[q].y]);
        }
      }
    }
  });

  it('none where the drop changes the layout otherwise: no block yet, one block that splits into two columns, a full section', () => {
    expect(sectionInsertPack([], 26, WEEK, TALL, M)).toBeNull();
    expect(sectionInsertPack([26], 26, DAY, TALL, M)).toBeNull();
    expect(sectionInsertPack([26], 26, WEEK, TALL, M)).not.toBeNull();
    // 3 · 26 + 2 · 4 + 6 + 4 = 96: three fit, a fourth does not (and „+ n weitere“ would take its line)
    expect(sectionInsertPack([26, 26], 26, WEEK, 96, M)).not.toBeNull();
    expect(sectionInsertPack([26, 26, 26], 26, WEEK, 96, M)).toBeNull();
    expect(sectionInsertPack([26, 26], 0, WEEK, TALL, M)).toBeNull();
  });

  it('the slot test finds the index under the point among the group after the fixed blocks', () => {
    const heights = [42, 26, 26];
    const p = sectionInsertPack(heights, 26, WEEK, TALL, M);
    if (!p) throw new Error('no pack');
    const n = heights.length;
    // the group starts after the clock-time block (lo 1): above the second block's middle → index 1, below the last → the end
    expect(traySlotAt(p, [], [], n, 1, n + 1, n, 20, p.ys[1] + 2, DZ)).toBe(1);
    expect(traySlotAt(p, [], [], n, 1, n + 1, n, 20, p.ys[2] + p.hs[2] + 10, DZ)).toBe(n);
    expect(traySlotAt(p, [], [], n, 1, n + 1, n, 20, 0, DZ)).toBe(1);
  });
});

describe('groupRun and the list pack ids', () => {
  it('the sortable run of a group around an index, never across another group or a fixed item', () => {
    const keys = [null, 'a', 'a', 'r|x', 'r|x', null, 'a'];
    expect(groupRun(keys, 1)).toEqual({ lo: 1, hi: 3 });
    expect(groupRun(keys, 4)).toEqual({ lo: 3, hi: 5 });
    expect(groupRun(keys, 6)).toEqual({ lo: 6, hi: 7 });
    expect(groupRun(keys, 0)).toBeNull();
    expect(groupRun(keys, 9)).toBeNull();
    expect(allDayPackId('2026-11-04')).toBe('a|2026-11-04');
  });
});
