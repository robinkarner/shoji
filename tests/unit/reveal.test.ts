// r12s/p07n (Prüfung 2, P07-B9/B11): cards that appear in a board that already shows their neighbours fade in once their place
// is free – which cards appear, how far their neighbours (and the row's foot) still have to go, and when the reflow spring
// has brought them closer than the room between two cards. The spring model is Reanimated's withSpring from rest.

import { describe, expect, it } from 'vitest';

import { type BoardLayoutInput, type CardMeasure, computeBoardLayout } from '../../src/core/layout/boardLayout';
import { appearingIds, revealDelayMs, revealIds, revealTravel } from '../../src/core/layout/reveal';
import { SPRINGS, type SpringParams, springOffsetAt, springWithinMs } from '../../src/core/physics/springs';

function measures(ids: string[], lines = 1): CardMeasure[] {
  return ids.map((id) => ({ id, titleLines: lines, hasMeta: false }));
}

const base: BoardLayoutInput = {
  viewportWidth: 1440,
  viewportHeight: 900,
  inspectorWidth: 0,
  density: 'compact',
  // G-E4: the fixture's columns at the standard width (columnFill 1; they fill the board since 1.1-WN)
  settings: { stdColumnWidth: 300, maxSubColumns: 2, columnFill: 1 },
  columns: [{ id: 'c1' }, { id: 'c2' }],
  weeks: [
    { week: '2026-W40', cells: { c1: measures(['a', 'c']), c2: measures(['e']) } },
    { week: '2026-W41', cells: { c1: measures(['f', 'g']), c2: measures(['h']) } },
    { week: '2026-W42', cells: { c1: measures(['k']), c2: [] } },
  ],
};

function withCells(week: string, cells: Record<string, CardMeasure[]>, input: BoardLayoutInput = base): BoardLayoutInput {
  return { ...input, weeks: input.weeks.map((w) => (w.week === week ? { week, cells } : w)) };
}

/** Numeric reference: integrate m·x'' = −k·x − c·x' from x = 1, v = 0 in small steps (semi-implicit Euler). */
function integrate(p: SpringParams, ms: number): number {
  const dt = 1e-5;
  let x = 1;
  let v = 0;
  for (let t = 0; t < ms / 1000; t += dt) {
    v += ((-p.stiffness * x - p.damping * v) / p.mass) * dt;
    x += v * dt;
  }
  return x;
}

describe('springOffsetAt (Reanimated withSpring from rest)', () => {
  it('starts at the whole way and follows the spring equation (under-damped reflow); ζ ≥ 1 takes the critically damped form', () => {
    expect(springOffsetAt(SPRINGS.reflow, 0)).toBe(1);
    const omega = Math.sqrt(SPRINGS.toggle.stiffness / SPRINGS.toggle.mass);
    for (const ms of [10, 40, 80, 120]) {
      expect(springOffsetAt(SPRINGS.reflow, ms)).toBeCloseTo(integrate(SPRINGS.reflow, ms), 3);
      // the toggle spring is a hair over-damped (ζ 1.002); Reanimated then uses (1 + ω₀t)·e^(−ω₀t) – so do we
      const t = ms / 1000;
      expect(springOffsetAt(SPRINGS.toggle, ms)).toBeCloseTo((1 + omega * t) * Math.exp(-omega * t), 10);
      expect(springOffsetAt(SPRINGS.toggle, ms)).toBeCloseTo(integrate(SPRINGS.toggle, ms), 2);
    }
  });

  it('the under-damped reflow spring overshoots a little (below 1 %), the toggle spring never', () => {
    let low = 1;
    for (let ms = 0; ms < 400; ms++) low = Math.min(low, springOffsetAt(SPRINGS.reflow, ms));
    expect(low).toBeLessThan(0);
    expect(low).toBeGreaterThan(-0.01);
    for (let ms = 0; ms < 400; ms++) expect(springOffsetAt(SPRINGS.toggle, ms)).toBeGreaterThanOrEqual(0);
  });

  it('stops on the target like Reanimated once the energy left is at most energyThreshold (1e-4: ≈ 1 % of the way)', () => {
    let stop = -1;
    for (let ms = 0; ms < 1000 && stop < 0; ms++) if (springOffsetAt(SPRINGS.reflow, ms) === 0) stop = ms;
    // reflow: ≈ 210 ms by the rough settleMs, the energy stop a little later
    expect(stop).toBeGreaterThan(200);
    expect(stop).toBeLessThan(260);
    expect(Math.abs(springOffsetAt(SPRINGS.reflow, stop - 1))).toBeLessThan(0.02);
  });
});

describe('springWithinMs', () => {
  it('first time from which the spring stays within the tolerance for good – overshoot included', () => {
    const t = springWithinMs(SPRINGS.reflow, 0.05);
    expect(Math.abs(springOffsetAt(SPRINGS.reflow, t - 1))).toBeGreaterThan(0.05);
    for (let ms = t; ms < 600; ms++) expect(Math.abs(springOffsetAt(SPRINGS.reflow, ms))).toBeLessThanOrEqual(0.05);
  });

  it('tighter tolerance → later, never past the stop; tolerance ≥ 1 → at once', () => {
    expect(springWithinMs(SPRINGS.reflow, 0.2)).toBeLessThan(springWithinMs(SPRINGS.reflow, 0.05));
    expect(springWithinMs(SPRINGS.reflow, 0.05)).toBeLessThan(springWithinMs(SPRINGS.reflow, 0.005));
    expect(springWithinMs(SPRINGS.reflow, 0)).toBeLessThan(260);
    expect(springWithinMs(SPRINGS.reflow, 1)).toBe(0);
  });
});

describe('appearingIds', () => {
  const prev = computeBoardLayout(base);

  it('the cards the next layout shows and the previous one does not (a card coming back, the done ones shown again)', () => {
    const next = computeBoardLayout(withCells('2026-W40', { c1: measures(['a', 'b', 'c']), c2: measures(['e', 'x']) }));
    expect([...appearingIds(prev, next)].sort()).toEqual(['b', 'x']);
  });

  it('a card that moves to another week or column is not appearing; one that leaves neither', () => {
    const moved = computeBoardLayout(withCells('2026-W42', { c1: measures(['k']), c2: measures(['a']) }, withCells('2026-W40', { c1: measures(['c']), c2: measures(['e']) })));
    expect(appearingIds(prev, moved).size).toBe(0);
  });

  it('skip leaves out a fresh card („+ Element“ opens its title at once)', () => {
    const next = computeBoardLayout(withCells('2026-W41', { c1: measures(['f', 'g', 'new']), c2: measures(['h', 'back']) }));
    expect([...appearingIds(prev, next, (id) => id === 'new')]).toEqual(['back']);
  });
});

describe('revealIds (P07N-B3)', () => {
  const prev = computeBoardLayout(base);

  it('the appearing cards and the ones that move to another week (their new row mounts them fresh); a move within the row not', () => {
    // „a“ goes from KW 40 to KW 42 (Rückgängig of a move, „Woche vor“), „b“ comes back, „h“ changes column within KW 41
    const next = computeBoardLayout(
      withCells('2026-W42', { c1: measures(['k']), c2: measures(['a']) }, withCells('2026-W41', { c1: measures(['f', 'g', 'h']), c2: [] }, withCells('2026-W40', { c1: measures(['b', 'c']), c2: measures(['e']) }))),
    );
    expect([...revealIds(prev, next)].sort()).toEqual(['a', 'b']);
  });

  it('skip leaves out a fresh, a dropped or the keyboard-lifted card', () => {
    const next = computeBoardLayout(withCells('2026-W42', { c1: measures(['k']), c2: measures(['a']) }, withCells('2026-W40', { c1: measures(['c']), c2: measures(['e']) })));
    expect([...revealIds(prev, next)]).toEqual(['a']);
    expect(revealIds(prev, next, (id) => id === 'a').size).toBe(0);
  });

  it('nothing moved, nothing new: empty', () => {
    expect(revealIds(prev, computeBoardLayout(base)).size).toBe(0);
  });
});

describe('revealTravel', () => {
  const prev = computeBoardLayout(base);
  const all = { top: 0, bottom: 10_000 };

  it('one card comes back above two others: they move down by its height plus the gap – the longest way', () => {
    const next = computeBoardLayout(withCells('2026-W41', { c1: measures(['b', 'f', 'g']), c2: measures(['h']) }));
    const added = next.rows[1].cells[0].slots[0];
    const travel = revealTravel(prev, next, new Set(['b']), all.top, all.bottom);
    // f and g move by the new card plus one gap; the row grows by the same amount
    expect(travel).toBeCloseTo(next.rows[1].cells[0].slots[1].y - prev.rows[1].cells[0].slots[0].y, 5);
    expect(travel).toBeGreaterThan(added.height);
    expect(travel).toBeCloseTo(next.rows[1].height - prev.rows[1].height, 5);
  });

  it('a card coming back at the end of the tallest cell: nobody moves, but the row and its „+ Element“ strip grow', () => {
    const next = computeBoardLayout(withCells('2026-W41', { c1: measures(['f', 'g', 'z']), c2: measures(['h']) }));
    const travel = revealTravel(prev, next, new Set(['z']), all.top, all.bottom);
    expect(travel).toBe(next.rows[1].height - prev.rows[1].height);
    expect(travel).toBeGreaterThan(0);
  });

  it('only rows that hold an appearing card count, and only in view; nothing appearing → 0', () => {
    const next = computeBoardLayout(withCells('2026-W41', { c1: measures(['b', 'f', 'g']), c2: measures(['h']) }));
    expect(revealTravel(prev, next, new Set(), all.top, all.bottom)).toBe(0);
    const row = next.rows[1];
    // the view ends above the row / starts below it
    expect(revealTravel(prev, next, new Set(['b']), 0, row.top)).toBe(0);
    expect(revealTravel(prev, next, new Set(['b']), row.top + row.height, 10_000)).toBe(0);
    expect(revealTravel(prev, next, new Set(['b']), row.top + 1, row.top + 2)).toBeGreaterThan(0);
  });

  it('a second sub-column (more cards in the cell): the cards also move sideways and narrow – the widest edge way counts', () => {
    const wide: BoardLayoutInput = { ...base, settings: { stdColumnWidth: 520, maxSubColumns: 2, columnFill: 1 } };
    const p = computeBoardLayout(withCells('2026-W41', { c1: measures(['f']), c2: measures(['h']) }, wide));
    const n = computeBoardLayout(withCells('2026-W41', { c1: measures(['f', 'b']), c2: measures(['h']) }, wide));
    expect(n.rows[1].cells[0].subColumns).toBe(2);
    const was = p.rows[1].cells[0].slots[0];
    const now = n.rows[1].cells[0].slots[0];
    // f stays at the left, but its right edge moves in by the width it loses
    expect(revealTravel(p, n, new Set(['b']), all.top, all.bottom)).toBeGreaterThanOrEqual(was.width - now.width);
  });
});

describe('revealDelayMs', () => {
  it('a way shorter than the room: at once; else when the spring stays closer than the room', () => {
    expect(revealDelayMs(5, 6, SPRINGS.reflow)).toBe(0);
    const d = revealDelayMs(154, 6, SPRINGS.reflow);
    expect(Math.abs(springOffsetAt(SPRINGS.reflow, d)) * 154).toBeLessThanOrEqual(6);
    expect(Math.abs(springOffsetAt(SPRINGS.reflow, d - 1)) * 154).toBeGreaterThan(6);
  });

  it('a longer way waits longer, but never past the spring’s stop: with the fade (99 % ≈ 157 ms) within 400 ms', () => {
    expect(revealDelayMs(608, 6, SPRINGS.reflow)).toBeGreaterThan(revealDelayMs(154, 6, SPRINGS.reflow));
    let fade99 = 0;
    while (Math.abs(springOffsetAt(SPRINGS.toggle, fade99)) > 0.01) fade99++;
    for (const travel of [154, 608, 1500, 10_000]) expect(revealDelayMs(travel, 6, SPRINGS.reflow) + fade99).toBeLessThanOrEqual(400);
  });

  it('no room at all: until the spring stops', () => {
    expect(revealDelayMs(100, 0, SPRINGS.reflow)).toBe(springWithinMs(SPRINGS.reflow, 0));
  });
});
