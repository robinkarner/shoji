// The tray's groups (r14-kr2, Auftrag runde14-1.0.2-teil-d Paket KR2 Abnahme (a), E57 (3); Robin N310): columns with elements first,
// then those without, each in the order of the columns; a filter leaves one column.

import { describe, expect, it } from 'vitest';

import type { Column } from '../../src/core/domain/types';
import { trayGroupsOf, TRAY_REVEAL_EDGE, TRAY_REVEAL_MARGIN, trayRevealY } from '../../src/core/layout/trayGroups';

const column = (id: string): Column => ({ id, name: id, colorKey: 'blue', order: 0 }) as unknown as Column;
const COLUMNS = ['a', 'b', 'c', 'd'].map(column);
const item = (id: string, columnId: string) => ({ id, columnId });
const shape = (g: ReturnType<typeof trayGroupsOf>) => ({ filled: g.filled.map((x) => [x.column.id, x.items.map((i) => (i as unknown as { id: string }).id)]), empty: g.empty.map((c) => c.id) });

describe('trayGroupsOf (r14-kr2, E57)', () => {
  it('columns with elements first, then those without, each in the order of the columns', () => {
    const g = trayGroupsOf(COLUMNS, [item('1', 'b'), item('2', 'd'), item('3', 'b')], 'all');
    expect(shape(g)).toEqual({ filled: [['b', ['1', '3']], ['d', ['2']]], empty: ['a', 'c'] });
  });

  it('the elements keep the order they come in', () => {
    const g = trayGroupsOf(COLUMNS, [item('2', 'a'), item('1', 'a')], 'all');
    expect(shape(g).filled).toEqual([['a', ['2', '1']]]);
  });

  it('nothing in the tray: every column, all of them empty', () => {
    expect(shape(trayGroupsOf(COLUMNS, [], 'all'))).toEqual({ filled: [], empty: ['a', 'b', 'c', 'd'] });
  });

  it('every column has elements: none is empty', () => {
    expect(shape(trayGroupsOf(COLUMNS, COLUMNS.map((c) => item(`i-${c.id}`, c.id)), 'all')).empty).toEqual([]);
  });

  it('a filter on one column: only this one, filled or empty', () => {
    expect(shape(trayGroupsOf(COLUMNS, [item('1', 'b')], 'b'))).toEqual({ filled: [['b', ['1']]], empty: [] });
    expect(shape(trayGroupsOf(COLUMNS, [], 'c'))).toEqual({ filled: [], empty: ['c'] });
  });

  it('a column that is not shown has no group', () => {
    expect(shape(trayGroupsOf(COLUMNS.slice(0, 2), [item('1', 'd')], 'all'))).toEqual({ filled: [], empty: ['a', 'b'] });
    expect(shape(trayGroupsOf(COLUMNS.slice(0, 2), [], 'd'))).toEqual({ filled: [], empty: [] });
  });

  it('a lifted element of another column than the filter’s keeps its group (its chip stays mounted while it is dragged)', () => {
    expect(shape(trayGroupsOf(COLUMNS, [item('lifted', 'd')], 'a'))).toEqual({ filled: [['d', ['lifted']]], empty: ['a'] });
  });

  it('a column that fills during a drag never changes the order of the filled groups before it', () => {
    const before = trayGroupsOf(COLUMNS, [item('lifted', 'c')], 'all');
    const after = trayGroupsOf(COLUMNS, [item('lifted', 'c'), item('new', 'a')], 'all');
    expect(shape(before).filled.map((f) => f[0])).toEqual(['c']);
    expect(shape(after).filled.map((f) => f[0])).toEqual(['a', 'c']);
    expect(shape(after).empty).toEqual(['b', 'd']);
  });
});

describe('trayRevealY (r14-kr2): a new chip comes into view', () => {
  const chip = (top: number) => ({ top, height: 32 });
  /** The head of the group the chip at `top` is the first of: `height` px, then the 6-px gap. */
  const headOf = (top: number, height: number) => ({ top: top - 6 - height, height });
  /** A long group: its head far above the chip. */
  const far = { top: -2000, height: 46 };

  it('whole in view, also at an edge: the list stays', () => {
    for (const head of [null, far]) {
      expect(trayRevealY(chip(0), head, 0, 400)).toBeNull();
      expect(trayRevealY(chip(368), head, 0, 400)).toBeNull();
      expect(trayRevealY(chip(500), head, 500, 400)).toBeNull();
    }
  });

  it('above the view: down to it with the chip before it, never above the list’s start', () => {
    expect(trayRevealY(chip(300), far, 900, 400)).toBe(300 - TRAY_REVEAL_MARGIN);
    expect(trayRevealY(chip(46), far, 900, 400)).toBe(0);
  });

  it('below the view or cut at its end: up into it with room under it', () => {
    expect(trayRevealY(chip(900), far, 0, 400)).toBe(900 + 32 + TRAY_REVEAL_MARGIN - 400);
    expect(trayRevealY(chip(390), null, 0, 400)).toBe(390 + 32 + TRAY_REVEAL_MARGIN - 400);
  });

  // R14-KR2-B1: the head 46 px with the mouse, 68 at the touch, 18 more with a name of two lines
  for (const head of [46, 64, 68, 82]) {
    it(`a group’s first chip with a head of ${head} px: the whole head comes into view with it`, () => {
      // above the view
      const up = trayRevealY(chip(1000), headOf(1000, head), 3000, 400);
      expect(up).toBe(1000 - 6 - head - TRAY_REVEAL_EDGE);
      // the chip in view already, its head cut by the list’s upper edge
      expect(trayRevealY(chip(1000), headOf(1000, head), 1000 - 20, 400)).toBe(up);
      // below the view
      const down = trayRevealY(chip(2000), headOf(2000, head), 0, 400) as number;
      expect(down).toBe(2000 + 32 + TRAY_REVEAL_MARGIN - 400);
      expect(2000 - 6 - head).toBeGreaterThanOrEqual(down);
      // both in view: the list stays
      expect(trayRevealY(chip(1000), headOf(1000, head), 1000 - 6 - head, 400)).toBeNull();
    });
  }

  it('a view too low for the head and the chip with its room: from the head’s top', () => {
    expect(trayRevealY(chip(2000), headOf(2000, 68), 0, 130)).toBe(2000 - 6 - 68 - TRAY_REVEAL_EDGE);
  });

  it('a list without a height (closed): nothing', () => {
    expect(trayRevealY(chip(900), null, 0, 0)).toBeNull();
  });
});
