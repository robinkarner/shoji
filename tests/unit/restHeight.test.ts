// r13-kh1 (KH1-E2 to KH1-E4): the rest height of a board card – which layouts have it, what it raises (the places of a plain cell,
// never a cell with frames), that the drag's landing starts from the card's own height (liftHeight) and that cardHeightOtherMeta
// read back from a raised height would count wrong (the reason the lift never does).

import { describe, expect, it } from 'vitest';

import { computeBoardLayout, type BoardLayoutInput } from '../../src/core/layout/boardLayout';
import { layoutCell, SLOT_MIN_H } from '../../src/core/layout/cellColumns';
import { cardHeight, cardHeightOtherMeta, DENSITY } from '../../src/core/layout/density';
import { landHeight } from '../../src/core/layout/landHeight';
import { isRaised, liftHeight, restHeight, shownHeight } from '../../src/core/layout/restHeight';
import { layoutRow, moveItemInRows } from '../../src/core/layout/relayoutWorklet';

const R1 = cardHeight(1, true, 'compact');

describe('restHeight: only in large layouts (KH1-E2), the value from the density (KH1-E4)', () => {
  it('R1 = one title line with a meta line in the density „kompakt“ (48 px today)', () => {
    expect(R1).toBe(48);
    expect(restHeight({ density: 'compact', finePointer: true, windowWidth: 1440 })).toBe(R1);
    expect(restHeight({ density: 'compact', finePointer: true, windowWidth: 1024 })).toBe(R1);
  });

  it('none below 1024 px, at the touch (also with „kompakt“ chosen) and in the density „komfortabel“', () => {
    expect(restHeight({ density: 'compact', finePointer: true, windowWidth: 1023 })).toBe(0);
    expect(restHeight({ density: 'compact', finePointer: true, windowWidth: 900 })).toBe(0);
    expect(restHeight({ density: 'compact', finePointer: false, windowWidth: 1440 })).toBe(0);
    expect(restHeight({ density: 'comfortable', finePointer: true, windowWidth: 1440 })).toBe(0);
    expect(restHeight({ density: 'comfortable', finePointer: false, windowWidth: 820 })).toBe(0);
  });

  it('shownHeight raises to the rest height, never lowers; isRaised tells which cards', () => {
    expect(shownHeight(32, R1)).toBe(48);
    expect(shownHeight(48, R1)).toBe(48);
    expect(shownHeight(66, R1)).toBe(66);
    expect(shownHeight(32, 0)).toBe(32);
    expect(isRaised(32, R1)).toBe(true);
    expect(isRaised(48, R1)).toBe(false);
    expect(isRaised(32, 0)).toBe(false);
  });
});

describe('layoutCell: a plain cell raises its places, a cell with frames keeps the cards’ own heights', () => {
  const gap = DENSITY.compact.cardGap;

  it('plain cell: every place at least R1, stacked with the card gap', () => {
    const r = layoutCell([32, 48, 66, 32], 300, 2, gap, 8, undefined, undefined, 0, 0, -1, SLOT_MIN_H, 0, undefined, R1);
    expect(r.heights).toEqual([48, 48, 66, 48]);
    for (let i = 1; i < r.ys.length; i++) expect(r.ys[i]).toBe(r.ys[i - 1] + r.heights[i - 1] + gap);
    expect(r.cellHeight).toBe(8 + 48 + gap + 48 + gap + 66 + gap + 48 + 8 + 8);
  });

  it('without a rest height nothing changes (small layouts: ± 0 px)', () => {
    const a = layoutCell([32, 48, 66], 300, 2, gap);
    const b = layoutCell([32, 48, 66], 300, 2, gap, 8, undefined, undefined, 0, 0, -1, SLOT_MIN_H, 0, undefined, 0);
    expect(b).toEqual(a);
    expect(a.heights).toEqual([32, 48, 66]);
  });

  it('a cell with frames („Allgemein“ included) ignores the rest height', () => {
    const sections = [1, 1, 1];
    const a = layoutCell([32, 32, 32], 480, 2, gap, 8, sections);
    const b = layoutCell([32, 32, 32], 480, 2, gap, 8, sections, undefined, 0, 0, -1, SLOT_MIN_H, 0, undefined, R1);
    expect(b).toEqual(a);
    expect(b.heights).toEqual([32, 32, 32]);
  });
});

/** Two weeks, a plain column and one with two compartments (frames). */
function input(rest: number): BoardLayoutInput {
  return {
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: 'compact',
    settings: { stdColumnWidth: 300, maxSubColumns: 2 },
    columns: [{ id: 'plain' }, { id: 'framed' }],
    slotMinHeights: { framed: [SLOT_MIN_H, SLOT_MIN_H] },
    weeks: [
      {
        week: '2026-W41',
        cells: {
          plain: [
            { id: 'p1', titleLines: 1, hasMeta: false },
            { id: 'p2', titleLines: 1, hasMeta: true },
          ],
          framed: [
            { id: 'f1', titleLines: 1, hasMeta: false },
            { id: 'f2', titleLines: 1, hasMeta: false },
          ],
        },
        sections: { framed: [1, 0, 1] },
      },
    ],
    restHeight: rest,
  };
}

describe('the board: models keep the cards’ own heights, the places show the rest height', () => {
  it('slots of the plain cell raised, the framed cell as before; the models natural', () => {
    const before = computeBoardLayout(input(0));
    const after = computeBoardLayout(input(R1));
    const slot = (l: typeof after, c: number, id: string) => l.rows[0].cells[c].slots.find((s) => s.itemId === id)!;
    expect(slot(after, 0, 'p1').height).toBe(48);
    expect(slot(before, 0, 'p1').height).toBe(32);
    expect(slot(after, 1, 'f1')).toEqual(slot(before, 1, 'f1'));
    expect(after.rows[0].cells[1]).toEqual(before.rows[0].cells[1]);
    expect(after.models[0].cells[0].heights).toEqual([32, 48]);
  });

  it('the gap of a card dragged from a framed cell into the plain one is raised there, its own height in a frame', () => {
    const base = computeBoardLayout(input(R1));
    const p = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: DENSITY.compact.rowMinHeight, cardGap: DENSITY.compact.cardGap, restH: R1 };
    // f1 (32 px, in the first frame) into the plain cell at the end
    const into = moveItemInRows(base.models, { itemId: 'f1', height: 32, fromWeek: '2026-W41', fromColumnId: 'framed', toWeek: '2026-W41', toColumnId: 'plain', toIndex: 2 });
    const row = layoutRow(into[0], p);
    expect(row.cells[0].heights).toEqual([48, 48, 48]);
    // p1 (32 own, 48 shown) into the framed cell's second frame: its own height there
    const back = moveItemInRows(base.models, { itemId: 'p1', height: 32, fromWeek: '2026-W41', fromColumnId: 'plain', toWeek: '2026-W41', toColumnId: 'framed', toSection: 1, toIndex: 0 });
    expect(layoutRow(back[0], p).cells[1].heights).toEqual([32, 32, 32]);
  });
});

describe('liftHeight: the lift starts from the card’s own height, never the raised one (KH1 requirement 4)', () => {
  it('reads the model at the card’s place', () => {
    const base = computeBoardLayout(input(R1));
    expect(liftHeight(base.models, 0, 0, 0, 48)).toBe(32);
    expect(liftHeight(base.models, 0, 0, 1, 48)).toBe(48);
    // no such card: the shown height
    expect(liftHeight(base.models, 0, 0, 5, 48)).toBe(48);
    expect(liftHeight(base.models, 3, 0, 0, 40)).toBe(40);
  });

  it('cardHeightOtherMeta from a raised 48 px would count a card without meta line as two lines – from its own 32 px it is right', () => {
    // the trap: 48 px without a meta line read back as two title lines → 66 with the line
    expect(cardHeightOtherMeta(48, false, 'compact')).toBe(66);
    // the card's own height: one line → 48 with the line
    expect(cardHeightOtherMeta(32, false, 'compact')).toBe(48);
    // landing in a day's compartment (it gets its date): the gap is the card with the line, 48, not 66
    const own = liftHeight(computeBoardLayout(input(R1)).models, 0, 0, 0, 48);
    const meta = { fixed: false, day: 0, labelColumn: '' };
    expect(landHeight(own, cardHeightOtherMeta(own, false, 'compact'), false, meta, 'framed', [1, 0], 0)).toBe(48);
    // and with no line after the drop into a plain cell: its own 32, which the layout raises to 48 again
    expect(landHeight(own, cardHeightOtherMeta(own, false, 'compact'), false, meta, 'plain', undefined, 0)).toBe(32);
  });
});
