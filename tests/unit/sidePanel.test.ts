// Side panel of the page shell (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 3, C-E3): the library's own width
// (libraryWidthFor) and where a view's panel stands (sidePlacement) – 'selection' follows the details' rule without a boundary of
// its own, the pinboard's `overlayOnly` never stands in flow, 'persistent' (library) is in flow from 1024 px, a page below.
// r13-g5 (Robin N083 V389, N095 V408): which edge the panel stands at (sideEdge) – the board's element panel on the right, the
// library on the left; r13-g6: the calendar's element panel on the right as well; r13-g7: the pinboard's too (G7-E1).
// r13-kl1 (Robin N125 V481): without a choice of the device the board's element panel stands on the left again; the choice per view
// and its flag values: tests/unit/panelSide.test.ts.

import { describe, expect, it } from 'vitest';

import { VIEW_KEYS } from '../../src/core/domain/types';
import {
  BREAKPOINT_DESKTOP,
  BREAKPOINT_TABLET,
  INSPECTOR_INFLOW_MIN,
  inspectorPlacement,
  LIBRARY_INFLOW_MIN,
  LIBRARY_MAX_WIDTH,
  LIBRARY_MIN_WIDTH,
  libraryWidthFor,
  selectionPlacement,
  sideEdge,
  sidePlacement,
} from '../../src/core/layout/breakpoints';
import { PANEL_STAGE_WIDTHS } from '../../src/core/layout/panelWidth';

describe('libraryWidthFor', () => {
  it('0 below 1024 px: there the library is a page of its own', () => {
    expect(LIBRARY_INFLOW_MIN).toBe(BREAKPOINT_DESKTOP);
    for (const w of [390, 768, 820, 1023]) expect(libraryWidthFor(w)).toBe(0);
  });

  it('from 1024 px 22 % of the window, between 280 and 360', () => {
    expect(libraryWidthFor(1024)).toBe(LIBRARY_MIN_WIDTH);
    expect(libraryWidthFor(1440)).toBe(317);
    expect(libraryWidthFor(1920)).toBe(LIBRARY_MAX_WIDTH);
    expect(libraryWidthFor(3840)).toBe(LIBRARY_MAX_WIDTH);
  });

  it('grows with the window and never beyond its bounds', () => {
    let last = 0;
    for (let w = LIBRARY_INFLOW_MIN; w <= 2600; w += 7) {
      const lib = libraryWidthFor(w);
      expect(lib).toBeGreaterThanOrEqual(last);
      expect(lib).toBeGreaterThanOrEqual(LIBRARY_MIN_WIDTH);
      expect(lib).toBeLessThanOrEqual(LIBRARY_MAX_WIDTH);
      last = lib;
    }
  });

  it('narrower than the details at every width (the editor keeps the room) – r14-sl1: than their narrowest stage, 384', () => {
    const narrowest = Math.min(...Object.values(PANEL_STAGE_WIDTHS).map((s) => s.narrow));
    for (let w = LIBRARY_INFLOW_MIN; w <= 2600; w += 50) expect(libraryWidthFor(w)).toBeLessThanOrEqual(narrowest);
  });
});

describe('sidePlacement', () => {
  // r14-fo (E11): the window's height is the third argument; 900 and 820 px high are no phone
  it('selection: exactly the details rule (inspectorPlacement) – the shell sets no second boundary', () => {
    for (const h of [390, 499, 500, 900]) for (let w = 320; w <= 2000; w += 13) expect(sidePlacement('selection', w, h)).toBe(inspectorPlacement(w, h));
  });

  it('r14-sl1 (E19, Robin N235 Frage 4): with the view the rule of that view’s element panel – the board beside it from 768 px, never over it', () => {
    for (const h of [500, 820, 1180]) {
      for (let w = BREAKPOINT_TABLET; w <= 2400; w += 13) {
        expect(sidePlacement('selection', w, h, false, 'board')).toBe('inflow');
        expect(selectionPlacement('board', w, h)).toBe('inflow');
        expect(selectionPlacement('calendar', w, h)).toBe(inspectorPlacement(w, h));
        expect(selectionPlacement('canvas', w, h)).toBe('overlay');
      }
    }
    // the calendar over the grid 768–1327 (E16), the pinboard over the surface at every width (G7)
    expect(selectionPlacement('calendar', 1327, 820)).toBe('overlay');
    expect(selectionPlacement('calendar', 1328, 820)).toBe('inflow');
    // the phone's operation: a page in every view
    for (const view of ['board', 'calendar', 'canvas'] as const) {
      expect(selectionPlacement(view, BREAKPOINT_TABLET - 1, 900)).toBe('route');
      expect(selectionPlacement(view, 1440, 499)).toBe('route');
    }
  });

  it('pinboard (overlayOnly): an overlay at every width from 768 px, also from 1328 px; a route below 768', () => {
    expect(sidePlacement('selection', INSPECTOR_INFLOW_MIN, 900, true)).toBe('overlay');
    expect(sidePlacement('selection', 2400, 900, true)).toBe('overlay');
    expect(sidePlacement('selection', BREAKPOINT_TABLET, 900, true)).toBe('overlay');
    expect(sidePlacement('selection', BREAKPOINT_TABLET - 1, 900, true)).toBe('route');
    // r14-fo (E11): below 500 px high a route at every width
    expect(sidePlacement('selection', 2400, 499, true)).toBe('route');
  });

  it('persistent (library): in flow from 1024 px, never an overlay; a page below', () => {
    expect(sidePlacement('persistent', 1023, 900)).toBe('route');
    expect(sidePlacement('persistent', 1024, 900)).toBe('inflow');
    for (let w = 320; w <= 2400; w += 11) expect(sidePlacement('persistent', w, 900)).not.toBe('overlay');
    // r14-fo (E11): below 500 px high the library is the page (the phone's form)
    expect(sidePlacement('persistent', 1440, 480)).toBe('route');
    expect(sidePlacement('persistent', 1024, 500)).toBe('inflow');
  });
});

describe('sideEdge (r13-g5, Robin N083/V408: Element-Leiste rechts; r13-kl1, N125 V481: the board on the left by default)', () => {
  it("the board's element panel stands on the left without a choice (r13-kl1), on the right as chosen (r13-g5)", () => {
    expect(sideEdge('selection', 'board')).toBe('left');
    expect(sideEdge('selection', 'board', { board: 'right' })).toBe('right');
  });

  it("the calendar's element panel stands on the right as well (r13-g6, G6-E1: tray | grid | details)", () => {
    expect(sideEdge('selection', 'calendar')).toBe('right');
  });

  it("the pinboard's element panel stands on the right as well (r13-g7, G7-E1: one side for the details in every view)", () => {
    expect(sideEdge('selection', 'canvas')).toBe('right');
  });

  it('a persistent panel (the library of „Editor & Dateien“) stands on the left in every view', () => {
    for (const view of VIEW_KEYS) expect(sideEdge('persistent', view)).toBe('left');
  });

  it('answers for every view and mode, and only left or right', () => {
    for (const view of VIEW_KEYS) for (const mode of ['selection', 'persistent'] as const) expect(['left', 'right']).toContain(sideEdge(mode, view));
  });
});
