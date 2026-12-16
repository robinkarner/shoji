// The hour grid packs the timed blocks (core/layout/calendarPacking packHourGrid). r13-kf2 (KF-E5 A): the items of a time range
// stand in the hour view's all-day row – the grid has no containers (r13-kd8 removed); a block over a range takes the whole column.

import { describe, expect, it } from 'vitest';

import { hourEntryRect, hourJointStarts, packHourGrid, packOverlaps } from '../../src/core/layout/calendarPacking';

let n = 0;
const ranged = (id: string, timeRangeId: string, sortKey = `a${(++n).toString(36).padStart(3, '0')}`) => ({ id, sortKey, timeRangeId });
const timed = (id: string, start: string, end: string) => ({ id, sortKey: `t${id}`, start, end });
const ENTRY = { jointPx: 2, minH: 18 };

describe('packHourGrid (r13-kf2): the timed blocks only', () => {
  it('range items without a clock time stand in no column; a block over their range keeps the whole width (Anf. 5c)', () => {
    const items = [...Array.from({ length: 10 }, (_, i) => ranged(`v${i}`, 'vm')), timed('call', '09:00', '10:00')];
    const grid = packHourGrid(items);
    expect([...grid.keys()]).toEqual(['call']);
    expect(grid.get('call')).toEqual({ column: 0, columnCount: 1, joint: false });
    // the counter-case: r13-kd8 packed the container with the block – the block had half the column (R13-KD8-B3)
    const kd8 = packOverlaps([{ id: 'r:vm', startMin: 8 * 60, endMin: 12 * 60 }, { id: 'b:call', startMin: 9 * 60, endMin: 10 * 60 }]);
    expect(kd8.find((p) => p.id === 'b:call')?.columnCount).toBe(2);
    expect(hourEntryRect(grid.get('call')!, 9 * 60, 10 * 60, 160, 1, ENTRY).width, 'the whole day column (width − 4 − 2)').toBe(154);
  });

  it('overlapping blocks share the width (packOverlaps, greedy first-fit by start); one outside keeps the full width', () => {
    const grid = packHourGrid([timed('a', '09:00', '11:00'), timed('b', '10:00', '12:00'), timed('lunch', '12:15', '12:45')]);
    expect(grid.get('a')).toMatchObject({ column: 0, columnCount: 2 });
    expect(grid.get('b')).toMatchObject({ column: 1, columnCount: 2 });
    expect(grid.get('lunch')).toMatchObject({ column: 0, columnCount: 1 });
  });

  it('the joint: a block that starts where one above it ends stands BLOCK_JOINT_PX lower (r13-kd2)', () => {
    const grid = packHourGrid([timed('first', '09:00', '10:00'), timed('second', '10:00', '11:00'), timed('apart', '11:30', '12:00')]);
    expect(grid.get('second')?.joint).toBe(true);
    expect(grid.get('first')?.joint).toBe(false);
    expect(grid.get('apart')?.joint).toBe(false);
  });

  it('is deterministic: the same input gives the same layout', () => {
    const items = [timed('c', '09:00', '11:00'), ranged('a', 'vm'), timed('d', '10:00', '13:30'), timed('e', '13:30', '14:00')];
    expect([...packHourGrid(items).entries()].sort()).toEqual([...packHourGrid([...items].reverse()).entries()].sort());
  });
});

describe('hourEntryRect: where a block stands', () => {
  it('its packed column of (width − 4) with 2 px at the edges, from start to end, a joint lower', () => {
    expect(hourEntryRect({ column: 0, columnCount: 1, joint: false }, 480, 720, 160, 1, ENTRY)).toEqual({ top: 480, left: 2, width: 154, height: 240 });
    expect(hourEntryRect({ column: 1, columnCount: 2, joint: true }, 540, 600, 160, 1, ENTRY)).toEqual({ top: 542, left: 80, width: 76, height: 58 });
    expect(hourEntryRect({ column: 0, columnCount: 1, joint: false }, 600, 605, 160, 1, ENTRY).height, 'never below the smallest block').toBe(18);
  });
});

describe('hourJointStarts (r13-kd2, R13-KD2-B3): where the dropped block starts a joint lower – the preview stands as the block will', () => {
  const drag = timed('x', '15:00', '16:00');

  it('at the end of a timed block it stands over: those minutes, sorted; not where nothing ends, nor at a range’s end', () => {
    const items = [timed('lauf', '09:00', '10:00'), ranged('a', 'vm'), timed('lunch', '12:15', '12:45'), drag];
    // 10:00 (Lauf), 12:45 (lunch) – as long as the dragged block (60 min); r13-kf2: the range item „a“ ends nothing in the grid
    expect(hourJointStarts(items, drag, 60)).toEqual([10 * 60, 12 * 60 + 45]);
    // the counter-check: packed with the item at 10:00 it has the joint, at 10:15 it has none
    const at = (start: string, end: string) => packHourGrid([...items.filter((i) => i.id !== 'x'), { ...drag, start, end }]).get('x')?.joint;
    expect(at('10:00', '11:00')).toBe(true);
    expect(at('10:15', '11:15')).toBe(false);
  });

  it('the dragged item counts not as a neighbour of itself; a block beside the one that ends (other column) takes no joint', () => {
    // only the dragged item ends at 16:00: nothing
    expect(hourJointStarts([drag], drag, 60)).toEqual([]);
    // „a“ 08–12 (left column), „b“ 09–10 and „c“ 10–12 (middle column): dropped at 10:00 for 60 min the item takes a third
    // column, beside „b“ – no joint there; at 12:00 (where „a“ and „c“ end) it stands alone, over both: a joint
    const items = [timed('a', '08:00', '12:00'), timed('b', '09:00', '10:00'), timed('c', '10:00', '12:00')];
    const at10 = packHourGrid([...items, { ...drag, start: '10:00', end: '11:00' }]);
    expect(at10.get('x')).toMatchObject({ column: 2, columnCount: 3, joint: false });
    expect(hourJointStarts(items, drag, 60)).toEqual([12 * 60]);
  });

  it('never past the day: a start whose block would end after 23:59 is left out', () => {
    const late = timed('late', '22:00', '23:30');
    expect(hourJointStarts([late], drag, 60)).toEqual([]);
    expect(hourJointStarts([late], drag, 29)).toEqual([23 * 60 + 30]);
  });
});
