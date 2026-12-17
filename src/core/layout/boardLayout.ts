// Layout-Engine des Boards (Plan §5.4): Viewport + Spalten + gemessene Kasterl → jede Position in Pixel.

import type { ColumnSlotMode, Id, IsoWeek } from '../domain/types';
import { overflowColumnWidth } from './boardScroll';
import { BOARD_METRICS, type BoardMetrics, COLUMN_GAP } from './breakpoints';
import { DENSITY, cardHeight, type Density } from './density';
import { kwRowMinHeight } from './kwLabel';
import { viewWidthBeside } from './viewWidth';
import { type CellModel, layoutRow, type RowModel, type RowResult } from './relayoutWorklet';

export interface CardMeasure {
  id: Id;
  /** Zeilen des vollen Titels (≥ 1) – keine Kürzung im Board. */
  titleLines: number;
  hasMeta: boolean;
  /** r13-w2: height of the rows of a routine card below the title (routineExtraHeight); absent = 0. */
  extra?: number;
}

export interface BoardLayoutInput {
  /** The window's width the board lays out in, less its safe sides; the view's width beside the panel follows by viewWidthBeside. */
  viewportWidth: number;
  viewportHeight: number;
  /** The panel's width in the flow beside the board (0 without). */
  inspectorWidth: number;
  density: Density;
  /**
   * G-E4: `columnFill` – how many times the standard width fitting columns may take (default COLUMN_FILL_FACTOR; 1 = the standard
   * width caps them, as before G-E4).
   */
  settings: { stdColumnWidth: number; maxSubColumns: 2 | 3; columnFill?: number };
  /** r13-u8: `slotMode` 'stages' = the compartments are a project's stages (CellModel.stages). */
  columns: { id: Id; slotMode?: ColumnSlotMode }[];
  /**
   * r13-u8: `leads` = room for a line above the frames per column (a project's „holen“ in the current week). r13-u9: `folded` = per
   * column whose last stage is folded in that week the height of that frame (cellColumns foldHeight, CellModel.foldH). r13-g21
   * (G21-E1): `plain` = per column whose cell in that week has no compartments although the column has (`slotMinHeights`) – a
   * „Heute“ column outside the week of today (core/domain/slots cellSlotSource): laid out like a column without compartments.
   */
  weeks: { week: IsoWeek; cells: Record<Id, CardMeasure[]>; sections?: Record<Id, number[]>; leads?: Record<Id, number>; folded?: Record<Id, number>; plain?: Record<Id, boolean> }[];
  /**
   * r12s/p13: least frame height of each compartment per column (the board's label lengths); a column listed here has
   * compartments. Cells of such a column take their cards per section from `weeks[].sections` (cards in section order).
   */
  slotMinHeights?: Record<Id, readonly number[]>;
  /** Fußzone je Zelle (Board: Platz für das immer sichtbare „+ Element“-Feld); Standard CELL_FOOTER. */
  cellFooter?: number;
  /** KW-Spalte, Rand und Mindestbreite (schmales Board, Touch – Runde 11 D8); Standard BOARD_METRICS. */
  metrics?: BoardMetrics;
  /**
   * Width of a classic scroll bar drawn inside the board at its right edge (r12s/p11: Windows Chrome 15 px, else 0): the columns of
   * a board that scrolls sideways fill the visible width beside it (overflowColumnWidth). A board that fits ignores it, as before.
   */
  scrollBarRight?: number;
  /**
   * r13-kh1 (KH1-E2): the rest height of a large layout (core/layout/restHeight restHeight) – the places of plain cells are at
   * least that tall; absent or 0 = none.
   */
  restHeight?: number;
  /**
   * r14-gl5 (requirement 8, GPV6): the current week – a row outside its ISO year names the year in its KW cell, and its least height
   * counts that line (kwRowMinHeight); absent = no year (as before).
   */
  today?: IsoWeek;
}

export interface Slot {
  itemId: Id;
  x: number; // relativ zur Zelle
  y: number;
  width: number;
  height: number;
}

interface CellLayout {
  columnId: Id;
  subColumns: number;
  slots: Slot[];
  height: number;
  /** r12s/p13: cards per section (compartments in order, then without one); absent without compartments. */
  sections?: number[];
  /** Compartment frames, top and height relative to the row (empty without compartments). */
  frameYs: number[];
  frameHs: number[];
  /** r12fs/fs2: the area „Allgemein“ below the frames, top and height relative to the row (0, 0 without compartments). */
  freeY: number;
  freeH: number;
  /** r13-u8: the compartments are the stages of a project (no „Allgemein“). */
  stages?: boolean;
}

export interface RowLayout {
  week: IsoWeek;
  top: number;
  height: number;
  cells: CellLayout[];
}

export interface BoardLayout {
  kwColumnWidth: number;
  columnWidth: number;
  gap: number;
  cellX: number[]; // linke Kante jeder Spalte (Inhaltskoordinaten)
  contentWidth: number;
  overflow: boolean; // the columns do not fit side by side at their least width: the board scrolls sideways (r12s/p11; before: D8 hid some)
  rows: RowLayout[];
  totalHeight: number;
  models: RowModel[]; // kompakte Modelle für das Worklet-Relayout
}

/**
 * G-E4 (Punkt 11, N371; Gebrauchsprobe
 * 1.1-WN-GP3): where all columns fit side by side they share the board's whole width, at most this many times the standard width –
 * no strip left empty at a wide screen. Überholt (Vorschlag, unbestätigt; Robin AS-78 c): the columns stopped at the standard width.
 */
export const COLUMN_FILL_FACTOR = 2;

/**
 * The columns' width in a view `viewWidth` wide – the room beside the panel (viewWidthBeside). r14-gl7 (KP-7): the view's width,
 * not the window and the panel – the board rebuilt the window from its view width and this took the panel off once more.
 * G-E4 (1.1-WN-GP3): fitting columns fill the width up to COLUMN_FILL_FACTOR × the standard width; a board that scrolls sideways
 * keeps the standard width (overflowColumnWidth) as before.
 */
export function computeColumnWidth(
  viewWidth: number,
  columnCount: number,
  stdColumnWidth: number,
  metrics: BoardMetrics = BOARD_METRICS,
  scrollBarRight = 0,
  fill: number = COLUMN_FILL_FACTOR,
): { columnWidth: number; overflow: boolean } {
  const n = Math.max(1, columnCount);
  const available = viewWidth - metrics.kwWidth - 2 * metrics.margin;
  const fit = (available - (n - 1) * COLUMN_GAP) / n;
  const width = Math.floor(Math.min(Math.max(1, fill) * stdColumnWidth, fit));
  // r12s/p11 (decision 4 (c)): the board scrolls sideways – whole columns in the visible width, never under the least width
  if (width < metrics.minColumnWidth) return { columnWidth: overflowColumnWidth(viewWidth - scrollBarRight, stdColumnWidth, metrics), overflow: true };
  return { columnWidth: width, overflow: false };
}

export function cellLeft(columnIndex: number, columnWidth: number, metrics: BoardMetrics = BOARD_METRICS): number {
  return metrics.kwWidth + metrics.margin + columnIndex * (columnWidth + COLUMN_GAP);
}

/**
 * Compact row models for the layout and the drag's relayout. r14-gf15 (requirement 2): a row whose KW cell shows its range on two
 * lines carries that cell's height as its least height (kwRowMinHeight; the KW width from `metrics`, default BOARD_METRICS).
 */
export function toRowModels(input: Pick<BoardLayoutInput, 'columns' | 'weeks' | 'density' | 'slotMinHeights' | 'metrics' | 'today'>): RowModel[] {
  const kwWidth = (input.metrics ?? BOARD_METRICS).kwWidth;
  return input.weeks.map((w) => ({
    week: w.week,
    ...withKwFloor(kwRowMinHeight(w.week, kwWidth, input.density, input.today)),
    cells: input.columns.map((c) => {
      const items = w.cells[c.id] ?? [];
      const cell: CellModel = {
        columnId: c.id,
        itemIds: items.map((i) => i.id),
        heights: items.map((i) => cardHeight(i.titleLines, i.hasMeta, input.density, i.extra ?? 0)),
      };
      const minHeights = input.slotMinHeights?.[c.id];
      // r13-g21: a cell without compartments of a column with compartments (`plain`) is a cell like any without – no sections,
      // no frames, no band; the drag's hit test, holds and openings follow (they read the cell's sections)
      if (minHeights !== undefined && w.plain?.[c.id] !== true) {
        // a column with compartments: every cell has one section per compartment plus the one without (empty cells too)
        cell.sections = w.sections?.[c.id]?.slice() ?? [...minHeights.map(() => 0), items.length];
        cell.slotMinHeights = minHeights;
        if (c.slotMode === 'stages') cell.stages = true;
        const lead = w.leads?.[c.id];
        if (lead !== undefined && lead > 0) cell.lead = lead;
        const fold = w.folded?.[c.id];
        if (fold !== undefined && fold > 0) cell.foldH = fold;
      }
      return cell;
    }),
  }));
}

/** The model's field for a KW floor – none where the density's least height holds the cell (no key, models stay as before). */
function withKwFloor(minHeight: number): { minHeight?: number } {
  return minHeight > 0 ? { minHeight } : {};
}

export function rowResultToLayout(r: RowResult, top: number): RowLayout {
  return {
    week: r.week,
    top,
    height: r.height,
    cells: r.cells.map((c) => {
      const cell: CellLayout = {
        columnId: c.columnId,
        subColumns: c.subColumns,
        height: c.cellHeight,
        slots: c.itemIds.map((id, i) => ({ itemId: id, x: c.xs[i], y: c.ys[i], width: c.widths[i], height: c.heights[i] })),
        frameYs: c.frameYs,
        frameHs: c.frameHs,
        freeY: c.freeY,
        freeH: c.freeH,
      };
      if (c.sections !== undefined) cell.sections = c.sections;
      if (c.stages === true) cell.stages = true;
      return cell;
    }),
  };
}

const sameNumbers = (a: readonly number[] | undefined, b: readonly number[] | undefined): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * Does a row show the same thing in both layouts – its week, and per cell the same cards at the same places, frames and band
 * (r13-g23, G23-E1)? Its `top` and `height` do not count: the row takes them from the published geometry on the UI thread
 * (WeekRow's reaction), React only seeds them at mount. So a change in one row (a new day in „Heute“, a card checked off) renders
 * that row only, never the rows below it that merely move.
 */
export function sameRowShape(a: RowLayout, b: RowLayout): boolean {
  if (a === b) return true;
  if (a.week !== b.week || a.cells.length !== b.cells.length) return false;
  for (let c = 0; c < a.cells.length; c++) {
    const x = a.cells[c];
    const y = b.cells[c];
    if (x.columnId !== y.columnId || x.subColumns !== y.subColumns || x.height !== y.height || x.freeY !== y.freeY || x.freeH !== y.freeH || x.stages !== y.stages) return false;
    if (!sameNumbers(x.sections, y.sections) || !sameNumbers(x.frameYs, y.frameYs) || !sameNumbers(x.frameHs, y.frameHs) || x.slots.length !== y.slots.length) return false;
    for (let i = 0; i < x.slots.length; i++) {
      const p = x.slots[i];
      const q = y.slots[i];
      if (p.itemId !== q.itemId || p.x !== q.x || p.y !== q.y || p.width !== q.width || p.height !== q.height) return false;
    }
  }
  return true;
}

export function computeBoardLayout(input: BoardLayoutInput): BoardLayout {
  const n = input.columns.length;
  const metricsIn = input.metrics ?? BOARD_METRICS;
  // r14-gl7 (KP-7): the view's width by the one rule (the window and the panel are the scene this input describes)
  const { columnWidth, overflow } = computeColumnWidth(
    viewWidthBeside(input.viewportWidth, 0, 0, input.inspectorWidth),
    n,
    input.settings.stdColumnWidth,
    metricsIn,
    input.scrollBarRight ?? 0,
    input.settings.columnFill,
  );
  const metrics = DENSITY[input.density];
  const models = toRowModels(input);
  const params = {
    columnWidth,
    maxSubColumns: input.settings.maxSubColumns,
    rowMinHeight: metrics.rowMinHeight,
    cardGap: metrics.cardGap,
    cellFooter: input.cellFooter,
    restH: input.restHeight ?? 0,
  };
  const rows: RowLayout[] = [];
  let top = 0;
  for (const model of models) {
    const r = layoutRow(model, params);
    rows.push(rowResultToLayout(r, top));
    top += r.height;
  }
  const cellX: number[] = [];
  for (let i = 0; i < n; i++) cellX.push(cellLeft(i, columnWidth, metricsIn));
  const contentWidth = metricsIn.kwWidth + 2 * metricsIn.margin + n * columnWidth + Math.max(0, n - 1) * COLUMN_GAP;
  return {
    kwColumnWidth: metricsIn.kwWidth,
    columnWidth,
    gap: COLUMN_GAP,
    cellX,
    contentWidth,
    overflow,
    rows,
    totalHeight: top,
    models,
  };
}
