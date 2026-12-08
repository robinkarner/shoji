// r14-ws (Robin N266, E36): the chosen card's week step – where it lies in two layouts, and the scroll at the end of the step,
// reckoned with the layout after the change (core/layout/weekStep); the step's curve (core/physics/springs weekStepEase).

import { describe, expect, it } from 'vitest';

import type { BoardLayout } from '../../src/core/layout/boardLayout';
import { FAB_SIZE, FAB_TOAST_GAP } from '../../src/core/layout/fabCorner';
import { keyEndsWeekStep, REVEAL_BOTTOM, REVEAL_TOP, revealScrollY, slotBoxOf, weekStepBottomRoom, weekStepOf, weekStepScroll } from '../../src/core/layout/weekStep';
import { WEEK_STEP_MS, weekStepEase } from '../../src/core/physics/springs';

/** A board of rows 100 px high (one column at x 88, two cards per cell at y 8 and 64), the chosen card `c` in `week`. */
function board(week: string, rowHeights: Record<string, number> = {}): BoardLayout {
  const weeks = ['2026-W40', '2026-W41', '2026-W42', '2026-W43'];
  let top = 0;
  const rows = weeks.map((w) => {
    const height = rowHeights[w] ?? 100;
    const slots = [{ itemId: `n-${w}`, x: 8, y: 8, width: 200, height: 48 }];
    if (w === week) slots.push({ itemId: 'c', x: 8, y: 64, width: 200, height: 48 });
    const row = { week: w, top, height, cells: [{ columnId: 'col', subColumns: 1, slots, height }] };
    top += height;
    return row;
  });
  return { kwColumnWidth: 88, columnWidth: 280, gap: 8, cellX: [88], contentWidth: 368, overflow: false, rows, totalHeight: top, models: [] } as unknown as BoardLayout;
}

describe('slotBoxOf', () => {
  it('the card in its row: row top plus slot, left edge from the cell plus the slot, its week', () => {
    expect(slotBoxOf(board('2026-W41'), 'c')).toEqual({ top: 100 + 64, height: 48, left: 88 + 8, width: 200, week: '2026-W41' });
  });
  it('undefined for a card the layout does not hold', () => {
    expect(slotBoxOf(board('2026-W41'), 'gone')).toBeUndefined();
  });
});

describe('weekStepOf', () => {
  it('a card in another week of the new layout: its boxes before and after', () => {
    const step = weekStepOf(board('2026-W41'), board('2026-W42'), 'c');
    expect(step?.from).toMatchObject({ week: '2026-W41', top: 164 });
    expect(step?.to).toMatchObject({ week: '2026-W42', top: 264 });
  });
  it('none for the same layout, the same week, a card missing in either layout', () => {
    const a = board('2026-W41');
    expect(weekStepOf(a, a, 'c')).toBeUndefined();
    expect(weekStepOf(a, board('2026-W41', { '2026-W40': 120 }), 'c')).toBeUndefined();
    expect(weekStepOf(a, board('2026-W42'), 'other')).toBeUndefined();
  });
  it('reckons with the new layout: rows that change their height move the new place (E36 5)', () => {
    const step = weekStepOf(board('2026-W41'), board('2026-W42', { '2026-W41': 60, '2026-W42': 160 }), 'c');
    // W40 100 + W41 60 → W42 begins at 160, the card at 64 in it
    expect(step?.to.top).toBe(160 + 64);
  });
});

describe('weekStepScroll', () => {
  const box = (top: number, height = 48) => ({ top, height });
  it('in view: the board stays where the content stays (base), also 8 px under the heads or just above the foot (E36 2)', () => {
    expect(weekStepScroll(box(300), 200, 600, 5000)).toBe(200);
    expect(weekStepScroll(box(208), 200, 600, 5000)).toBe(200);
    expect(weekStepScroll(box(200 + 600 - 48), 200, 600, 5000)).toBe(200);
  });
  it('below the view: just so far that its foot stands REVEAL_BOTTOM above the foot of the view (E36 3)', () => {
    const y = weekStepScroll(box(900), 200, 600, 5000);
    expect(900 + 48 - (y + 600)).toBe(-REVEAL_BOTTOM);
  });
  it('a foot 1 px under the view counts as leaving it', () => {
    expect(weekStepScroll(box(200 + 600 - 47), 200, 600, 5000)).toBe(200 + 600 - 47 + 48 + REVEAL_BOTTOM - 600);
  });
  it('above the view: its top REVEAL_TOP under the heads (E36 3)', () => {
    expect(weekStepScroll(box(150), 200, 600, 5000)).toBe(150 - REVEAL_TOP);
  });
  it('step by step: each further step below only so far again', () => {
    let y = 200;
    for (const top of [900, 1000, 1100]) {
      y = weekStepScroll(box(top), y, 600, 5000);
      expect(top + 48 + REVEAL_BOTTOM - y).toBe(600);
    }
  });
  it('a card taller than the view keeps its top in view', () => {
    expect(weekStepScroll(box(1000, 900), 200, 600, 5000)).toBe(1000 - REVEAL_TOP);
  });
  it('held within 0 … maxScroll', () => {
    expect(weekStepScroll(box(4900), 200, 600, 4000)).toBe(4000);
    expect(weekStepScroll(box(5), 200, 600, 4000)).toBe(0);
  });
  it('judged at the base: a scroll the reading anchor moved is where „in view“ is decided', () => {
    // the content above moved up by 40 (base 160): the view is 160 … 760, the card at 780 lies below it – fixed at the foot
    expect(weekStepScroll(box(780), 160, 600, 5000)).toBe(780 + 48 + REVEAL_BOTTOM - 600);
    expect(weekStepScroll(box(500), 160, 600, 5000)).toBe(160);
  });
});

describe('weekStepBottomRoom (Nachbesserung, R14-WS-G2)', () => {
  it('with the mouse REVEAL_BOTTOM', () => {
    expect(weekStepBottomRoom(false, 0)).toBe(REVEAL_BOTTOM);
    expect(weekStepBottomRoom(false, 34)).toBe(REVEAL_BOTTOM);
  });
  it('at the touch clear above the floating pair: its foot (16, or the safe area) plus its height plus the toast gap', () => {
    expect(weekStepBottomRoom(true, 0)).toBe(16 + FAB_SIZE + FAB_TOAST_GAP);
    expect(weekStepBottomRoom(true, 20)).toBe(20 + FAB_SIZE + FAB_TOAST_GAP);
    expect(weekStepBottomRoom(true, 0)).toBeGreaterThan(REVEAL_BOTTOM);
  });
  it('weekStepScroll fixes the foot with that room', () => {
    const room = weekStepBottomRoom(true, 0);
    const y = weekStepScroll({ top: 900, height: 48 }, 200, 600, 5000, room);
    expect(y + 600 - (900 + 48)).toBe(room);
  });
});

describe('keyEndsWeekStep (Nachbesserung, R14-WS-B1)', () => {
  const k = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  it('keys that scroll the board end the glide', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']) expect(keyEndsWeekStep(k(key))).toBe(true);
    expect(keyEndsWeekStep(k(' ', { shiftKey: true }))).toBe(true);
  });
  it('the own steps of the board and lone modifiers do not: Strg/⌘+Umschalt+Pfeil, Strg/⌘+Z/Y, Control, Shift, Meta', () => {
    expect(keyEndsWeekStep(k('ArrowDown', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(keyEndsWeekStep(k('ArrowUp', { metaKey: true, shiftKey: true }))).toBe(false);
    expect(keyEndsWeekStep(k('z', { ctrlKey: true }))).toBe(false);
    expect(keyEndsWeekStep(k('Z', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(keyEndsWeekStep(k('y', { ctrlKey: true }))).toBe(false);
    for (const key of ['Control', 'Shift', 'Meta', 'Alt']) expect(keyEndsWeekStep(k(key, { ctrlKey: key === 'Control', shiftKey: key === 'Shift' }))).toBe(false);
  });
  it('letters and Tab do not', () => {
    expect(keyEndsWeekStep(k('d'))).toBe(false);
    expect(keyEndsWeekStep(k('Tab'))).toBe(false);
  });
});

describe('revealScrollY (the reveal of a selection, the keyboard lift)', () => {
  it('in view with its room: undefined; else the smallest scroll with REVEAL_TOP and REVEAL_BOTTOM', () => {
    expect(revealScrollY({ top: 300, height: 48 }, 200, 600, 5000)).toBeUndefined();
    expect(revealScrollY({ top: 210, height: 48 }, 200, 600, 5000)).toBe(210 - REVEAL_TOP);
    expect(revealScrollY({ top: 800, height: 48 }, 200, 600, 5000)).toBe(800 + 48 + REVEAL_BOTTOM - 600);
    expect(revealScrollY({ top: 4990, height: 48 }, 200, 600, 5000)).toBe(5000 - 600);
  });
});

describe('weekStepEase', () => {
  it('0 at the start, 1 at the end, held outside (a frame timed before the start stays at 0)', () => {
    expect(weekStepEase(0)).toBe(0);
    expect(weekStepEase(1)).toBe(1);
    expect(weekStepEase(-0.2)).toBe(0);
    expect(weekStepEase(1.5)).toBe(1);
  });
  it('rises without overshoot', () => {
    let last = 0;
    for (let i = 1; i <= 100; i++) {
      const p = weekStepEase(i / 100);
      expect(p).toBeGreaterThanOrEqual(last);
      expect(p).toBeLessThanOrEqual(1);
      last = p;
    }
  });
  it('one frame of 60 Hz covers at most 20 % of the way (the rule of the board against jumps, P07N-B1)', () => {
    const frame = (1000 / 60) / WEEK_STEP_MS;
    let worst = 0;
    for (let t = 0; t + frame <= 1; t += 0.001) worst = Math.max(worst, weekStepEase(t + frame) - weekStepEase(t));
    expect(worst).toBeLessThanOrEqual(0.2);
  });
  it('160 to 200 ms (E36 1): at rest after WEEK_STEP_MS', () => {
    expect(WEEK_STEP_MS).toBeGreaterThanOrEqual(160);
    expect(WEEK_STEP_MS).toBeLessThanOrEqual(200);
  });
});
