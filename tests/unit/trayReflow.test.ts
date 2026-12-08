import { generateNKeysBetween } from 'fractional-indexing';
import { describe, expect, it } from 'vitest';

import { compareBySortKey, keyForInsert } from '../../src/core/domain/sortKeys';
import {
  chipAtPosition,
  MARK_LEAD,
  MARK_NONE,
  MARK_TRAIL,
  packCount,
  SORT_SCROLL_FOOT,
  SORT_SCROLL_GAP,
  SORT_SCROLL_HEAD,
  TRAY_FLOW,
  TRAY_STACK,
  trayCellIndex,
  trayMark,
  type TrayPackGeometry,
  trayPackGeometry,
  traySlotAt,
  traySlotStep,
  traySortScroll,
  trayShifts,
} from '../../src/core/layout/trayReflow';
import { mulberry32 } from '../../src/core/store/seed';

// r13-kd6a (Paket KD6a requirement 2): index and offset of sorting in the tray. The sidebar's column group is a stack with 6 px
// between its chips (Calendar.tsx sideGroup), the row at the top a flow with 6 px both ways (trayWrap).
const GAP = 6;
const DZ = 4;

/** A stack pack from chip heights: tops follow each other with GAP. */
function stack(heights: number[], width = 260): TrayPackGeometry {
  const ys: number[] = [];
  let y = 0;
  for (const h of heights) {
    ys.push(y);
    y += h + GAP;
  }
  return { kind: TRAY_STACK, xs: heights.map(() => 0), ys, ws: heights.map(() => width), hs: heights, count: heights.length, gap: GAP, width };
}

/** Independent oracle of a flow layout (CSS flex-wrap, row direction, one chip height): rectangles in the given order. */
function flowLayout(widths: number[], h: number, width: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let x = 0;
  let line = 0;
  let used = 0;
  for (const w of widths) {
    if (used > 0 && used + GAP + w > width) {
      line++;
      used = 0;
    }
    x = used === 0 ? 0 : used + GAP;
    out.push({ x, y: line * (h + GAP) });
    used = x + w;
  }
  return out;
}

function flow(widths: number[], width: number, h = 32): TrayPackGeometry {
  const rects = flowLayout(widths, h, width);
  return { kind: TRAY_FLOW, xs: rects.map((r) => r.x), ys: rects.map((r) => r.y), ws: widths, hs: widths.map(() => h), count: widths.length, gap: GAP, width };
}

/** The order after moving `src` to `dst`. */
function moved<T>(list: readonly T[], src: number, dst: number): T[] {
  const out = list.slice();
  const [it] = out.splice(src, 1);
  out.splice(dst, 0, it);
  return out;
}

describe('chipAtPosition', () => {
  it('is the permutation of moving the source from src to dst', () => {
    const list = [0, 1, 2, 3, 4];
    for (let src = 0; src < 5; src++) for (let dst = 0; dst < 5; dst++) expect(list.map((q) => chipAtPosition(q, src, dst))).toEqual(moved(list, src, dst));
  });
});

describe('trayShifts · stack (the sidebar group)', () => {
  it('moving the first chip to the end: the others close up by its height plus the gap, it takes the end', () => {
    const p = stack([32, 50, 32, 70]);
    const { dx, dy } = trayShifts(p, 0, 3);
    expect(dx).toEqual([0, 0, 0, 0]);
    expect(dy).toEqual([170, -38, -38, -38]);
  });

  it('moving the last chip to the top: the others move down by its height plus the gap', () => {
    const p = stack([32, 50, 32, 70]);
    expect(trayShifts(p, 3, 0).dy).toEqual([76, 76, 76, -132]);
  });

  it('every move gives the stacked layout of the new order (random heights)', () => {
    const rnd = mulberry32(7);
    for (let round = 0; round < 40; round++) {
      const n = 1 + Math.floor(rnd() * 8);
      const heights = Array.from({ length: n }, () => 32 + Math.floor(rnd() * 5) * 16);
      const p = stack(heights);
      for (let src = 0; src < n; src++) {
        for (let dst = 0; dst < n; dst++) {
          const { dy } = trayShifts(p, src, dst);
          const expected = stack(moved(heights, src, dst)).ys;
          const order = moved([...Array(n).keys()], src, dst);
          order.forEach((k, q) => expect(p.ys[k] + dy[k]).toBe(expected[q]));
        }
      }
    }
  });

  it('src = dst, a move outside the pack or a hole in a rectangle: all zeros', () => {
    const p = stack([32, 32, 32]);
    expect(trayShifts(p, 1, 1).dy).toEqual([0, 0, 0]);
    expect(trayShifts(p, 0, 3).dy).toEqual([0, 0, 0]);
    expect(trayShifts({ ...p, hs: [32, Number.NaN, 32] }, 0, 2).dy).toEqual([0, 0, 0]);
    expect(packCount({ ...p, ys: [0, 38] })).toBe(2);
  });
});

describe('trayShifts · flow (the row at the top)', () => {
  it('a short chip moved to the front re-wraps the lines', () => {
    // rest: line 1 = 100, 80; line 2 = 120, 60 (220 px wide)
    const p = flow([100, 80, 120, 60], 220);
    expect(Array.from(p.xs)).toEqual([0, 106, 0, 126]);
    const { dx, dy } = trayShifts(p, 3, 0);
    // new order 60, 100 | 80, 120
    expect(dx).toEqual([66, -106, 86, -126]);
    expect(dy).toEqual([0, 38, 0, -38]);
  });

  it('every move gives the flow layout of the new order (random widths, the oracle)', () => {
    const rnd = mulberry32(11);
    for (let round = 0; round < 40; round++) {
      const n = 1 + Math.floor(rnd() * 9);
      const widths = Array.from({ length: n }, () => 60 + Math.round(rnd() * 160));
      const width = 230 + Math.round(rnd() * 400);
      const p = flow(widths, width);
      for (let src = 0; src < n; src++) {
        for (let dst = 0; dst < n; dst++) {
          const { dx, dy } = trayShifts(p, src, dst);
          const expected = flowLayout(moved(widths, src, dst), 32, width);
          const order = moved([...Array(n).keys()], src, dst);
          order.forEach((k, q) => {
            expect(p.xs[k] + dx[k]).toBe(expected[q].x);
            expect(p.ys[k] + dy[k]).toBe(expected[q].y);
          });
        }
      }
    }
  });

  it('the phone strip (width Infinity) stays one line', () => {
    const p = flow([90, 120, 70], Number.POSITIVE_INFINITY);
    const { dx, dy } = trayShifts(p, 0, 2);
    expect(dy).toEqual([0, 0, 0]);
    expect(dx).toEqual([202, -96, -96]);
  });
});

describe('trayPackGeometry (rest rectangles from sizes)', () => {
  it('a stack: the tops follow each other with the gap, from the first chip', () => {
    const heights = [32, 50, 32, 70];
    const p = trayPackGeometry(TRAY_STACK, heights.map(() => 260), heights, GAP, 260);
    expect(Array.from(p.ys)).toEqual(stack(heights).ys);
    expect(Array.from(p.xs)).toEqual([0, 0, 0, 0]);
    expect(packCount(p)).toBe(4);
  });

  it('a flow: the same rectangles as the CSS oracle (random widths and container widths)', () => {
    const rnd = mulberry32(5);
    for (let round = 0; round < 60; round++) {
      const n = 1 + Math.floor(rnd() * 12);
      const widths = Array.from({ length: n }, () => 60 + Math.round(rnd() * 160));
      const width = 230 + Math.round(rnd() * 500);
      const p = trayPackGeometry(TRAY_FLOW, widths, widths.map(() => 32), GAP, width);
      const expected = flowLayout(widths, 32, width);
      expected.forEach((r, k) => {
        expect(p.xs[k]).toBe(r.x);
        expect(p.ys[k]).toBe(r.y);
      });
    }
  });

  it('the strip (width Infinity) is one line', () => {
    const p = trayPackGeometry(TRAY_FLOW, [90, 120, 70], [44, 44, 44], GAP, Number.POSITIVE_INFINITY);
    expect(Array.from(p.xs)).toEqual([0, 96, 222]);
    expect(Array.from(p.ys)).toEqual([0, 0, 0]);
  });

  it('a chip without a size yet makes the pack unusable (no sorting until all reported)', () => {
    const p = trayPackGeometry(TRAY_STACK, [260, Number.NaN, 260], [32, 32, 32], GAP, 260);
    expect(packCount(p)).toBe(0);
    // a flow whose container width is not measured yet
    expect(packCount(trayPackGeometry(TRAY_FLOW, [90, 90], [32, 32], GAP, Number.NaN))).toBe(0);
    expect(traySlotAt(p, [], [], 0, 0, 3, 0, 0, 900, DZ)).toBe(0);
    expect(trayShifts(p, 0, 2).dy).toEqual([0, 0, 0]);
  });
});

/** The slot for a point, with the shifts of the current slot, until it stands (what the controller does frame by frame). */
function settle(p: TrayPackGeometry, src: number, lo: number, hi: number, current: number, cx: number, cy: number): number {
  let slot = current;
  for (let i = 0; i < 4; i++) {
    const { dx, dy } = trayShifts(p, src, slot);
    const next = traySlotAt(p, dx, dy, src, lo, hi, slot, cx, cy, DZ);
    if (next === slot) return slot;
    slot = next;
  }
  throw new Error(`slot does not settle at (${cx}, ${cy})`);
}

describe('traySlotAt · stack', () => {
  const p = stack([32, 32, 32, 32]);
  const rest = { dx: [0, 0, 0, 0], dy: [0, 0, 0, 0] };

  it('at the lift the point over the source keeps its slot; past a neighbour’s middle plus the dead zone it takes that place', () => {
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 16, DZ)).toBe(0);
    // the middle of chip 1 is at 54: until 58 the slot stays 0, beyond it is 1
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 57, DZ)).toBe(0);
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 59, DZ)).toBe(1);
    // below the last chip (bottom 146) within the band: the end; above the first: the start
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 166, DZ)).toBe(3);
    expect(traySlotAt(p, rest.dx, rest.dy, 3, 0, 4, 3, 100, -20, DZ)).toBe(0);
  });

  it('beyond the group’s band (over the next group of the sidebar, R13-KD6A-B2) the chip stays at its place; the band’s edge has the dead zone', () => {
    // the band reaches the source's height plus the gap (38) past the last chip's bottom (146): 4 px less while the chip is shown
    // at its own slot, 4 px more while it is shown elsewhere – no swinging at the edge
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 146 + 33, DZ)).toBe(3);
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 146 + 35, DZ)).toBe(0);
    const end = trayShifts(p, 0, 3);
    expect(traySlotAt(p, end.dx, end.dy, 0, 0, 4, 3, 100, 146 + 41, DZ)).toBe(3);
    expect(traySlotAt(p, end.dx, end.dy, 0, 0, 4, 3, 100, 146 + 43, DZ)).toBe(0);
    expect(traySlotAt(p, rest.dx, rest.dy, 3, 0, 4, 3, 100, -900, DZ)).toBe(3);
    expect(traySlotAt(p, rest.dx, rest.dy, 0, 0, 4, 0, 100, 900, DZ)).toBe(0);
  });

  // Sammelrunde Los 1.0.2-D (R14-KR2-B4): a name of two lines at the touch – the finger held over the group's own head sorts to the front
  it('the group’s own head belongs to the band: held over it the chip goes to the front, whatever the head’s height; below it nothing changes', () => {
    const chips = stack([44, 44, 44, 44]);
    const z = [0, 0, 0, 0];
    for (const head of [68, 86]) {
      const q = { ...chips, head };
      // over the whole head (its top lies head + 6 above the first chip), up to the dead zone
      for (const cy of [-10, -50, -head + 20, -(head + GAP) + DZ + 1]) expect(traySlotAt(q, z, z, 3, 0, 4, 3, 100, cy, DZ), `head ${head}, ${cy}`).toBe(0);
      expect(traySlotAt(q, z, z, 3, 0, 4, 3, 100, -(head + GAP) + DZ - 1, DZ), 'over the group above').toBe(3);
      // shown in front it stays there 4 px longer – no swinging at the edge
      const front = trayShifts(q, 3, 0);
      expect(traySlotAt(q, front.dx, front.dy, 3, 0, 4, 0, 100, -(head + GAP) - DZ + 1, DZ)).toBe(0);
      expect(traySlotAt(q, front.dx, front.dy, 3, 0, 4, 0, 100, -(head + GAP) - DZ - 1, DZ)).toBe(3);
      // the group's end is the one without a head
      for (const cy of [194 + 45, 194 + 47]) expect(traySlotAt(q, z, z, 0, 0, 4, 0, 100, cy, DZ)).toBe(traySlotAt(chips, z, z, 0, 0, 4, 0, 100, cy, DZ));
    }
    // a head lower than the source: the source's height as before
    expect(traySlotAt({ ...chips, head: 30 }, z, z, 3, 0, 4, 3, 100, -45, DZ)).toBe(0);
    expect(traySlotAt({ ...chips, head: 30 }, z, z, 3, 0, 4, 3, 100, -47, DZ)).toBe(3);
  });

  it('a 1-px sweep down and up moves the slot one step at a time, monotone, and never swings', () => {
    const heights = [32, 64, 32, 48, 32];
    const q = stack(heights);
    const bottom = q.ys[4] + heights[4];
    for (const src of [0, 2, 4]) {
      // from the top (the point jumps there once), then 1 px at a time
      let slot = settle(q, src, 0, 5, src, 50, -20);
      expect(slot).toBe(0);
      const seen: number[] = [slot];
      for (let y = -20; y <= bottom + 20; y++) {
        const next = settle(q, src, 0, 5, slot, 50, y);
        expect(Math.abs(next - slot)).toBeLessThanOrEqual(1);
        expect(next).toBeGreaterThanOrEqual(slot);
        slot = next;
        if (seen[seen.length - 1] !== slot) seen.push(slot);
      }
      expect(slot).toBe(4);
      for (let y = bottom + 20; y >= -20; y--) {
        const next = settle(q, src, 0, 5, slot, 50, y);
        expect(next).toBeLessThanOrEqual(slot);
        slot = next;
      }
      expect(slot).toBe(0);
    }
  });

  it('an unusable pack or a source outside the group keeps the source', () => {
    expect(traySlotAt({ ...p, ys: [0, Number.NaN, 76, 114] }, rest.dx, rest.dy, 0, 0, 4, 0, 100, 900, DZ)).toBe(0);
    expect(traySlotAt(p, rest.dx, rest.dy, 2, 0, 2, 2, 100, 900, DZ)).toBe(2);
  });
});

describe('traySlotAt · flow (groups side by side)', () => {
  // two groups in one row: [0, 2) and [2, 5); 300 px wide → line 1 = 100, 80, 90; line 2 = 120, 70
  const p = flow([100, 80, 90, 120, 70], 300);

  it('the slot stays inside the source’s group, whatever the point', () => {
    const z = [0, 0, 0, 0, 0];
    expect(Array.from(p.ys)).toEqual([0, 0, 0, 38, 38]);
    // far before everything: the group's first slot, never one of the other group
    expect(traySlotAt(p, z, z, 3, 2, 5, 3, -50, -50, DZ)).toBe(2);
    // far after everything: the group's last slot
    expect(traySlotAt(p, z, z, 2, 2, 5, 2, 900, 900, DZ)).toBe(4);
  });

  it('within a line the middle in x decides, a line below counts as after', () => {
    const z = [0, 0, 0, 0, 0];
    // source 4 (70 px, line 2 at 126); point right of the middle of chip 3 (line 2, middle 60) → after it; on line 1 right of
    // chip 2's middle (237) but not of 3's (line 2) → slot 3
    expect(traySlotAt(p, z, z, 4, 2, 5, 4, 100, 54, DZ)).toBe(4);
    expect(traySlotAt(p, z, z, 4, 2, 5, 4, 20, 54, DZ)).toBe(3);
    expect(traySlotAt(p, z, z, 4, 2, 5, 4, 250, 16, DZ)).toBe(3);
    expect(traySlotAt(p, z, z, 4, 2, 5, 4, 200, 16, DZ)).toBe(2);
  });

  it('a sweep along both lines settles everywhere (no swinging at line ends) and ends at the group’s ends', () => {
    for (const src of [2, 3, 4]) {
      let slot = src;
      for (let y = -10; y <= 80; y += 3) for (let x = -10; x <= 320; x += 5) slot = settle(p, src, 2, 5, slot, x, y);
      expect(slot).toBe(4);
      for (let y = 80; y >= -10; y -= 3) for (let x = 320; x >= -10; x -= 5) slot = settle(p, src, 2, 5, slot, x, y);
      expect(slot).toBe(2);
    }
  });
});

describe('trayMark (the insertion mark beside the landing place)', () => {
  it('a stack: drawn down the mark stands before the landing place, drawn up after it, one step = its height plus the gap', () => {
    const p = stack([32, 48, 32, 32]);
    expect(trayMark(p, 0, 2, trayShifts(p, 0, 2).dx)).toEqual({ mark: MARK_LEAD, markShift: 38 });
    expect(trayMark(p, 1, 0, trayShifts(p, 1, 0).dx)).toEqual({ mark: MARK_TRAIL, markShift: 54 });
    expect(trayMark(p, 2, 2, trayShifts(p, 2, 2).dx)).toEqual({ mark: MARK_NONE, markShift: 0 });
    expect(trayMark({ ...p, ys: [0, Number.NaN, 0, 0] }, 0, 2, [0, 0, 0, 0]).mark).toBe(MARK_NONE);
  });

  it('a flow: never outside the container – at a line’s start the mark goes after the landing place, at a full line’s end before it', () => {
    // 300 px wide: line 1 = 100, 80, 90 (ends at 282); line 2 = 120, 70
    const p = flow([100, 80, 90, 120, 70], 300);
    // chip 4 (70) drawn to the front of line 2 (slot 3): left, so after it – fine there
    expect(trayMark(p, 4, 3, trayShifts(p, 4, 3).dx).mark).toBe(MARK_TRAIL);
    // chip 3 (120) drawn right to slot 4: before its landing place (x 76 on line 2) – fine
    expect(trayMark(p, 3, 4, trayShifts(p, 3, 4).dx).mark).toBe(MARK_LEAD);
    // chip 1 (80) drawn left to slot 0 starts line 1, after it is room: trailing
    expect(trayMark(p, 1, 0, trayShifts(p, 1, 0).dx).mark).toBe(MARK_TRAIL);
    // chip 0 (100) drawn right to slot 2: lands at x 182 and ends at 282 – neither a line's start nor its end, leading stays
    expect(trayMark(p, 0, 2, trayShifts(p, 0, 2).dx).mark).toBe(MARK_LEAD);
    // chip 3 (120) drawn right to the very front of a new line would be cut off before it: a pack where the landing place starts line 2
    const q = flow([100, 100, 80, 60], 300);
    // order after 0 → 3: 100, 80, 60, 100 → line 1 = 100, 80, 60 (ends at 252), the moved chip starts line 2 at x 0
    expect(trayMark(q, 0, 3, trayShifts(q, 0, 3).dx).mark).toBe(MARK_TRAIL);
    // drawn left to the end of a full line: the trailing mark would stand past the edge, it goes before
    const r = flow([100, 100, 90, 40], 300);
    // order after 3 → 2: 100, 100, 40, 90 → line 1 = 100, 100, 40 (ends at 252) → 90 does not fit: line 2; the moved 40 ends line 1
    // at 252 + 6 + 2 < 300: room – trailing stays; with width 254 it ends the line: leading
    expect(trayMark(r, 3, 2, trayShifts(r, 3, 2).dx).mark).toBe(MARK_TRAIL);
    const rTight = flow([100, 100, 90, 40], 254);
    expect(trayMark(rTight, 3, 2, trayShifts(rTight, 3, 2).dx).mark).toBe(MARK_LEAD);
    // the strip (one line, width Infinity): at its start the mark goes after the chip
    const strip = flow([80, 80, 80], Number.POSITIVE_INFINITY);
    expect(trayMark(strip, 2, 0, trayShifts(strip, 2, 0).dx)).toEqual({ mark: MARK_TRAIL, markShift: 86 });
    expect(trayMark(strip, 1, 0, trayShifts(strip, 1, 0).dx).mark).toBe(MARK_TRAIL);
  });
});

describe('traySortScroll (r14-kr2: the auto-scroll ends with the sorting chip’s own group)', () => {
  // twenty chips of 32 px: the group is 20 × 38 − 6 = 754 px high; the list shows 100 … 500
  const p = stack(Array.from({ length: 20 }, () => 32));
  const go = (originY: number, scroll: number, next: number) => traySortScroll(p, 0, 20, originY, 100, 500, scroll, next);

  it('inside a long group it scrolls as wanted, down and up', () => {
    expect(go(160, 0, 12)).toBe(12);
    expect(go(-40, 200, 190)).toBe(190);
  });

  it('down no further than the group’s end with the list’s padding under it', () => {
    // the end stands at originY + 754; it may come up to 500 − 16
    const originY = 500 - SORT_SCROLL_FOOT - 754 + 5;
    expect(go(originY, 300, 340)).toBe(305);
    expect(go(originY - 5, 300, 340)).toBe(300);
    // a short group whose end is in view already: not at all
    expect(traySortScroll(stack([32, 32]), 0, 2, 160, 100, 500, 0, 20)).toBe(0);
  });

  it('up no further than the group’s head', () => {
    const originY = 100 + SORT_SCROLL_HEAD - 7;
    expect(go(originY, 300, 250)).toBe(293);
    expect(go(originY + 7, 300, 250)).toBe(300);
  });

  // R14-KR2-B1: 46 px with the mouse, 68 at the touch, 82 there with a name of two lines (a fixed 76 cut it)
  it('the head as measured: whole in view with its gap, whatever its height', () => {
    for (const head of [46, 64, 68, 82]) {
      const pack = { ...p, head };
      const up = (originY: number, scroll: number, next: number) => traySortScroll(pack, 0, 20, originY, 100, 500, scroll, next);
      // scrolled as far up as it goes, the first chip stands at 100 + head + gap
      expect(up(100, 300, 0)).toBe(300 - head - SORT_SCROLL_GAP);
      expect(up(100 + head + SORT_SCROLL_GAP, 300, 250)).toBe(300);
      expect(head + SORT_SCROLL_GAP).toBeGreaterThanOrEqual(head + 6);
    }
  });

  it('the geometry carries the head once it is measured', () => {
    expect(trayPackGeometry(TRAY_STACK, [200], [32], 6, Number.NaN, 68).head).toBe(68);
    expect('head' in trayPackGeometry(TRAY_STACK, [200], [32], 6, Number.NaN)).toBe(false);
  });

  it('never the other way round (a list scrolled past the group stays where it is)', () => {
    expect(go(-900, 600, 620)).toBe(600);
    expect(go(400, 600, 580)).toBe(600);
  });

  it('a flow and an unusable pack scroll as before', () => {
    const row = flow([100, 100], 300);
    expect(traySortScroll(row, 0, 2, 160, 100, 500, 0, 20)).toBe(20);
    const hole = { ...p, ys: Array.from(p.ys, (y, k) => (k === 3 ? Number.NaN : y)) };
    expect(traySortScroll(hole, 0, 20, -900, 100, 500, 0, 20)).toBe(20);
    expect(traySortScroll(p, 5, 25, -900, 100, 500, 0, 20)).toBe(20);
  });
});

describe('traySlotStep (the keyboard)', () => {
  it('one place earlier or later within the group, at its ends it stays', () => {
    expect(traySlotStep(3, 2, 5, -1)).toBe(2);
    expect(traySlotStep(2, 2, 5, -1)).toBe(2);
    expect(traySlotStep(3, 2, 5, 1)).toBe(4);
    expect(traySlotStep(4, 2, 5, 1)).toBe(4);
  });
});

describe('trayCellIndex (the drop in the board cell)', () => {
  // the board cell: a, P (placed on a day), b, c, Q (hidden as done); the tray shows a, b, c
  const cellOf = (without: string) => ['a', 'P', 'b', 'c', 'Q'].filter((id) => id !== without);
  const group = ['a', 'b', 'c'];

  it('the chip lands right before the group’s chip that follows it in the new order, at the cell’s end without one', () => {
    // a after b: before c → P, b, a, c, Q
    expect(trayCellIndex(cellOf('a'), group, 0, 1)).toBe(2);
    // c to the front: before a → c, a, P, b, Q
    expect(trayCellIndex(cellOf('c'), group, 2, 0)).toBe(0);
    // a to the end: after everything → P, b, c, Q, a
    expect(trayCellIndex(cellOf('a'), group, 0, 2)).toBe(4);
    // a successor missing from the cell (stale): the end
    expect(trayCellIndex(['P', 'Q'], group, 0, 0)).toBe(2);
  });

  it('with keyForInsert the board cell shows the tray’s new order, the hidden items keep their order (random cells)', () => {
    const rnd = mulberry32(6061);
    for (let run = 0; run < 300; run++) {
      const n = 2 + Math.floor(rnd() * 8);
      const keys = generateNKeysBetween(null, null, n);
      // some cells carry duplicate keys (an old blemish keyForInsert heals)
      if (rnd() < 0.2 && n > 2) keys[1] = keys[0];
      const cell = keys.map((sortKey, k) => ({ id: `i${k}`, sortKey, shown: rnd() < 0.6 }));
      const ordered = cell.slice().sort(compareBySortKey);
      const shown = ordered.filter((i) => i.shown).map((i) => i.id);
      if (shown.length < 2) continue;
      const from = Math.floor(rnd() * shown.length);
      const to = Math.floor(rnd() * shown.length);
      const id = shown[from];
      const rest = ordered.filter((i) => i.id !== id);
      const { sortKey, rekey } = keyForInsert(rest, trayCellIndex(rest.map((i) => i.id), shown, from, to));
      const after = ordered.map((i) => {
        const patch = rekey.find((r) => r.itemId === i.id);
        return { ...i, sortKey: i.id === id ? sortKey : patch ? (patch.after.sortKey as string) : i.sortKey };
      });
      const board = after.slice().sort(compareBySortKey);
      expect(board.filter((i) => i.shown).map((i) => i.id)).toEqual(moved(shown, from, to));
      const hidden = (list: typeof ordered) => list.filter((i) => !i.shown).map((i) => i.id);
      expect(hidden(board)).toEqual(hidden(ordered));
    }
  });
});
