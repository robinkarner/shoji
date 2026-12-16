// r12s/p07, Prüfung 1 (P07-B7): where two board layouts start to differ – the reading anchor corrects the scroll only for
// changes above the top edge of the view.

import { describe, expect, it } from 'vitest';

import { type BoardLayoutInput, type CardMeasure, computeBoardLayout } from '../../src/core/layout/boardLayout';
import { layoutChangeTop, selectionAnchorTop } from '../../src/core/layout/layoutChange';

function measures(ids: string[], lines = 1): CardMeasure[] {
  return ids.map((id) => ({ id, titleLines: lines, hasMeta: false }));
}

const base: BoardLayoutInput = {
  viewportWidth: 1440,
  viewportHeight: 900,
  inspectorWidth: 0,
  density: 'compact',
  settings: { stdColumnWidth: 300, maxSubColumns: 2 },
  columns: [{ id: 'c1' }, { id: 'c2' }],
  weeks: [
    { week: '2026-W40', cells: { c1: measures(['a', 'b', 'c', 'd']), c2: measures(['e']) } },
    { week: '2026-W41', cells: { c1: measures(['f', 'g']), c2: measures(['h', 'i', 'j']) } },
    { week: '2026-W42', cells: { c1: measures(['k']), c2: [] } },
  ],
};

function withCells(week: string, cells: Record<string, CardMeasure[]>, input: BoardLayoutInput = base): BoardLayoutInput {
  return { ...input, weeks: input.weeks.map((w) => (w.week === week ? { week, cells } : w)) };
}

describe('layoutChangeTop', () => {
  const prev = computeBoardLayout(base);

  it('the same geometry: no change (Infinity), also for a new but equal layout object', () => {
    expect(layoutChangeTop(prev, prev)).toBe(Infinity);
    expect(layoutChangeTop(prev, computeBoardLayout(base))).toBe(Infinity);
  });

  it('a card leaves a week: the change starts at its place – the cards above it and the weeks above stay', () => {
    // KW 40, first column: c leaves (a, b stay where they are)
    const next = computeBoardLayout(withCells('2026-W40', { c1: measures(['a', 'b', 'd']), c2: measures(['e']) }));
    const c = prev.rows[0].cells[0].slots[2];
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[0].top + c.y);
    expect(layoutChangeTop(prev, next)).toBeGreaterThan(prev.rows[0].cells[0].slots[1].y);
  });

  it('a change in a later week starts there: the earlier weeks are unchanged', () => {
    const next = computeBoardLayout(withCells('2026-W41', { c1: measures(['f', 'g']), c2: measures(['h', 'j']) }));
    const i = prev.rows[1].cells[1].slots[1];
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[1].top + i.y);
  });

  it('the first change counts – in whichever column and week it is', () => {
    let input = withCells('2026-W41', { c1: measures(['f']), c2: measures(['h', 'i', 'j']) });
    input = withCells('2026-W40', { c1: measures(['a', 'b', 'c', 'd']), c2: measures(['e', 'x']) }, input);
    const next = computeBoardLayout(input);
    // x is added below e in KW 40
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[0].top + next.rows[0].cells[1].slots[1].y);
  });

  it('a card added at the end of a cell: the change starts at the new card', () => {
    const next = computeBoardLayout(withCells('2026-W42', { c1: measures(['k', 'l']), c2: [] }));
    expect(layoutChangeTop(prev, next)).toBe(next.rows[2].top + next.rows[2].cells[0].slots[1].y);
  });

  it('a taller title (more lines) changes from that card on', () => {
    const next = computeBoardLayout(withCells('2026-W40', { c1: [...measures(['a']), ...measures(['b'], 3), ...measures(['c', 'd'])], c2: measures(['e']) }));
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[0].top + prev.rows[0].cells[0].slots[1].y);
  });

  it('two sub-columns: from the first changed slot on, the highest of the later slots counts', () => {
    const wide: BoardLayoutInput = { ...base, settings: { stdColumnWidth: 600, maxSubColumns: 2 }, columns: [{ id: 'c1' }] };
    const four = withCells('2026-W40', { c1: measures(['a', 'b', 'c', 'd']) }, wide);
    const p = computeBoardLayout(four);
    expect(p.rows[0].cells[0].subColumns).toBe(2);
    const n = computeBoardLayout(withCells('2026-W40', { c1: measures(['a', 'c', 'd']) }, wide));
    const ys = [...p.rows[0].cells[0].slots.slice(1), ...n.rows[0].cells[0].slots.slice(1)].map((s) => s.y);
    expect(layoutChangeTop(p, n)).toBe(p.rows[0].top + Math.min(...ys));
  });

  it('other column widths, left edges or weeks: everything may reflow (0)', () => {
    expect(layoutChangeTop(prev, computeBoardLayout({ ...base, inspectorWidth: 900 }))).toBe(0);
    expect(layoutChangeTop(prev, computeBoardLayout({ ...base, weeks: base.weeks.slice(1) }))).toBe(0);
    expect(layoutChangeTop(prev, computeBoardLayout({ ...base, columns: [{ id: 'c2' }, { id: 'c1' }] }))).toBe(prev.rows[0].top);
  });

  it('same cards, another row height (the cell footer): the change sits at the bottom of the row', () => {
    const next = computeBoardLayout({ ...base, cellFooter: 80 });
    const r = prev.rows.findIndex((row, i) => row.height !== next.rows[i].height);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[r].top + Math.min(prev.rows[r].height, next.rows[r].height));
  });

  it('a row that starts elsewhere although nothing above it changed is a change at its top', () => {
    const next = computeBoardLayout(base);
    next.rows[1] = { ...next.rows[1], top: next.rows[1].top + 5 };
    expect(layoutChangeTop(prev, next)).toBe(prev.rows[1].top);
  });
});

// Nachbesserung r14-sl1 (R14-SL1-G4; G4 „Ruhe“): the board's reading anchor with a chosen card in view – a week flush under the
// heads stays flush where the card stays wholly in view (the panel opening beside the board left 18–20 px of the week before)
describe('selectionAnchorTop (R14-SL1-G4)', () => {
  it('flush before, the card wholly in view at the new top: the week stays flush', () => {
    // the top week at 1200 → 1290 after the relayout; the card 1500 → 1610 (it moved 110, the week 90): flush 1290, not 1310
    expect(selectionAnchorTop(1200, 800, { top: 1500, height: 80 }, { top: 1610, height: 90 }, 1290)).toBe(1290);
  });

  it('the card would leave the view at the flush top: it keeps its spot (Runde 11)', () => {
    expect(selectionAnchorTop(1200, 800, { top: 1900, height: 80 }, { top: 2150, height: 90 }, 1290)).toBe(1200 + 2150 - 1900);
  });

  it('not flush before (no flush top): the card keeps its spot, never above 0', () => {
    expect(selectionAnchorTop(1210, 800, { top: 1500, height: 80 }, { top: 1610, height: 90 })).toBe(1320);
    expect(selectionAnchorTop(10, 800, { top: 100, height: 80 }, { top: 40, height: 80 })).toBe(0);
  });
});
