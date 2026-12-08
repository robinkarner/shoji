// r12c/p16b2 (Auftrag runde12-los-c, Paket 16b Anf. 3, criterion (a) of the early review): the card under a dragged document
// chip – cardUnderPointer in window coordinates: only inside the board's rows' viewport (never over the head strip, a scroll bar,
// the details beside or over the board), cards only, never cells, with the board scrolled down and sideways (the 8th of 8 columns,
// MAX_COLUMNS; the order's „9. von 10 Spalten“ as in 16b1's cardAt test with ten columns of the core), the frozen KW pane hides
// what lies under it; cardOnScreen is its inverse (the ring and the landing). The pill's text: docDropLabel.
// The rest of the package: Alt moves (docDropLabel, moveLinkPlan), the Shift-drop (docTakeLabel, adoptLinkPlan, cardAmongTargets),
// the calendar's blocks and chips (areaBoxUnderPointer), the ring's clip without the details over the board (ringClip, P16B2-B3)
// and the edge scrolling of a dragged chip (edgeScrollVelocity, P16B2-B2).

import { describe, expect, it } from 'vitest';

import { adoptLinkPlan, docDropLabel, docTakeLabel, moveLinkPlan } from '../../src/core/domain/documents';
import type { ItemDocument } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { sideScrollOf } from '../../src/core/layout/boardScroll';
import { areaBoxUnderPointer, cardAmongTargets, cardBoxAt, cardOnScreen, cardRows, cardUnderPointer, type DropArea, edgeScrollVelocity, ringClip, type ScreenRect } from '../../src/core/layout/geometry';
import { AUTO_SCROLL } from '../../src/core/physics/autoScroll';

function measures(n: number, prefix: string): CardMeasure[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, titleLines: 1 + (i % 2), hasMeta: i % 3 === 1 }));
}

/** `cols` columns at 1440 px, the details (346 px) in-flow on the left: the board scrolls sideways (B P11). */
function board(cols: number, inspectorWidth: number): BoardLayoutInput {
  const columns = Array.from({ length: cols }, (_, i) => ({ id: `c${i}` }));
  const cells = (w: number) => Object.fromEntries(columns.map((c, i) => [c.id, measures(i === 2 ? 0 : 3, `w${w}-${c.id}-`)]));
  return {
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth,
    density: 'comfortable',
    settings: { stdColumnWidth: 240, maxSubColumns: 2 },
    columns,
    weeks: Array.from({ length: 10 }, (_, w) => ({ week: `2026-W${String(40 + w).padStart(2, '0')}`, cells: cells(w) })),
  };
}

describe('cardUnderPointer (Anf. 3: the drop of a document chip)', () => {
  const layout = computeBoardLayout(board(8, 346));
  const rows = cardRows(layout);
  // the board's rows' viewport on screen: right of the details, below the top bar (56) and the head strip (40); a 15-px bar
  const view: ScreenRect = { x: 346, y: 96, w: 1440 - 346 - 15, h: 900 - 96 - 15 };
  const side = sideScrollOf(layout.contentWidth, view.w, layout.kwColumnWidth);

  it('the board scrolls sideways at this width (the precondition of the sideways cases)', () => {
    expect(layout.overflow).toBe(true);
    expect(side).not.toBeNull();
  });

  it('hits the card under the pointer, its box in content coordinates; cardOnScreen gives its place back', () => {
    const row = layout.rows[1];
    const slot = row.cells[1].slots[2];
    const scroll = { x: 0, y: 40 };
    const world = { x: layout.cellX[1] + slot.x, y: row.top + slot.y };
    const pointer = { x: view.x + world.x - scroll.x + 5, y: view.y + world.y - scroll.y + 5 };
    const box = cardUnderPointer(pointer, view, rows, scroll, side, null);
    expect(box?.id).toBe(slot.itemId);
    expect(box).toEqual({ id: slot.itemId, x: world.x, y: world.y, w: slot.width, h: slot.height });
    expect(cardOnScreen(box!, view, scroll)).toEqual({ x: pointer.x - 5, y: pointer.y - 5, w: slot.width, h: slot.height });
  });

  it('never a cell: the gap between two cards, the foot of a cell, an empty cell, the KW column – nothing', () => {
    const row = layout.rows[0];
    const [a, b] = row.cells[0].slots;
    const left = view.x + layout.cellX[0];
    const at = (x: number, y: number) => cardUnderPointer({ x, y }, view, rows, { x: 0, y: 0 }, side, null)?.id;
    expect(at(left + a.x + 6, view.y + row.top + a.y + a.height + (b.y - a.y - a.height) / 2)).toBeUndefined();
    const last = row.cells[0].slots[row.cells[0].slots.length - 1];
    expect(at(left + last.x + 6, view.y + row.top + row.height - 3)).toBeUndefined();
    expect(row.cells[2].slots).toHaveLength(0);
    expect(at(view.x + layout.cellX[2] + 30, view.y + row.top + 20)).toBeUndefined();
    expect(at(view.x + 20, view.y + row.top + 20)).toBeUndefined();
    // the same x on a card of that cell does hit (counter case)
    expect(at(left + a.x + 6, view.y + row.top + a.y + 4)).toBe(a.itemId);
  });

  it('outside the rows’ viewport nothing: the head strip, the scroll bars, the details on the left, beyond the window', () => {
    const row = layout.rows[0];
    const slot = row.cells[1].slots[0];
    const x = view.x + layout.cellX[1] + slot.x + 6;
    // a card scrolled up under the head strip: its rectangle continues above the viewport's top – a pointer there hits nothing
    const scroll = { x: 0, y: row.top + slot.y + 10 };
    expect(cardUnderPointer({ x, y: view.y + 2 }, view, rows, scroll, side, null)?.id).toBe(slot.itemId);
    expect(cardUnderPointer({ x, y: view.y - 2 }, view, rows, scroll, side, null)).toBeUndefined();
    // the right and bottom scroll bars, the details, the window's edge
    // a card of the 7th column cut by the right edge: its rectangle continues under the right scroll bar
    const far = layout.rows[0].cells[6].slots[0];
    const sx = layout.cellX[6] + far.x + far.width - view.w - 10;
    expect(sx).toBeGreaterThan(0);
    expect(sx).toBeLessThan(layout.contentWidth - view.w);
    expect(cardUnderPointer({ x: view.x + view.w - 2, y: view.y + row.top + far.y + 4 }, view, rows, { x: sx, y: 0 }, side, null)?.id).toBe(far.itemId);
    expect(cardUnderPointer({ x: view.x + view.w + 2, y: view.y + row.top + far.y + 4 }, view, rows, { x: sx, y: 0 }, side, null)).toBeUndefined();
    expect(cardUnderPointer({ x: view.x + 200, y: view.y + view.h + 2 }, view, rows, { x: 0, y: 0 }, side, null)).toBeUndefined();
    expect(cardUnderPointer({ x: view.x - 10, y: view.y + 40 }, view, rows, { x: 0, y: 0 }, side, null)).toBeUndefined();
  });

  it('scrolled down and to the end sideways: a card of the 8th (last) column hits, the same point without the offset is another', () => {
    const r = 6;
    const row = layout.rows[r];
    const slot = row.cells[7].slots[1];
    const scroll = { x: Math.round(layout.contentWidth - view.w), y: Math.round(row.top - 100) };
    const pointer = { x: view.x + layout.cellX[7] + slot.x + slot.width / 2 - scroll.x, y: view.y + row.top + slot.y + slot.height / 2 - scroll.y };
    expect(pointer.x).toBeGreaterThan(view.x + side!.frozenLeft);
    expect(pointer.x).toBeLessThan(view.x + view.w);
    expect(cardUnderPointer(pointer, view, rows, scroll, side, null)?.id).toBe(slot.itemId);
    expect(cardUnderPointer(pointer, view, rows, { x: 0, y: scroll.y }, side, null)?.id).not.toBe(slot.itemId);
  });

  it('the frozen KW pane hides what lies under it, also a card scrolled beneath it', () => {
    const row = layout.rows[0];
    const slot = row.cells[0].slots[0];
    const scroll = { x: layout.cellX[0] + slot.x - 30, y: 0 };
    const pointer = { x: view.x + 40, y: view.y + row.top + slot.y + 6 };
    expect(40).toBeLessThan(side!.frozenLeft);
    expect(cardBoxAt({ x: 40, y: row.top + slot.y + 6 }, rows, scroll)?.id).toBe(slot.itemId); // without the pane rule it would count
    expect(cardUnderPointer(pointer, view, rows, scroll, side, null)).toBeUndefined();
  });

  it('the details lying over the board (768–1327 px) hide the cards under them', () => {
    const over = computeBoardLayout(board(4, 0));
    const overRows = cardRows(over);
    const wide: ScreenRect = { x: 0, y: 96, w: 1200, h: 800 };
    const panel: ScreenRect = { x: 0, y: 56, w: 346, h: 844 };
    const row = over.rows[0];
    const slot = row.cells[0].slots[0];
    const pointer = { x: over.cellX[0] + slot.x + 6, y: wide.y + row.top + slot.y + 6 };
    expect(pointer.x).toBeLessThan(panel.w);
    expect(cardUnderPointer(pointer, wide, overRows, { x: 0, y: 0 }, null, null)?.id).toBe(slot.itemId);
    expect(cardUnderPointer(pointer, wide, overRows, { x: 0, y: 0 }, null, panel)).toBeUndefined();
  });
});

describe('docDropLabel (the target pill)', () => {
  it('names the task, or that it carries the document already; long titles are cut', () => {
    expect(docDropLabel('Wandern', false)).toBe('An „Wandern“ anhängen');
    expect(docDropLabel('Wandern', true)).toBe('Hängt schon an „Wandern“');
    expect(docDropLabel('   ', false)).toBe('An „Ohne Titel“ anhängen');
    const long = 'Ä'.repeat(50);
    expect(docDropLabel(long, false, 10)).toBe(`An „${'Ä'.repeat(9)}…“ anhängen`);
  });
});

describe('docDropLabel with Alt and docTakeLabel (Anf. 3 and 5)', () => {
  it('Alt: „Nach „Titel“ verschieben“; a card carrying it already says so, Alt or not', () => {
    expect(docDropLabel('Wandern', false, 40, true)).toBe('Nach „Wandern“ verschieben');
    expect(docDropLabel('Wandern', true, 40, true)).toBe('Hängt schon an „Wandern“');
  });

  it('Shift-drop: „Dokumente an „Titel“ übernehmen“, one document in the singular; nothing to take says so', () => {
    expect(docTakeLabel('Reise', 2, 3)).toBe('Dokumente an „Reise“ übernehmen');
    expect(docTakeLabel('Reise', 1, 3)).toBe('Dokument an „Reise“ übernehmen');
    expect(docTakeLabel('Reise', 0, 3)).toBe('„Reise“ hat diese Dokumente schon');
    expect(docTakeLabel('Reise', 0, 1)).toBe('„Reise“ hat das Dokument schon');
    expect(docTakeLabel('', 1, 1)).toBe('Dokument an „Ohne Titel“ übernehmen');
  });
});

describe('moveLinkPlan and adoptLinkPlan (the links of „verschieben“ and of the Shift-drop)', () => {
  const link = (itemId: string, documentId: string, sort: number): ItemDocument => ({ itemId, documentId, sort });
  const links = new Map<string, ItemDocument[]>([
    ['a', [link('a', 'd1', 0), link('a', 'd2', 1), link('a', 'd3', 2)]],
    ['b', [link('b', 'd2', 0), link('b', 'd9', 4)]],
  ]);

  it('moving: the link on the source goes, one on the target is appended after its last', () => {
    expect(moveLinkPlan(links, 'a', 'b', 'd1')).toEqual({ remove: link('a', 'd1', 0), put: link('b', 'd1', 5) });
    expect(moveLinkPlan(links, 'a', 'c', 'd3')).toEqual({ remove: link('a', 'd3', 2), put: link('c', 'd3', 0) });
  });

  it('nothing to move: not on the source, on the target already, the same task', () => {
    expect(moveLinkPlan(links, 'b', 'a', 'd7')).toBeNull();
    expect(moveLinkPlan(links, 'a', 'b', 'd2')).toBeNull();
    expect(moveLinkPlan(links, 'a', 'a', 'd1')).toBeNull();
  });

  it('adopting: the source’s documents in its order that the target lacks, after the target’s own; never one it has', () => {
    expect(adoptLinkPlan(links, 'a', 'b')).toEqual([link('b', 'd1', 5), link('b', 'd3', 6)]);
    expect(adoptLinkPlan(links, 'a', 'c')).toEqual([link('c', 'd1', 0), link('c', 'd2', 1), link('c', 'd3', 2)]);
    expect(adoptLinkPlan(links, 'b', 'a')).toEqual([link('a', 'd9', 3)]);
    expect(adoptLinkPlan(links, 'c', 'a')).toEqual([]);
    expect(adoptLinkPlan(links, 'a', 'a')).toEqual([]);
  });
});

describe('cardAmongTargets (Anf. 5: the card under the pointer of a board drag with Shift)', () => {
  const targets = {
    x1: { x: 100, y: 10, w: 200, h: 30, week: '2026-W41' },
    x2: { x: 100, y: 44, w: 200, h: 30, week: '2026-W41' },
    x3: { x: 320, y: 10, w: 200, h: 30, week: '2026-W42' },
  };
  const tops = { '2026-W41': { top: 0 }, '2026-W42': { top: 300 } };

  it('cards only, never the gap or a cell; rows by their top; the dragged card never', () => {
    expect(cardAmongTargets(150, 20, targets, tops, '')?.id).toBe('x1');
    expect(cardAmongTargets(150, 42, targets, tops, '')).toBeUndefined(); // the gap between x1 and x2
    expect(cardAmongTargets(150, 50, targets, tops, '')).toEqual({ id: 'x2', x: 100, y: 44, w: 200, h: 30 });
    expect(cardAmongTargets(330, 320, targets, tops, '')?.id).toBe('x3');
    expect(cardAmongTargets(330, 20, targets, tops, '')).toBeUndefined(); // x3's x in the other row
    expect(cardAmongTargets(150, 20, targets, tops, 'x1')).toBeUndefined();
  });

  it('under the frozen KW pane (NaN) nothing; a row not in the geometry nothing', () => {
    expect(cardAmongTargets(NaN, 20, targets, tops, '')).toBeUndefined();
    expect(cardAmongTargets(330, 320, targets, { '2026-W41': { top: 0 } }, '')).toBeUndefined();
  });
});

describe('areaBoxUnderPointer (Anf. 3 in the calendar: blocks and chips)', () => {
  // the rows above the grid (tray, all-day) never scroll; the hour grid below does, its boxes stood at the lift with offset 120
  const fixed: DropArea = { clip: { x: 0, y: 56, w: 1440, h: 844 }, boxes: [{ id: 'tray', x: 400, y: 80, w: 160, h: 28 }] };
  const grid: DropArea = {
    clip: { x: 0, y: 200, w: 1440, h: 700 },
    boxes: [
      { id: 'blockA', x: 500, y: 420, w: 120, h: 60 },
      { id: 'blockB', x: 560, y: 420, w: 120, h: 60 }, // packed over A's right half: drawn later, on top
    ],
  };
  const areas = [fixed, grid];
  const scrolls = [
    { x: 0, y: 0 },
    { x: 0, y: 120 },
  ];

  it('a block under the pointer at the grid’s offset; the later of two overlapping ones; a chip of the fixed rows', () => {
    expect(areaBoxUnderPointer({ x: 510, y: 310 }, areas, scrolls, null)).toEqual({ area: 1, box: grid.boxes[0] });
    expect(areaBoxUnderPointer({ x: 600, y: 310 }, areas, scrolls, null)?.box.id).toBe('blockB');
    expect(areaBoxUnderPointer({ x: 410, y: 90 }, areas, scrolls, null)).toEqual({ area: 0, box: fixed.boxes[0] });
  });

  it('free time, the grid scrolled on (a wheel during the drag), above the grid’s clip, under the details: nothing or the moved one', () => {
    expect(areaBoxUnderPointer({ x: 900, y: 310 }, areas, scrolls, null)).toBeUndefined();
    // scrolled 100 px further: the block stands 100 px higher on screen
    const on = [scrolls[0], { x: 0, y: 220 }];
    expect(areaBoxUnderPointer({ x: 510, y: 310 }, areas, on, null)).toBeUndefined();
    expect(areaBoxUnderPointer({ x: 510, y: 210 }, areas, on, null)?.box.id).toBe('blockA');
    // a block scrolled up above the grid's top lies under the rows above it: not hit there
    expect(areaBoxUnderPointer({ x: 510, y: 190 }, areas, [scrolls[0], { x: 0, y: 250 }], null)).toBeUndefined();
    expect(areaBoxUnderPointer({ x: 510, y: 310 }, areas, scrolls, { x: 0, y: 56, w: 600, h: 844 })).toBeUndefined();
  });
});

describe('ringClip and edgeScrollVelocity (P16B2-B3, P16B2-B2)', () => {
  const view: ScreenRect = { x: 0, y: 96, w: 1425, h: 789 };

  it('the clip begins right of the KW pane, and right of the details lying over the board’s left part', () => {
    expect(ringClip(view, 76, null)).toEqual({ x: 76, y: 96, w: 1349, h: 789 });
    expect(ringClip(view, 76, { x: 0, y: 56, w: 346, h: 844 })).toEqual({ x: 346, y: 96, w: 1079, h: 789 });
    // details beside the board (in the flow) do not shorten it
    expect(ringClip({ x: 346, y: 96, w: 1079, h: 789 }, 76, { x: 0, y: 56, w: 346, h: 844 })).toEqual({ x: 422, y: 96, w: 1003, h: 789 });
  });

  // r13-g5 (Robin N083/V408): the board's details stand on the right
  it('the clip ends left of the details lying over the board’s right part; beside the board on the right they shorten nothing', () => {
    const v1024: ScreenRect = { x: 0, y: 96, w: 1024, h: 600 };
    expect(ringClip(v1024, 76, { x: 704, y: 56, w: 320, h: 700 })).toEqual({ x: 76, y: 96, w: 628, h: 600 });
    // in flow at 1440: the board ends where the hull begins
    expect(ringClip({ x: 0, y: 96, w: 1094, h: 789 }, 76, { x: 1094, y: 56, w: 346, h: 844 })).toEqual({ x: 76, y: 96, w: 1018, h: 789 });
    // details that do not reach the view's rows (above them) shorten nothing
    expect(ringClip(v1024, 76, { x: 704, y: 0, w: 320, h: 90 })).toEqual({ x: 76, y: 96, w: 948, h: 600 });
  });

  it('scrolls at the edges with the card drag’s band, never outside the view or over the details', () => {
    const z = AUTO_SCROLL.zoneMouse;
    const v = AUTO_SCROLL.vmaxMouse;
    expect(edgeScrollVelocity({ x: 700, y: 400 }, view, 76, null, z, v)).toEqual({ vx: 0, vy: 0 });
    expect(edgeScrollVelocity({ x: 700, y: view.y + view.h - 1 }, view, 76, null, z, v).vy).toBeCloseTo(v * Math.pow((z - 1) / z, 3));
    expect(edgeScrollVelocity({ x: 700, y: view.y + 1 }, view, 76, null, z, v).vy).toBeLessThan(0);
    expect(edgeScrollVelocity({ x: view.w - 2, y: 400 }, view, 76, null, z, v).vx).toBeGreaterThan(0);
    expect(edgeScrollVelocity({ x: 80, y: 400 }, view, 76, null, z, v).vx).toBeLessThan(0);
    // over the KW pane, left of the view (the chip still in the details beside it), below it, over the details over it: 0
    expect(edgeScrollVelocity({ x: 40, y: 400 }, view, 76, null, z, v)).toEqual({ vx: 0, vy: 0 });
    expect(edgeScrollVelocity({ x: -5, y: 400 }, view, 76, null, z, v)).toEqual({ vx: 0, vy: 0 });
    expect(edgeScrollVelocity({ x: 700, y: view.y + view.h + 3 }, view, 76, null, z, v)).toEqual({ vx: 0, vy: 0 });
    expect(edgeScrollVelocity({ x: 200, y: view.y + 2 }, view, 76, { x: 0, y: 56, w: 346, h: 844 }, z, v)).toEqual({ vx: 0, vy: 0 });
  });
});
