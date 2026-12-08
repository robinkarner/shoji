// r13-gk2 rework (R13-GK2-B1; Robin N187 „was ist, wenn das Seitenmenü offen ist“; docs/runde13/n187/SPEZ.md §6.1): the
// pinboard's tools and its zoom never overlap. Beside an open details overlay the free room shrinks to 448 px (768-px window),
// 500 (820) and 514 (834): the tools step left of the room's middle just as far as it takes, the zoom steps back only where even
// that does not fit. The widths are the ones the islands are drawn with (measured in the review: tools 203 / 171, zoom 158 / 142).

import { describe, expect, it } from 'vitest';

import { ISLAND, islandButton, islandHeight, type IslandTool, islandsLayout, islandToolWidth, toolsIslandWidth, zoomIslandWidth } from '../../src/core/canvas/islands';
import { boldReserve, textWidth } from '../../src/core/layout/textWidth';

const bare: IslandTool = {};
/** [Auswählen] │ [Notiz] [Dokument] [Bild] as symbols; with `arrow` the fifth tool of GK4 behind a second divider. */
const symbols = (arrow = false): IslandTool[][] => [[bare], [bare, bare, bare], arrow ? [bare] : []];
const words: IslandTool[][] = [[{ label: 'Auswählen', choosable: true }], [{ label: 'Notiz' }, { label: 'Dokument' }, { label: 'Bild' }]];

/** Left and right edge of both islands in a room `free` wide (the room starts at 0). */
function place(free: number, toolsWidth: number, zoomWidth: number) {
  const lay = islandsLayout({ free, toolsWidth, zoomWidth });
  const toolsLeft = free / 2 - toolsWidth / 2 - lay.toolsShift;
  return { lay, toolsLeft, toolsRight: toolsLeft + toolsWidth, zoomLeft: free - ISLAND.edge - zoomWidth };
}

describe('the islands` measures (SPEZ §6.1)', () => {
  it('buttons 36 with the mouse and 44 at the touch, the islands 46 and 54 high', () => {
    expect([islandButton(false), islandButton(true)]).toEqual([36, 44]);
    expect([islandHeight(false), islandHeight(true)]).toEqual([46, 54]);
  });

  it('the toolbar as symbols: 171 px with the mouse, 203 at the touch; in „Liste“ three tools without a divider', () => {
    expect(toolsIslandWidth(symbols(), false)).toBe(171);
    expect(toolsIslandWidth(symbols(), true)).toBe(203);
    expect(toolsIslandWidth([[], [bare, bare, bare]], true)).toBe(10 + 3 * 44 + 2 * 2);
    // GK4's fifth tool behind a second divider: 260 px at the touch (the specification's number)
    expect(toolsIslandWidth(symbols(true), true)).toBe(260);
  });

  it('a tool with its word: padding 10, symbol 18, 7 to the word; the tool that can be chosen keeps its semibold width', () => {
    expect(islandToolWidth({ label: 'Notiz' }, false)).toBe(45 + textWidth('Notiz', 'medium', 14));
    expect(islandToolWidth({ label: 'Auswählen', choosable: true }, false)).toBe(45 + boldReserve('Auswählen', 14));
    // the four tools with their words: about 413 px (the specification's 505–510 px count the fifth tool „Pfeil P“ of GK4)
    const w = toolsIslandWidth(words, false);
    expect(w).toBeGreaterThan(405);
    expect(w).toBeLessThan(421);
  });

  it('r13-gk4: „Pfeil P“ – its word keeps the semibold width, the key 17 px 7 after it; the five tools about 520–530 px', () => {
    const arrow: IslandTool = { label: 'Pfeil', choosable: true, key: 'P' };
    expect(islandToolWidth(arrow, false)).toBe(45 + boldReserve('Pfeil', 14) + 7 + ISLAND.keyChip);
    expect(islandToolWidth({ ...arrow, label: undefined }, true), 'as a symbol: no key').toBe(44);
    // the mock-up's toolbar measures 521 px from edge to edge (pinnwand-pfeil-1440.png; SPEZ §6.1 „505–510“ inside its edge)
    const w = toolsIslandWidth([...words, [arrow]], false);
    expect(w).toBeGreaterThan(515);
    expect(w).toBeLessThan(535);
  });

  it('the zoom: [−] value [+] with the value at least 56 px wide – 142 px with the mouse, 158 at the touch', () => {
    expect([zoomIslandWidth(false), zoomIslandWidth(true)]).toEqual([142, 158]);
  });
});

describe('tools and zoom in the free room (R13-GK2-B1)', () => {
  it('room enough: the tools in the middle, the zoom at the right end', () => {
    for (const [free, touch] of [[1440, false], [1024, false], [704, true], [860, true], [820, true], [768, true]] as const) {
      expect(islandsLayout({ free, toolsWidth: toolsIslandWidth(symbols(), touch), zoomWidth: zoomIslandWidth(touch) }), `${free}`).toEqual({ toolsShift: 0, zoom: true });
    }
    // the words beside the zoom from 1024 px of free room on
    expect(islandsLayout({ free: ISLAND.wordsFrom, toolsWidth: toolsIslandWidth(words, false), zoomWidth: zoomIslandWidth(false) })).toEqual({ toolsShift: 0, zoom: true });
  });

  it('beside the details at 768, 820 and 834 px (touch): the tools step left, both islands whole and `apart` from each other', () => {
    const [tools, zoom] = [toolsIslandWidth(symbols(), true), zoomIslandWidth(true)];
    for (const [window, shift] of [[768, 64], [820, 38], [834, 31]] as const) {
      const p = place(window - 320, tools, zoom);
      expect(p.lay, `${window}`).toEqual({ toolsShift: shift, zoom: true });
      expect(p.zoomLeft - p.toolsRight, `${window}: apart`).toBeGreaterThanOrEqual(ISLAND.apart);
      expect(p.zoomLeft - p.toolsRight, `${window}: no further than it takes`).toBeLessThan(ISLAND.apart + 1);
      expect(p.toolsLeft, `${window}: inside the room`).toBeGreaterThanOrEqual(ISLAND.edge);
    }
  });

  it('a 768-px window with the mouse beside the details: the same rule with the smaller buttons', () => {
    const p = place(448, toolsIslandWidth(symbols(), false), zoomIslandWidth(false));
    expect(p.lay).toEqual({ toolsShift: 32, zoom: true });
    expect(p.zoomLeft - p.toolsRight).toBeGreaterThanOrEqual(ISLAND.apart);
  });

  it('no room for both even then: the zoom steps back and the tools stand in the middle again', () => {
    // GK4's five tools (260 px) beside the details of a 768-px window
    expect(islandsLayout({ free: 448, toolsWidth: toolsIslandWidth(symbols(true), true), zoomWidth: zoomIslandWidth(true) })).toEqual({ toolsShift: 0, zoom: false });
    expect(islandsLayout({ free: 400, toolsWidth: 203, zoomWidth: 158 })).toEqual({ toolsShift: 0, zoom: false });
    // 405 px is the least room for 16 + 203 + 12 + 158 + 16
    expect(islandsLayout({ free: 405, toolsWidth: 203, zoomWidth: 158 }).zoom).toBe(true);
    expect(islandsLayout({ free: 404, toolsWidth: 203, zoomWidth: 158 }).zoom).toBe(false);
  });

  it('the phone and „Liste“ have no zoom: the tools in the middle', () => {
    expect(islandsLayout({ free: 360, toolsWidth: 203, zoomWidth: null })).toEqual({ toolsShift: 0, zoom: false });
  });

  it('every room from 300 to 1500 px, mouse and touch, four and five tools: never an overlap, never outside the room; the step grows evenly', () => {
    for (const touch of [false, true]) {
      for (const arrow of [false, true]) {
        const [tools, zoom] = [toolsIslandWidth(symbols(arrow), touch), zoomIslandWidth(touch)];
        let last: number | undefined;
        for (let free = 1500; free >= 300; free--) {
          const p = place(free, tools, zoom);
          const what = `${touch ? 'touch' : 'mouse'}, ${arrow ? 5 : 4} tools, ${free} px`;
          if (!p.lay.zoom) {
            expect(p.lay.toolsShift, what).toBe(0);
            last = undefined;
            continue;
          }
          expect(p.zoomLeft - p.toolsRight, `${what}: apart`).toBeGreaterThanOrEqual(ISLAND.apart);
          expect(p.toolsLeft, `${what}: inside`).toBeGreaterThanOrEqual(ISLAND.edge);
          // one pixel less room moves the tools by at most one pixel (no jump while a window is resized)
          if (last !== undefined) expect(Math.abs(p.lay.toolsShift - last), `${what}: even`).toBeLessThanOrEqual(1);
          last = p.lay.toolsShift;
        }
      }
    }
  });
});
