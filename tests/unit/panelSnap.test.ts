// Snap points of the dragged panel edge and the two-column panel (r14-sz, Auftrag runde14-1.0.2-teil-b Paket SZ requirement 7 (a);
// E17, E18; Robin N235 aus C): the board's Spaltenfugen at 1440 and 1024 with 3, 5 and 8 columns (least column from r14-ks), the
// 48-px steps of calendar and pinboard, the tray (narrow, steps, 384, no day under 110 px), only between narrow and the most; the
// two checks of N235: 3 columns at 1440 – the most (800) is two-column; 8 columns – the point with 4 columns beside (660) too.

import { describe, expect, it } from 'vitest';

import { boardLeastArea, panelMaxFor, panelMaxWidth } from '../../src/core/layout/panelWidth';
import {
  boardFugeWidth,
  boardWidthFor,
  columnsBeside,
  DURATION_ROW,
  DURATION_ROW_LABELS,
  DURATION_ROW_TIGHT,
  durationRowLook,
  durationRowWidth,
  nearestSnapIndex,
  panelSnaps,
  panelTwoColumns,
  panelValueOf,
  SNAP_MERGE_PX,
  snapStep,
  snapText,
  trayDrawerSnaps,
  traySnaps,
  trayValueOf,
  twoColumnWidth,
} from '../../src/core/layout/panelSnap';
import { boardMetricsFor, COLUMN_GAP } from '../../src/core/layout/breakpoints';
import { DAY_COLUMN_MIN, sidebarWidthFor, trayPlace, trayStageWidth } from '../../src/core/layout/calendarSidebar';

const widths = (snaps: { width: number }[]) => snaps.map((s) => s.width);
const board = (windowWidth: number, columnCount: number, touch = false, lane = 0) =>
  panelSnaps({ view: 'board', cls: windowWidth >= 1680 ? 'large' : windowWidth >= 1024 ? 'medium' : 'compact', windowWidth, maxWidth: panelMaxWidth(windowWidth, boardLeastArea(touch)), columnCount, touch, lane });

describe('boardWidthFor: the board that holds exactly n columns of least width (its measures at that width, E19)', () => {
  it('narrow measures under 1024 px (KW 56, margin 8), wide from there (KW 88, margin 16)', () => {
    expect(boardWidthFor(4, false)).toBe(56 + 16 + 4 * 168 + 3 * 12);
    expect(boardWidthFor(5, false)).toBe(960);
    // 6 columns need 1140 with the narrow measures – at 1024 px and more the board takes the wide ones
    expect(boardWidthFor(6, false)).toBe(88 + 32 + 6 * 168 + 5 * 12);
    expect(boardWidthFor(2, true)).toBe(56 + 16 + 2 * 208 + 12);
    expect(boardWidthFor(4, false, 10)).toBe(790);
  });

  it('a Spaltenfuge: exactly n whole columns of least width beside the panel', () => {
    for (const n of [1, 2, 3, 4]) {
      const b = boardWidthFor(n, false);
      const m = boardMetricsFor(b, false);
      expect(b - m.kwWidth - 2 * m.margin - (n - 1) * COLUMN_GAP).toBe(n * m.minColumnWidth);
      expect(columnsBeside(1440, 1440 - b, 8, false)).toBe(n);
    }
  });
});

describe('panelSnaps on the board (E17): narrow, wide, the most and every Spaltenfuge between narrow and the most', () => {
  it('1440, 3 columns: narrow 384, wide 480 and the most 800 (every fuge lies beyond it)', () => {
    expect(widths(board(1440, 3))).toEqual([384, 480, 800]);
    expect(board(1440, 3).map((s) => s.columns)).toEqual([3, 3, 3]);
  });

  it('1440, 5 columns: the fuges with 4 (660) and 5 (480 = wide) columns beside', () => {
    expect(widths(board(1440, 5))).toEqual([384, 480, 660, 800]);
    expect(board(1440, 5).map((s) => s.columns)).toEqual([5, 5, 4, 3]);
  });

  it('1440, 8 columns: the point with 4 columns beside is 660 px (N235)', () => {
    expect(boardFugeWidth(1440, 4, false)).toBe(660);
    expect(widths(board(1440, 8))).toEqual([384, 480, 660, 800]);
    expect(board(1440, 8).find((s) => s.width === 660)?.columns).toBe(4);
  });

  it('1024, 3, 5 and 8 columns: fuges at 424 (3), 604 (2) and 784 (1 = the most, 1024 − 240)', () => {
    expect(panelMaxWidth(1024, boardLeastArea(false))).toBe(784);
    for (const n of [3, 5, 8]) expect(widths(board(1024, n))).toEqual([384, 424, 480, 604, 784]);
    expect(board(1024, 8).map((s) => s.columns)).toEqual([3, 3, 2, 2, 1]);
  });

  it('only between narrow and the most; a classic scroll bar moves every fuge of a board that scrolls sideways by its lane', () => {
    for (const s of board(1440, 8)) expect(s.width >= 384 && s.width <= 800).toBe(true);
    // Nachbesserung (R14-SZ-B3): the fuge with 5 columns (470) and wide (480) are one point now – the fuge stays (16 px apart at most)
    expect(widths(board(1440, 8, false, 10))).toEqual([384, 470, 650, 800]);
    expect(board(1440, 8, false, 10).map((s) => s.columns)).toEqual([5, 5, 4, 3]);
  });

  it('R14-SZ-B3: the fuge with all columns lies where they fit without the lane (a board that fits ignores it) – 5 columns at 1440', () => {
    expect(widths(board(1440, 5, false, 10))).toEqual([384, 480, 650, 800]);
    // „breit“ (480) shows the board's 5 whole columns, not 4
    expect(board(1440, 5, false, 10).map((s) => s.columns)).toEqual([5, 5, 4, 3]);
    expect(columnsBeside(1440, 480, 5, false, 10)).toBe(5);
    // the board scrolls sideways (8 columns): at 480 only 4 stand whole beside the lane
    expect(columnsBeside(1440, 480, 8, false, 10)).toBe(4);
  });

  it('R14-SZ-B3: points less than 16 px apart are one (a fuge 10 px beside „breit“ keeps the fuge)', () => {
    expect(SNAP_MERGE_PX).toBe(16);
    const snaps = widths(board(1450, 5));
    expect(snaps).toContain(490);
    expect(snaps).not.toContain(480);
  });

  it('at the touch the least column of r14-ks (208): 1180 × 820 with 8 columns', () => {
    const snaps = board(1180, 8, true);
    expect(snaps.every((s) => s.width >= 384 && s.width <= panelMaxWidth(1180, boardLeastArea(true)))).toBe(true);
    expect(widths(snaps)).toContain(1180 - boardWidthFor(3, true));
  });

  it('compact: wide is the whole view (only through the switch) – no snap point of the edge', () => {
    const snaps = board(900, 8);
    expect(widths(snaps)[0]).toBe(384);
    expect(Math.max(...widths(snaps))).toBe(panelMaxWidth(900, boardLeastArea(false)));
  });
});

describe('panelSnaps in the calendar and on the pinboard (E17): 48-px steps between narrow and the most', () => {
  it('calendar 1440 beside (the most 613): 384, 432, 480, 528, 576, 613', () => {
    const max = panelMaxFor('calendar', 'inflow', 1440, false);
    expect(max).toBe(613);
    expect(widths(panelSnaps({ view: 'calendar', cls: 'medium', windowWidth: 1440, maxWidth: max }))).toEqual([384, 432, 480, 528, 576, 613]);
  });

  it('calendar 1920 (large, narrow 432, wide 576, the most 800)', () => {
    const max = panelMaxFor('calendar', 'inflow', 1920, false);
    expect(widths(panelSnaps({ view: 'calendar', cls: 'large', windowWidth: 1920, maxWidth: max }))).toEqual([432, 480, 528, 576, 624, 672, 720, 768, 800]);
  });

  it('pinboard 1440 (the most half the window, 720) and 1024 (512)', () => {
    expect(widths(panelSnaps({ view: 'canvas', cls: 'medium', windowWidth: 1440, maxWidth: panelMaxFor('canvas', 'overlay', 1440, false) }))).toEqual([384, 432, 480, 528, 576, 624, 672, 720]);
    expect(widths(panelSnaps({ view: 'canvas', cls: 'medium', windowWidth: 1024, maxWidth: panelMaxFor('canvas', 'overlay', 1024, false) }))).toEqual([384, 432, 480, 512]);
  });

  it('a window too narrow for narrow: the most alone', () => {
    expect(widths(panelSnaps({ view: 'canvas', cls: 'compact', windowWidth: 768, maxWidth: 300 }))).toEqual([300]);
  });
});

describe('traySnaps (E17 d): narrow, 48-px steps, wide 384 – never a day under 110 px', () => {
  it('1440 without details, the week with the strip: 248, 288, 336, 384', () => {
    expect(sidebarWidthFor(1440)).toBe(248);
    expect(widths(traySnaps({ windowWidth: 1440, calendarWidth: 1440, axisWidth: 36, dayCount: 7 }))).toEqual([248, 288, 336, 384]);
  });

  it('1920 (narrow 320): 320, 336, 384', () => {
    expect(widths(traySnaps({ windowWidth: 1920, calendarWidth: 1920, axisWidth: 36, dayCount: 7 }))).toEqual([320, 336, 384]);
  });

  it('room for less: the widest bar beside which every day keeps 110 px is the last point', () => {
    const snaps = widths(traySnaps({ windowWidth: 1280, calendarWidth: 1180, axisWidth: 36, dayCount: 7 }));
    const most = Math.max(...snaps);
    expect((1180 - most - 36 - 1) / 7).toBeGreaterThanOrEqual(DAY_COLUMN_MIN);
    expect(snaps).toEqual([248, 288, 336, 373]);
  });

  it('no room beyond narrow (beside the in-flow details): narrow alone, no bar 1 px wider', () => {
    expect(widths(traySnaps({ windowWidth: 1440, calendarWidth: 1056, axisWidth: 36, dayCount: 7 }))).toEqual([248]);
  });

  it('R14-SZ-B5: the drawer over the grid – narrow, the steps, 384 (the days keep their width beneath it)', () => {
    expect(widths(trayDrawerSnaps(1440))).toEqual([248, 288, 336, 384]);
    expect(widths(trayDrawerSnaps(1920))).toEqual([320, 336, 384]);
    expect(widths(trayDrawerSnaps(1024))).toEqual([248, 288, 336, 384]);
  });
});

describe('choosing a snap point', () => {
  const snaps = [384, 480, 660, 800];
  it('nearestSnapIndex: the nearest, the narrower one on a tie', () => {
    expect(nearestSnapIndex(snaps, 300)).toBe(0);
    expect(nearestSnapIndex(snaps, 600)).toBe(2);
    expect(nearestSnapIndex(snaps, 570)).toBe(1);
    expect(nearestSnapIndex(snaps, 432)).toBe(0);
    expect(nearestSnapIndex(snaps, 2000)).toBe(3);
  });

  it('snapStep (←/→): the next point either way, at the ends it stays', () => {
    expect(snapStep(snaps, 384, 1)).toBe(480);
    expect(snapStep(snaps, 500, 1)).toBe(660);
    expect(snapStep(snaps, 800, 1)).toBe(800);
    expect(snapStep(snaps, 660, -1)).toBe(480);
    expect(snapStep(snaps, 384, -1)).toBe(384);
  });

  it('panelValueOf / trayValueOf (E20): a stage where the width is one, else whole px', () => {
    expect(panelValueOf(384, 'medium')).toBe('narrow');
    expect(panelValueOf(480, 'medium')).toBe('wide');
    expect(panelValueOf(660, 'medium')).toBe(660);
    expect(panelValueOf(384, 'compact')).toBe('narrow');
    expect(panelValueOf(576, 'large')).toBe('wide');
    expect(trayValueOf(248, 1440)).toBe('narrow');
    expect(trayValueOf(384, 1440)).toBe('wide');
    expect(trayValueOf(336, 1440)).toBe(336);
  });

  it('snapText: the board with its columns, else px', () => {
    expect(snapText({ width: 660, columns: 4 })).toBe('4 Spalten · 660 px');
    expect(snapText({ width: 784, columns: 1 })).toBe('1 Spalte · 784 px');
    expect(snapText({ width: 528 })).toBe('528 px');
  });
});

describe('panelTwoColumns (E18): from an inner width of 2 × 300 + 24 with the mouse, 2 × 360 + 24 at the touch', () => {
  it('the threshold: 656 and 776 px panels', () => {
    expect(panelTwoColumns(655, false)).toBe(false);
    expect(panelTwoColumns(656, false)).toBe(true);
    expect(panelTwoColumns(775, true)).toBe(false);
    expect(panelTwoColumns(776, true)).toBe(true);
  });

  it('N235: at 1440 with exactly 3 columns the most (800) is two-column', () => {
    const most = Math.max(...widths(board(1440, 3)));
    expect(most).toBe(800);
    expect(panelTwoColumns(most, false)).toBe(true);
  });

  it('N235: with 8 columns the point with 4 columns beside (660) is two-column, wide (480) is not', () => {
    expect(panelTwoColumns(660, false)).toBe(true);
    expect(panelTwoColumns(480, false)).toBe(false);
  });

  it('R14-SZ-B2, G1: with a classic scroll bar (lane 10) the point with 4 columns beside lies at 650 – two-column as well', () => {
    const at4 = board(1440, 8, false, 10).find((s) => s.columns === 4)?.width;
    expect(at4).toBe(650);
    expect(panelTwoColumns(650, false, 10)).toBe(true);
    // the threshold moves by the lane, no further: 645 is one column, without a lane 650 is too
    expect(panelTwoColumns(645, false, 10)).toBe(false);
    expect(panelTwoColumns(650, false, 0)).toBe(false);
    // the touch has no fuges to follow: its threshold stays
    expect(panelTwoColumns(775, true, 10)).toBe(false);
    // N235 with the lane too: 3 columns, the most (800)
    expect(panelTwoColumns(Math.max(...widths(board(1440, 3, false, 10))), false, 10)).toBe(true);
  });

  it('the iPad upright, compact „wide“ (the whole view, 820): two columns of 382 px', () => {
    expect(panelTwoColumns(820, true)).toBe(true);
    expect(twoColumnWidth(820 - 32)).toBe(382);
    expect(panelTwoColumns(480, true)).toBe(false);
  });
});

describe('durationRowLook: the duration in one row in a column (Paket SZ „Tag-Wahl und Dauer einzeilig“)', () => {
  const labels = ['–', '15', '30', '45', '60', '90', '120'];

  it('as it is where it fits (the narrow stage 351, the column at 800: 371)', () => {
    expect(durationRowWidth(labels, 13, false)).toBe(339);
    expect(durationRowLook(labels, 13, false, 371)).toBe(DURATION_ROW);
    expect(durationRowLook(labels, 13, false, undefined)).toBe(DURATION_ROW);
  });

  it('with the mouse in the narrowest column (660 px panel: 301; 650 under Windows: 296) tighter chips (4 px), one row – chosen for the widest row, so every item of the column alike', () => {
    expect(DURATION_ROW_LABELS).toEqual(labels);
    expect(DURATION_ROW_TIGHT.pad).toBe(4);
    for (const fit of [301, 296]) {
      const look = durationRowLook(labels, 13, false, fit);
      expect(look).toBe(DURATION_ROW_TIGHT);
      expect(durationRowWidth(labels, 13, false, look)).toBeLessThanOrEqual(fit);
    }
  });

  it('R14-SZ-G3: at the touch (iPad 820 „breit“: 381) the row stays as it is – 4 px apart, „eigene“ in a row of its own where it must', () => {
    expect(durationRowWidth(labels, 13, true)).toBe(409);
    const look = durationRowLook(labels, 13, true, 381);
    expect(look).toBe(DURATION_ROW);
    expect(look.gap).toBe(4);
    // the chips without the field stand in one row (7 × 44 + 6 × 4 = 332)
    expect(durationRowWidth(labels, 13, true, look) - look.field - look.gap).toBeLessThanOrEqual(381);
  });
});

describe('trayPlace with a dragged width (E17 d, r14-sz)', () => {
  it('the bar in the dragged width where every day keeps 110 px, else narrow; the stage the switch shows', () => {
    expect(trayStageWidth(1440, 336)).toBe(336);
    expect(trayStageWidth(1440, 500)).toBe(384);
    expect(trayStageWidth(1920, 300)).toBe(320);
    const beside = trayPlace({ windowWidth: 1440, width: 1440, axisWidth: 36, dayCount: 7, phone: false, stage: 336 });
    expect([beside.place, beside.width, beside.stage, beside.shown]).toEqual(['bar', 336, 'narrow', 336]);
    const yielded = trayPlace({ windowWidth: 1440, width: 1056, axisWidth: 36, dayCount: 7, phone: false, stage: 336 });
    expect([yielded.place, yielded.width, yielded.shown]).toEqual(['bar', 248, 'narrow']);
    expect(trayPlace({ windowWidth: 1440, width: 1440, axisWidth: 36, dayCount: 7, phone: false, stage: 384 }).stage).toBe('wide');
  });
});
