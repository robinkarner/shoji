// Width of the element panel beside the board (r14-sl1, E17, E19; überholt: Design-Runde 7 „inspectorWidthFor – 24 % des
// Fensters, 320–520 px, an der In-flow-Grenze 320“). The stages themselves and their precedence: tests/unit/panelWidth.test.ts;
// here what the board keeps beside the panel – its measures by its own width and at least one whole column at every width.

import { describe, expect, it } from 'vitest';

import { BOARD_MARGIN, boardMetricsFor, columnsThatFit, COLUMN_MIN_WIDTH, COLUMN_MIN_WIDTH_TOUCH, KW_COLUMN_WIDTH, KW_COLUMN_WIDTH_NARROW } from '../../src/core/layout/breakpoints';
import { boardLeastArea, panelClassFor, panelMaxWidth, panelWidthFor, PANEL_STAGE_WIDTHS } from '../../src/core/layout/panelWidth';

/** The board's panel at a window, stage and pointer – as useSidePanel computes it (the view as wide as the window). */
function boardPanel(windowWidth: number, value: 'narrow' | 'wide', touch: boolean) {
  const cls = panelClassFor(windowWidth, 900)!;
  return panelWidthFor({ cls, value, viewWidth: windowWidth, maxWidth: panelMaxWidth(windowWidth, boardLeastArea(touch)) });
}

describe('r14-sl1 (E19): the board beside its panel', () => {
  it('the least area: KW column, margins and one column of least width at the narrow measures – 240 with the mouse, 280 at the touch', () => {
    expect(boardLeastArea(false)).toBe(KW_COLUMN_WIDTH_NARROW + 2 * 8 + COLUMN_MIN_WIDTH);
    expect(boardLeastArea(false)).toBe(240);
    expect(boardLeastArea(true)).toBe(280);
  });

  it('the measures by the board’s own width: wide from 1024 px of board, narrow below (KW 56, margin 8)', () => {
    expect(boardMetricsFor(1440 - 384, false)).toMatchObject({ kwWidth: KW_COLUMN_WIDTH, margin: BOARD_MARGIN });
    expect(boardMetricsFor(1180 - 384, true)).toMatchObject({ kwWidth: KW_COLUMN_WIDTH_NARROW, margin: 8, minColumnWidth: COLUMN_MIN_WIDTH_TOUCH });
    expect(boardMetricsFor(1023, false).kwWidth).toBe(KW_COLUMN_WIDTH_NARROW);
    expect(boardMetricsFor(1024, false).kwWidth).toBe(KW_COLUMN_WIDTH);
  });

  it('at every width from 768 px and in both stages (but compact wide, which lies over the board) one whole column at least stays beside the panel', () => {
    for (let w = 768; w <= 3840; w += 7) {
      for (const touch of [false, true]) {
        for (const value of ['narrow', 'wide'] as const) {
          const p = boardPanel(w, value, touch);
          if (p.full) continue;
          const board = w - p.width;
          expect(board, `${w} ${value} ${touch}`).toBeGreaterThanOrEqual(boardLeastArea(touch));
          expect(columnsThatFit(board, boardMetricsFor(board, touch)), `${w} ${value} ${touch}`).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it('the formats of the Attrappe B: whole columns beside the panel, narrow / wide (ENTWURF „Geräte“)', () => {
    const cols = (w: number, value: 'narrow' | 'wide', touch: boolean) => {
      const board = w - boardPanel(w, value, touch).width;
      return columnsThatFit(board, boardMetricsFor(board, touch));
    };
    // iPad across 1180: 3 / 2 columns; web 1024: 3 / 2; iPad upright 820: 1 (wide fills the view)
    expect([cols(1180, 'narrow', true), cols(1180, 'wide', true)]).toEqual([3, 2]);
    expect([cols(1024, 'narrow', false), cols(1024, 'wide', false)]).toEqual([3, 2]);
    expect(cols(820, 'narrow', true)).toBe(1);
    expect(boardPanel(820, 'wide', true)).toEqual({ width: 820, stage: 'wide', full: true });
    // web 1440 and 1920: 5 / 5 and 7 / 6 columns of 168 px fit (at 1440 wide the board takes the narrow measures: 960 px)
    expect([cols(1440, 'narrow', false), cols(1440, 'wide', false)]).toEqual([5, 5]);
    expect(PANEL_STAGE_WIDTHS.large).toEqual({ narrow: 432, wide: 576 });
    expect([cols(1920, 'narrow', false), cols(1920, 'wide', false)]).toEqual([7, 6]);
  });
});
