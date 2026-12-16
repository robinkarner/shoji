// Time-range sections of a calendar day (r12fs/fs3 Anf. 2–3, core/layout/rangeSections): membership and order, block heights,
// fit, landing place and the sortKey of a drop into a range. Measures as DayColumn's RANGE_SECTION_METRICS (26/42 px blocks).
import { describe, expect, it } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import {
  compactBlockHeight,
  compareInSection,
  type RangeSectionMetrics,
  rangeDockRect,
  rangeDropTime,
  rangeSlotRect,
  sectionBox,
  sectionEndKey,
  sectionFit,
  sectionHalfWidth,
  sectionIndexOf,
  sectionMembers,
  untimedMembers,
} from '../../src/core/layout/rangeSections';

const M: RangeSectionMetrics = { edge: 1, padX: 4, padTop: 6, padBottom: 4, gap: 4, moreLineH: 18, blockH: 26, timeLineH: 16, dockH: 26, dockMinH: 12, maxColumns: 2 };

function item(id: string, over: Partial<Item> = {}): Item {
  return { id, title: id, columnId: 'c1', week: '2026-W41', date: '2026-10-07', sortKey: 'a0', createdAt: 1, updatedAt: 1, ...over };
}

// Vormittag 08–12, Nachmittag 13–17, Abend 18–22
const SECTIONS = [
  { id: 'vm', fromMin: 480, toMin: 720 },
  { id: 'nm', fromMin: 780, toMin: 1020 },
  { id: 'ab', fromMin: 1080, toMin: 1320 },
];

describe('sectionMembers and the order in a section', () => {
  it('by time-range id, else by clock time (containing or nearest section); neither → none', () => {
    const lists = sectionMembers(
      [item('r', { timeRangeId: 'nm' }), item('t9', { start: '09:00', end: '10:00' }), item('gap', { start: '12:10', end: '12:25' }), item('late', { start: '23:00', end: '23:30' }), item('none'), item('gone', { timeRangeId: 'x' })],
      SECTIONS,
    );
    expect(lists.map((l) => l.map((i) => i.id))).toEqual([['t9', 'gap'], ['r'], ['late']]);
  });

  it('clock times first (by start), then sortKey binary like the board – „Zz“ before „a0“ (localeCompare had it the other way)', () => {
    const list = sectionMembers([item('x', { timeRangeId: 'vm', sortKey: 'a0' }), item('y', { timeRangeId: 'vm', sortKey: 'Zz' }), item('t', { start: '10:00', end: '11:00' }), item('s', { start: '08:30', end: '09:00' })], SECTIONS)[0];
    expect(list.map((i) => i.id)).toEqual(['s', 't', 'y', 'x']);
    expect('Zz'.localeCompare('a0')).toBeGreaterThan(0);
    expect(compareInSection(item('y', { sortKey: 'Zz' }), item('x', { sortKey: 'a0' }))).toBeLessThan(0);
  });

  it('untimedMembers: the items without a clock time of a section (the floor of a drop)', () => {
    const lists = sectionMembers([item('a', { timeRangeId: 'vm' }), item('t', { start: '09:00', end: '10:00' })], SECTIONS);
    expect(untimedMembers(lists, 0).map((i) => i.id)).toEqual(['a']);
    expect(untimedMembers(lists, 7)).toEqual([]);
  });
});

describe('compactBlockHeight and sectionFit (W16: one source of the block heights)', () => {
  it('26 px, with a clock time 42 px', () => {
    expect(compactBlockHeight(item('a'), M)).toBe(26);
    expect(compactBlockHeight(item('a', { start: '09:00', end: '10:00' }), M)).toBe(42);
  });

  it('all fit, or the rows above a „+ n weitere“ line', () => {
    // inner 80: 26 + 4 + 26 = 56 fits
    expect(sectionFit([26, 26], 1, 80, M)).toBe(2);
    // inner 80, three rows of 26 (86) do not; two rows + gap + 18 = 78 ≤ 80
    expect(sectionFit([26, 26, 26], 1, 80, M)).toBe(2);
    // two columns: rows of the taller block
    expect(sectionFit([26, 42, 26, 26], 2, 70, M)).toBe(2);
  });

  it('sectionBox: two columns from 468 px with two blocks', () => {
    expect(sectionBox([26, 26], 467, 200, M).cols).toBe(1);
    const two = sectionBox([26, 26], 468, 200, M);
    expect(two.cols).toBe(2);
    expect(two.itemWidth).toBe((468 - 1 - 8 - 4) / 2);
    // two blocks and their gap fill the section inside the column's line exactly (laid out on the full width they wrapped)
    expect(2 * two.itemWidth + 4).toBe(two.inner);
    expect(two.inner).toBe(468 - 1 - 8);
    expect(sectionBox([26], 600, 200, M).cols).toBe(1);
  });
});

describe('rangeDockRect – landing place (FS-E8)', () => {
  it('empty section: at the top, full width, one block high', () => {
    expect(rangeDockRect({ heights: [], width: 145, sectionHeight: 120 }, M)).toEqual({ top: 6, left: 4, width: 136, height: 26, split: false, over: false });
  });

  it('one column: 4 px below the last block (26 and 42 px blocks), full width', () => {
    expect(rangeDockRect({ heights: [26, 42], width: 145, sectionHeight: 200 }, M)).toEqual({ top: 6 + 26 + 4 + 42 + 4, left: 4, width: 136, height: 26, split: false, over: false });
  });

  it('two columns: odd count → the free cell right of the last block, even → the next row left', () => {
    const w = 600;
    const itemW = (600 - 1 - 8 - 4) / 2;
    expect(rangeDockRect({ heights: [26, 42, 26], width: w, sectionHeight: 300 }, M)).toEqual({ top: 6 + 42 + 4, left: 4 + itemW + 4, width: itemW, height: 26, split: false, over: false });
    expect(rangeDockRect({ heights: [26, 42], width: w, sectionHeight: 300 }, M)).toEqual({ top: 6 + 42 + 4, left: 4, width: itemW, height: 26, split: false, over: false });
  });

  it('one block in a wide column (one column today, two after the drop): the right cell of its row, the block steps aside (split)', () => {
    const half = (600 - 1 - 8 - 4) / 2;
    expect(sectionHalfWidth(600, M)).toBe(half);
    // the place is where the item stands after the drop (two columns then): right of the block, at its top
    expect(rangeDockRect({ heights: [26], width: 600, sectionHeight: 300 }, M)).toEqual({ top: 6, left: 4 + half + 4, width: half, height: 26, split: true, over: false });
    expect(rangeDockRect({ heights: [42], width: 600, sectionHeight: 64 }, M)).toEqual({ top: 6, left: 4 + half + 4, width: half, height: 26, split: true, over: false });
    // the same as sectionBox lays out two blocks: the left cell is the block's, the right one the place's
    const two = sectionBox([26, 26], 600, 300, M);
    expect(two.itemWidth).toBe(half);
    // too narrow for two (467 px): below the block in full width, no split
    expect(sectionHalfWidth(467, M)).toBe(0);
    expect(rangeDockRect({ heights: [26], width: 467, sectionHeight: 300 }, M)).toEqual({ top: 36, left: 4, width: 467 - 1 - 8, height: 26, split: false, over: false });
    // two blocks (two columns already) or none: never a split
    expect(rangeDockRect({ heights: [26, 26], width: 600, sectionHeight: 300 }, M).split).toBe(false);
    expect(rangeDockRect({ heights: [], width: 600, sectionHeight: 300 }, M).split).toBe(false);
  });

  // r13-kd2 (CAL-02 reading C): a full section's place is one block high at the bottom, an outline over the last row and
  // „+ n weitere“ (`over`) – before: a 12–26 px strip below the last visible block (this case asserted that, changed on purpose)
  it('full with „+ n weitere“: at the bottom, one block high (the dragged item’s height), over the last row (`over`)', () => {
    // 64 px: one block visible (6–32), „+1 weitere“ below (36–54); the place hugs the bottom (bottom = 60) and reaches over both
    expect(rangeDockRect({ heights: [26, 26], width: 145, sectionHeight: 64 }, M)).toEqual({ top: 34, left: 4, width: 136, height: 26, split: false, over: true });
    // many blocks: still at the bottom, one block high
    const many = rangeDockRect({ heights: [26, 26, 26, 26, 26, 26], width: 145, sectionHeight: 120 }, M);
    expect(many).toEqual({ top: 90, left: 4, width: 136, height: 26, split: false, over: true });
    // the dragged item's own height (two title lines, 42 px), never more than the inner height
    expect(rangeDockRect({ heights: [26, 26], width: 145, sectionHeight: 64, dockH: 42 }, M)).toMatchObject({ top: 18, height: 42, over: true });
    expect(rangeDockRect({ heights: [26, 26], width: 145, sectionHeight: 64, dockH: 106 }, M)).toMatchObject({ top: 6, height: 54, over: true });
  });

  it('all blocks visible but no room for a place below: at the bottom, one block high; over the last row only where it must be', () => {
    // 1 block in 64 px: below it would end at 62 > 60 → at the bottom, 26 px, 2 px under the block – free room, not over it
    expect(rangeDockRect({ heights: [26], width: 145, sectionHeight: 64 }, M)).toEqual({ top: 34, left: 4, width: 136, height: 26, split: false, over: false });
    // 2 blocks filling the inner height exactly (66 px: 26 + 4 + 26 = 56 = inner): one block high over the last one (before: a
    // slim bar in the bottom padding)
    expect(rangeDockRect({ heights: [26, 26], width: 145, sectionHeight: 66 }, M)).toEqual({ top: 36, left: 4, width: 136, height: 26, split: false, over: true });
  });

  it('the place lies inside the section in every case', () => {
    for (const sectionHeight of [64, 66, 80, 100, 160, 256]) {
      for (const heights of [[], [26], [42], [26, 26], [26, 42, 26], [42, 42, 42, 42, 42]]) {
        for (const width of [98, 145, 467, 600]) {
          const r = rangeDockRect({ heights, width, sectionHeight }, M);
          expect(r.top).toBeGreaterThanOrEqual(0);
          expect(r.top + r.height).toBeLessThanOrEqual(sectionHeight);
          expect(r.left + r.width).toBeLessThanOrEqual(width - 4 + 1e-9);
          expect(r.height).toBeGreaterThan(0);
          // r13-kd2: at least one block high (the inner height is ≥ 54 px here)
          expect(r.height).toBe(26);
        }
      }
    }
  });
});

describe('r13-kd2 – a clock time stays on a drop into a time range (KV-10, KD-E9 A, CAL-19)', () => {
  it('the same range on another day: the time stays as it is', () => {
    expect(rangeDropTime({ start: '14:30', end: '15:15' }, SECTIONS, 1, 60)).toEqual({ start: '14:30', end: '15:15' });
    // a time outside every range belongs to the nearest one (sectionIndexForMinute) – there it stays too
    expect(rangeDropTime({ start: '07:00', end: '07:30' }, SECTIONS, 0, 60)).toEqual({ start: '07:00', end: '07:30' });
    expect(rangeDropTime({ start: '12:00', end: '12:30' }, SECTIONS, 0, 60)).toEqual({ start: '12:00', end: '12:30' });
  });

  it('another range: to its start with the same duration', () => {
    expect(rangeDropTime({ start: '14:30', end: '15:15' }, SECTIONS, 2, 60)).toEqual({ start: '18:00', end: '18:45' });
    expect(rangeDropTime({ start: '14:30', end: '15:15' }, SECTIONS, 0, 60)).toEqual({ start: '08:00', end: '08:45' });
    // without an end: the default duration
    expect(rangeDropTime({ start: '14:30' }, SECTIONS, 2, 90)).toEqual({ start: '18:00', end: '19:30' });
  });

  it('the end is cut at 23:59; a start too late for 15 min moves back', () => {
    const late = [...SECTIONS, { id: 'nacht', fromMin: 23 * 60, toMin: 23 * 60 + 59 }];
    expect(rangeDropTime({ start: '09:00', end: '11:00' }, late, 3, 60)).toEqual({ start: '23:00', end: '23:59' });
    const last = [...SECTIONS, { id: 'spät', fromMin: 23 * 60 + 50, toMin: 23 * 60 + 59 }];
    expect(rangeDropTime({ start: '09:00', end: '10:00' }, last, 3, 60)).toEqual({ start: '23:44', end: '23:59' });
  });

  it('no clock time (it takes the range) or no such section: null', () => {
    expect(rangeDropTime({}, SECTIONS, 1, 60)).toBeNull();
    expect(rangeDropTime({ start: '14:30', end: '15:15' }, SECTIONS, -1, 60)).toBeNull();
    expect(rangeDropTime({ start: '14:30', end: '15:15' }, SECTIONS, 3, 60)).toBeNull();
  });

  it('a routine day reads the same: its start and end (moveRecurringDay gets a clock time, not the range)', () => {
    expect(rangeDropTime({ start: '07:00', end: '07:30' }, SECTIONS, 2, 60)).toEqual({ start: '18:00', end: '18:30' });
  });

  it('where it stands then: among the timed items by its start (sectionIndexOf), the untimed ones after it', () => {
    const members = sectionMembers(
      [item('t1', { start: '13:30', end: '14:00' }), item('t2', { start: '16:00', end: '16:30' }), item('u1', { timeRangeId: 'nm', sortKey: 'a0' }), item('u2', { timeRangeId: 'nm', sortKey: 'a1' })],
      SECTIONS,
    )[1];
    expect(sectionIndexOf(members, item('z', { start: '14:30', end: '15:15' }))).toBe(1);
    expect(sectionIndexOf(members, item('z', { start: '13:00', end: '13:15' }))).toBe(0);
    expect(sectionIndexOf(members, item('z', { start: '16:30', end: '17:00' }))).toBe(2);
    // without a time it is the last one (sectionEndKey gives it a key above the floor)
    expect(sectionIndexOf(members, item('z', { timeRangeId: 'nm', sortKey: 'a2' }))).toBe(4);
  });
});

describe('r13-kd2 – rangeSlotRect: the landing place among the timed items', () => {
  it('one column: the cell of its index after the drop – over the block standing there now (`over`)', () => {
    // after the drop: 42 (timed), 42 (the dragged one at 1), 26, 26 in 200 px
    expect(rangeSlotRect({ heights: [42, 42, 26, 26], at: 1, width: 145, sectionHeight: 200 }, M)).toEqual({ top: 6 + 42 + 4, left: 4, width: 136, height: 42, split: false, over: true });
    expect(rangeSlotRect({ heights: [42, 26, 26], at: 0, width: 145, sectionHeight: 200 }, M)).toEqual({ top: 6, left: 4, width: 136, height: 42, split: false, over: true });
  });

  it('two columns: its cell (row and side) in the layout after the drop', () => {
    const w = 600;
    const itemW = (600 - 1 - 8 - 4) / 2;
    expect(rangeSlotRect({ heights: [42, 42, 26], at: 1, width: w, sectionHeight: 300 }, M)).toEqual({ top: 6, left: 4 + itemW + 4, width: itemW, height: 42, split: false, over: true });
    expect(rangeSlotRect({ heights: [42, 26, 42, 26], at: 2, width: w, sectionHeight: 300 }, M)).toEqual({ top: 6 + 42 + 4, left: 4, width: itemW, height: 42, split: false, over: true });
  });

  it('at the end it is the place of rangeDockRect; behind „+ n weitere“ the full section’s place', () => {
    expect(rangeSlotRect({ heights: [42, 26, 42], at: 2, width: 145, sectionHeight: 200 }, M)).toEqual(rangeDockRect({ heights: [42, 26], width: 145, sectionHeight: 200, dockH: 42 }, M));
    // 100 px: only one block fits; the dragged one at 1 stands behind „+ n weitere“ – the place at the bottom, over the last row
    expect(rangeSlotRect({ heights: [42, 42, 26], at: 1, width: 145, sectionHeight: 100 }, M)).toEqual(rangeDockRect({ heights: [42, 26], width: 145, sectionHeight: 100, dockH: 42 }, M));
    expect(rangeSlotRect({ heights: [42, 42, 26], at: 1, width: 145, sectionHeight: 100 }, M).over).toBe(true);
  });
});

describe('sectionEndKey – a drop into a time range lands last without a clock time (V291-B, I8)', () => {
  const floorItems = [item('a', { sortKey: 'a1' }), item('b', { sortKey: 'a5' })];

  it('in the cell already and above the floor: the key stays (no board change)', () => {
    expect(sectionEndKey(item('x', { sortKey: 'a7' }), true, floorItems, [item('k', { sortKey: 'a2' })])).toBeUndefined();
    // the item itself among the floor items does not count
    expect(sectionEndKey(item('b', { sortKey: 'a5' }), true, floorItems, [])).toBeUndefined();
    expect(sectionEndKey(item('x', { sortKey: 'a0' }), true, [], [])).toBeUndefined();
  });

  it('below the floor (its board key is smaller than the range’s largest): a key above the floor, unique in the cell', () => {
    const cell = [item('k', { sortKey: 'a2' }), item('m', { sortKey: 'a6' })];
    const k = sectionEndKey(item('x', { sortKey: 'a0' }), true, floorItems, cell);
    expect(k).toBeDefined();
    expect(k! > 'a5').toBe(true);
    expect(k! < 'a6').toBe(true);
    expect(cell.some((c) => c.sortKey === k)).toBe(false);
  });

  it('a new cell (week change): above the floor; without a floor the end of the cell as every cell change', () => {
    const cell = [item('k', { sortKey: 'a2' }), item('m', { sortKey: 'a3' })];
    const k = sectionEndKey(item('x', { sortKey: 'a9' }), false, floorItems, cell);
    expect(k! > 'a5').toBe(true);
    const end = sectionEndKey(item('x', { sortKey: 'a0' }), false, [], cell);
    expect(end! > 'a3').toBe(true);
  });

  it('the dropped item sorts last among the untimed items of the section afterwards', () => {
    const others = [item('a', { timeRangeId: 'vm', sortKey: 'a1' }), item('b', { timeRangeId: 'vm', sortKey: 'a5' }), item('t', { start: '09:00', end: '10:00', sortKey: 'a9' })];
    const dropped = item('x', { sortKey: 'a0', columnId: 'c2' });
    const key = sectionEndKey(dropped, true, untimedMembers(sectionMembers(others, SECTIONS), 0), []);
    const after = sectionMembers([...others, { ...dropped, timeRangeId: 'vm', sortKey: key ?? dropped.sortKey }], SECTIONS)[0];
    expect(after.map((i) => i.id)).toEqual(['t', 'a', 'b', 'x']);
  });
});
