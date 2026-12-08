// r13-kd2 (KV-13, CAL-21): the fixed order of the calendar's all-day row (core/layout/calendarOrder) and the fine gap between two
// blocks of the hour grid that follow each other (core/layout/calendarPacking blockJoints, KV-16).
import { describe, expect, it } from 'vitest';

import { BLOCK_JOINT_PX, blockJoints, packOverlaps } from '../../src/core/layout/calendarPacking';
import { allDayGroupKey, compareAllDay, hourRowMeta, sortAllDay, sortHourAllDay } from '../../src/core/layout/calendarOrder';
import { compareInSection } from '../../src/core/layout/rangeSections';

const it_ = (id: string, columnId: string, sortKey: string, late = false) => ({ id, columnId, sortKey, late });

// r13-kd6b (KD6b-E1): the row lost KD2's column groups – the old cases „by column order first“ and „an unknown column last“ now
// expect the one order of the sections (board key, then id) across columns (L-78: old case → new case in the Nachweis)
describe('all-day order (KD6b-E1): one order with the sections – board key, id; routine days after', () => {
  it('by the board key (binary) across columns, then the id – no column groups', () => {
    const list = [it_('d', 'col-3', 'a0'), it_('b', 'col-1', 'a5'), it_('c', 'col-2', 'a1'), it_('a', 'col-1', 'a2'), it_('e', 'col-1', 'a2')];
    expect(sortAllDay(list, (x) => x.late).map((x) => x.id)).toEqual(['d', 'c', 'a', 'e', 'b']);
    // binary like the board: „Zz“ before „a0“
    expect(compareAllDay(it_('x', 'col-1', 'Zz'), it_('y', 'col-1', 'a0'))).toBeLessThan(0);
    // equal keys of two cells (CAL-22, each „a0“): the id decides, whatever the column
    expect(compareAllDay(it_('p', 'col-3', 'a0'), it_('q', 'col-1', 'a0'))).toBeLessThan(0);
  });

  it('is the order of a time-range section (compareInSection): clock times first by their start', () => {
    const list = [{ ...it_('k', 'col-1', 'a0'), start: '10:00' }, it_('a', 'col-2', 'a1'), { ...it_('j', 'col-3', 'a9'), start: '08:00' }];
    expect(sortAllDay(list, (x) => x.late).map((x) => x.id)).toEqual(['j', 'k', 'a']);
    for (const [a, b] of [[list[0], list[1]], [list[1], list[2]], [list[2], list[0]]]) expect(Math.sign(compareAllDay(a, b))).toBe(Math.sign(compareInSection(a, b)));
  });

  it('the same order whatever order the items come in (load or insertion order, CAL-21)', () => {
    const list = [it_('d', 'col-3', 'a0'), it_('b', 'col-1', 'a5'), it_('c', 'col-2', 'a1'), it_('a', 'col-1', 'a2')];
    const want = sortAllDay(list, (x) => x.late).map((x) => x.id);
    for (const perm of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]]) {
      expect(sortAllDay(perm.map((i) => list[i]), (x) => x.late).map((x) => x.id)).toEqual(want);
    }
  });

  it('routine days stand after the day’s own items, in the same order among themselves', () => {
    const list = [it_('r2', 'col-1', 'a1', true), it_('own2', 'col-9', 'a0'), it_('r1', 'col-1', 'a0', true), it_('own1', 'col-3', 'a9')];
    expect(sortAllDay(list, (x) => x.late).map((x) => x.id)).toEqual(['own2', 'own1', 'r1', 'r2']);
  });

  it('the sorting group (KD6b-E1, E3): own items one group, range items one per range; routine days and clock times none', () => {
    expect(allDayGroupKey({}, false)).toBe('a');
    expect(allDayGroupKey({ timeRangeId: 'tr-vm' }, false)).toBe('r|tr-vm');
    expect(allDayGroupKey({ timeRangeId: 'tr-vm' }, true)).toBeNull();
    expect(allDayGroupKey({ start: '09:00' }, false)).toBeNull();
  });
});

describe('sortHourAllDay (r13-kf2, KD-E10 C): the hour view’s all-day row with the range items', () => {
  const RANGES = [
    { id: 'tr-abend', from: '18:00', to: '22:00' },
    { id: 'tr-vm', from: '08:00', to: '12:00' },
    { id: 'tr-nm', from: '13:00', to: '17:00' },
  ];
  const ranged = (id: string, columnId: string, sortKey: string, timeRangeId: string) => ({ id, columnId, sortKey, timeRangeId, late: false });

  it('the all-day items first (their own order, routine days after), then the range items by the range’s start', () => {
    const allDay = [it_('r1', 'col-1', 'a0', true), it_('d2', 'col-2', 'a0'), it_('d1', 'col-1', 'a5')];
    const inRange = [ranged('ab', 'col-1', 'a0', 'tr-abend'), ranged('nm', 'col-1', 'a0', 'tr-nm'), ranged('vm', 'col-3', 'a0', 'tr-vm')];
    expect(sortHourAllDay(allDay, inRange, (x) => x.late, RANGES).map((x) => x.id)).toEqual(['d2', 'd1', 'r1', 'vm', 'nm', 'ab']);
  });

  it('within a range the section’s order (board key, not the column), routine days first; an unknown range last', () => {
    const inRange = [
      ranged('b', 'col-1', 'a5', 'tr-vm'),
      ranged('a', 'col-3', 'a1', 'tr-vm'),
      // a routine day: its sortKey begins with a space (routineDays itemOf)
      ranged('rt', 'col-2', ' 0~rt-1', 'tr-vm'),
      ranged('lost', 'col-1', 'a0', 'tr-gone'),
      ranged('n', 'col-1', 'a0', 'tr-nm'),
    ];
    expect(sortHourAllDay([], inRange, (x) => x.late, RANGES).map((x) => x.id)).toEqual(['rt', 'a', 'b', 'n', 'lost']);
  });

  it('the same order whatever order items and ranges come in; equal starts by the end, then the id', () => {
    const ranges = [...RANGES, { id: 'tr-kurz', from: '08:00', to: '09:00' }];
    const inRange = [ranged('k', 'col-1', 'a0', 'tr-kurz'), ranged('v', 'col-1', 'a0', 'tr-vm'), ranged('x', 'col-1', 'a0', 'tr-abend')];
    const want = ['k', 'v', 'x'];
    expect(sortHourAllDay([], inRange, (x) => x.late, ranges).map((x) => x.id)).toEqual(want);
    expect(sortHourAllDay([], [...inRange].reverse(), (x) => x.late, [...ranges].reverse()).map((x) => x.id)).toEqual(want);
    // no range items: the plain all-day order (sortAllDay)
    const allDay = [it_('d2', 'col-2', 'a0'), it_('d1', 'col-1', 'a5')];
    expect(sortHourAllDay(allDay, [], (x) => x.late, ranges)).toEqual(sortAllDay(allDay, (x) => x.late));
  });
});

// r13-kf2 (Anf. 5a; R13-KF2-B1, B2): one rule for the range name below a range item's title – the row's height and the drawing
describe('hourRowMeta (r13-kf2): the range name line in the hour view’s all-day row', () => {
  const names = new Map([['tr-vm', 'Vormittag']]);
  const fits = () => true;

  it('a range item shows its range’s name as a line where the row has two lines or is open', () => {
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, 2, fits)).toEqual({ spoken: 'Vormittag', line: true });
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, 5, fits)).toEqual({ spoken: 'Vormittag', line: true });
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, undefined, fits)).toEqual({ spoken: 'Vormittag', line: true });
  });

  it('B2: a row of one line keeps the name only in the label – the block stays one line high', () => {
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, 1, fits)).toEqual({ spoken: 'Vormittag', line: false });
  });

  it('R14-ZZ-G2: a name that does not stand whole takes no line – „A…“ says nothing; it stays spoken', () => {
    const upTo = (chars: number) => (name: string) => name.length <= chars;
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, 3, upTo(9))).toEqual({ spoken: 'Vormittag', line: true });
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, 3, upTo(8))).toEqual({ spoken: 'Vormittag', line: false });
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, names, undefined, upTo(8))).toEqual({ spoken: 'Vormittag', line: false });
  });

  it('B1: no line for a lost range (CAL-23), an all-day item, a timed item or outside the hour view (no names)', () => {
    const none = { spoken: '', line: false };
    expect(hourRowMeta({ timeRangeId: 'tr-gone' }, names, 3, fits)).toEqual(none);
    expect(hourRowMeta({}, names, 3, fits)).toEqual(none);
    expect(hourRowMeta({ timeRangeId: 'tr-vm', start: '09:00' }, names, 3, fits)).toEqual(none);
    expect(hourRowMeta({ timeRangeId: 'tr-vm' }, undefined, 3, fits)).toEqual(none);
  });
});

describe('blockJoints (KV-16): a block that starts where another ends starts BLOCK_JOINT_PX lower', () => {
  const joints = (blocks: { id: string; startMin: number; endMin: number }[]) => {
    const packed = new Map(packOverlaps(blocks).map((p) => [p.id, p]));
    return [...blockJoints(blocks.map((b) => ({ ...b, ...packed.get(b.id)! })))].sort();
  };

  it('2 px; 09–10 and 10–11: the later one; a gap of 30 min: none', () => {
    expect(BLOCK_JOINT_PX).toBe(2);
    expect(joints([{ id: 'a', startMin: 540, endMin: 600 }, { id: 'b', startMin: 600, endMin: 660 }, { id: 'c', startMin: 690, endMin: 720 }])).toEqual(['b']);
  });

  it('a chain: every later one; side by side only where they stand over each other', () => {
    expect(joints([{ id: 'a', startMin: 540, endMin: 600 }, { id: 'b', startMin: 600, endMin: 660 }, { id: 'c', startMin: 660, endMin: 720 }])).toEqual(['b', 'c']);
    // a (9–10) left, x (9:30–10:30) right; b (10–11) packs into the left column under a: b touches a, not x
    expect(joints([{ id: 'a', startMin: 540, endMin: 600 }, { id: 'x', startMin: 570, endMin: 630 }, { id: 'b', startMin: 600, endMin: 660 }])).toEqual(['b']);
    // the right one ends at 10:30, y starts there in the left column of another cluster (full width): it stands under x too
    expect(joints([{ id: 'a', startMin: 540, endMin: 600 }, { id: 'x', startMin: 570, endMin: 630 }, { id: 'y', startMin: 630, endMin: 660 }])).toEqual(['y']);
  });
});
