// r14-na (Auftrag runde14-1.0.2-teil-a, Paket NA Anf. 1 and 4 (a); R14-L1; Robin N222 „Schlitzer“): the width the board hyphenates
// and counts a card's title with equals the width the card draws it in, for every kind of section – a compartment's frame, a
// project's stage, „Allgemein“ below the frames, a cell without compartments (one and two sub-columns), a routine's week item –,
// from one function (boardTitleWidth: sectionSlotWidth, the layout's own, and the card's insets). The board's layout lays the card
// out (computeBoardLayout → slot width); the card draws its title in that width less border, paddings, the checkbox and the
// routine signs' reserve (CardView: cardTextWidth, routineTitleWidth). And at the widths of the profile „voll“, where the cards in
// the stage column draw their titles in 60 px (820 × 1180) and 50 px (1180 × 820), the card's face hyphenates (hyphenFloor
// 'wraps'): the cause of R14-L1 was not a second width (the probe measured both equal) but the 60-px floor of the views that cut.

import { describe, expect, it } from 'vitest';

import type { ColumnSlotMode, Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { cardTextWidth } from '../../src/core/layout/cardCheckbox';
import { CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, layoutCell, sectionSlotWidth, SLOT_MIN_H } from '../../src/core/layout/cellColumns';
import { hyphenFloor, MIN_TEXT_WIDTH } from '../../src/core/layout/hyphenation';
import { boardTitleWidth, type RoutineShape, routineTitleWidth } from '../../src/core/layout/routineCard';

const W = '2026-W53';
const m = (id: string): CardMeasure => ({ id, titleLines: 2, hasMeta: true });

/** A routine's week item without points whose `Repeat` takes 18 px beside the title (signsExtra). */
const ROUTINE: RoutineShape = { rows: 0, points: false, days: false, live: false, flame: false, goalChars: 0, signsExtra: 18, rowSigns: 0, metaSigns: false };

type Kind = 'fach' | 'stufe' | 'allgemein' | 'zelle';

interface Case {
  kind: Kind;
  id: string;
  columnId: Id;
  inFrame: boolean;
  sectionCount: number;
}

/**
 * A board with every kind of section: c1 without compartments (three cards: two sub-columns where the column is wide enough), c2
 * with two compartments (two cards in the first, one in the second) and two cards in „Allgemein“, c3 a project with two stages
 * (one and two cards).
 */
function board(viewportWidth: number, viewportHeight: number, touch: boolean, stdColumnWidth: number, inspectorWidth = 0): { input: BoardLayoutInput; cases: Case[] } {
  const columns: { id: Id; slotMode?: ColumnSlotMode }[] = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3', slotMode: 'stages' }];
  const frame = touch ? 38 : SLOT_MIN_H;
  const input: BoardLayoutInput = {
    viewportWidth,
    viewportHeight,
    inspectorWidth,
    density: touch ? 'comfortable' : 'compact',
    settings: { stdColumnWidth, maxSubColumns: 2 },
    columns,
    cellFooter: touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    slotMinHeights: { c2: [frame, frame], c3: [frame, frame] },
    weeks: [
      {
        week: W,
        cells: { c1: [m('z1'), m('z2'), m('z3')], c2: [m('f1'), m('f2'), m('f3'), m('a1'), m('a2')], c3: [m('s1'), m('s2'), m('s3')] },
        sections: { c2: [2, 1, 2], c3: [1, 2, 0] },
      },
    ],
  };
  const cases: Case[] = [
    ...['z1', 'z2', 'z3'].map((id) => ({ kind: 'zelle' as const, id, columnId: 'c1', inFrame: false, sectionCount: 3 })),
    { kind: 'fach', id: 'f1', columnId: 'c2', inFrame: true, sectionCount: 2 },
    { kind: 'fach', id: 'f2', columnId: 'c2', inFrame: true, sectionCount: 2 },
    { kind: 'fach', id: 'f3', columnId: 'c2', inFrame: true, sectionCount: 1 },
    { kind: 'allgemein', id: 'a1', columnId: 'c2', inFrame: false, sectionCount: 2 },
    { kind: 'allgemein', id: 'a2', columnId: 'c2', inFrame: false, sectionCount: 2 },
    { kind: 'stufe', id: 's1', columnId: 'c3', inFrame: true, sectionCount: 1 },
    { kind: 'stufe', id: 's2', columnId: 'c3', inFrame: true, sectionCount: 2 },
    { kind: 'stufe', id: 's3', columnId: 'c3', inFrame: true, sectionCount: 2 },
  ];
  return { input, cases };
}

/** The formats of the order (Anf. 4 (a)): 820 × 1180 and 1180 × 820 touch, 1024 × 768 and 1440 × 900 mouse; 1440 with the details. */
const FORMATS = [
  { name: '820t', w: 820, h: 1180, touch: true, inspector: 0 },
  { name: '1180t', w: 1180, h: 820, touch: true, inspector: 0 },
  { name: '1024', w: 1024, h: 768, touch: false, inspector: 0 },
  { name: '1440', w: 1440, h: 900, touch: false, inspector: 0 },
  { name: '1440 mit Leiste', w: 1440, h: 900, touch: false, inspector: 380 },
];

describe('boardTitleWidth: the title width the board hyphenates with = the width the card draws (R14-L1)', () => {
  for (const f of FORMATS) {
    for (const std of [160, 240, 300, 480]) {
      it(`${f.name}, Spaltenbreite ${std}: Fach, Stufe, „Allgemein“, Zelle ohne Fächer und Routine`, () => {
        const { input, cases } = board(f.w, f.h, f.touch, std, f.inspector);
        const layout = computeBoardLayout(input);
        const row = layout.rows[0];
        const seen = new Set<Kind>();
        for (const c of cases) {
          const cell = row.cells[input.columns.findIndex((col) => col.id === c.columnId)];
          const slot = cell.slots.find((s) => s.itemId === c.id);
          expect(slot, c.id).toBeDefined();
          // the card's place: the layout's width is the measuring function's
          expect(slot!.width, `${c.kind} ${c.id}: Platz`).toBe(sectionSlotWidth(layout.columnWidth, c.inFrame, c.sectionCount, 2));
          // the title: hyphenated with (board) = drawn in (card), task and routine alike
          expect(boardTitleWidth(layout.columnWidth, c.inFrame, c.sectionCount, 2, undefined), `${c.kind} ${c.id}: Titel`).toBe(cardTextWidth(slot!.width));
          expect(boardTitleWidth(layout.columnWidth, c.inFrame, c.sectionCount, 2, ROUTINE), `${c.kind} ${c.id}: Routine`).toBe(routineTitleWidth(slot!.width, ROUTINE));
          seen.add(c.kind);
        }
        expect([...seen].sort()).toEqual(['allgemein', 'fach', 'stufe', 'zelle']);
      });
    }
  }

  it('a frame is narrower than a plain cell of the same column by the hollow, the label strip and the inset (16 px) – the only difference', () => {
    for (const cellWidth of [160, 200, 240, 300]) {
      expect(boardTitleWidth(cellWidth, false, 1, 2, undefined) - boardTitleWidth(cellWidth, true, 1, 2, undefined)).toBe(16);
    }
  });

  it('layoutCell: every card of every section has the width of sectionSlotWidth (one function, no second composition)', () => {
    for (const cellWidth of [150, 188, 300, 467, 468, 520]) {
      const sections = [2, 1, 0, 3];
      const cell = layoutCell([40, 40, 40, 40, 40, 40], cellWidth, 2, 8, undefined, sections);
      let k = 0;
      sections.forEach((count, s) => {
        const inFrame = s < sections.length - 1;
        for (let i = 0; i < count; i++, k++) expect(cell.widths[k], `${cellWidth}/${s}/${i}`).toBe(sectionSlotWidth(cellWidth, inFrame, count, 2));
      });
      const plain = layoutCell([40, 40, 40], cellWidth, 2, 8);
      for (const w of plain.widths) expect(w).toBe(sectionSlotWidth(cellWidth, false, 3, 2));
    }
  });

  // the probe of r14-na (.werkstatt/r19/r14-na/probe-l1-vorher.log): with the 8 columns of „voll“ a plain card is 152 px at
  // 1180 × 820 and 162 px at 820 × 1180 (columns 168 and 178), its title 66 and 76 px; a card in a stage 136 and 146, its title 50
  // and 60 – the drawn widths the probe read from the page. r14-ks (E22, L-78): without the mobile web's grip the same columns give
  // the title 29 px more (reserve 32 instead of 61) – the floor of the card face still holds for the narrowest stage title
  it('the stage column of a 168/178-px column: titles of 79 and 89 px without the grip – a card face hyphenates at every width (hyphenFloor)', () => {
    expect([168, 178].map((col) => boardTitleWidth(col, true, 1, 2, undefined))).toEqual([79, 89]);
    expect([168, 178].map((col) => boardTitleWidth(col, false, 1, 2, undefined))).toEqual([95, 105]);
    expect(hyphenFloor('wraps')).toBeLessThan(MIN_TEXT_WIDTH);
    expect(hyphenFloor('wraps')).toBeLessThan(hyphenFloor('cuts'));
  });
});
