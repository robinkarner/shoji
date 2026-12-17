// Snap points of a side panel's dragged width and the two-column panel (r14-sz, Auftrag runde14-1.0.2-teil-b Paket SZ, E17, E18,
// E20; N222, N235 aus C
//). The edge of an element panel (and of the calendar's tray) is dragged
// with the mouse; on release the width snaps to the nearest of these points (E17):
//
//   - always narrow, wide (a number; compact „wide“ is the whole view – only through the switch, E17 c) and the most the panel may
//     be wide where it stands (panelWidth panelMaxFor),
//   - the board: for n = 1 … its column count the width at which exactly n columns of least width stand beside it –
//     W − (KW + 2 · margin + n · least + (n − 1) · 12 + lane), the board's measures at that board width (below 1024 px the narrow
//     ones, E19) and its classic scroll bar's lane (0 where bars float) – a Spaltenfuge,
//   - the calendar and the pinboard: 48-px steps,
//   - the tray (E17 d): narrow (sidebarWidthFor), 48-px steps, wide 384 – never so wide that a day falls under 110 px,
//
// each only between narrow and the most. Two columns (E18): from an inner width (panel − 2 × 16 px) of 2 × 300 + 24 px with the
// mouse (less a classic scroll bar's lane, as the fuges), 2 × 360 + 24 px at the touch. Pure TypeScript, deterministic; the edge's
// worklet uses nearestSnapIndex.

import { DURATION_CHOICES } from '../domain/duration';
import { BREAKPOINT_DESKTOP, boardMetricsFor, type BoardMetrics, COLUMN_GAP, columnsThatFit, type PanelSideView } from './breakpoints';
import { AXIS_EDGE_PX, DAY_COLUMN_MIN, sidebarWidthFor, trayDrawerWidth, TRAY_WIDE_WIDTH } from './calendarSidebar';
import { type PanelClass, PANEL_FULL_PAD, PANEL_STAGE_WIDTHS, type PanelWidthValue } from './panelWidth';
import { viewWidthBeside } from './viewWidth';

/** The edge's zone: 8 px at the panel's inner edge (requirement 1). */
export const PANEL_EDGE_ZONE = 8;
/** The steps of the calendar, the pinboard and the tray (E17, B). */
export const SNAP_STEP = 48;

/** One snap point: its width and, on the board, the whole columns that stand beside the panel at it. */
export interface PanelSnap {
  width: number;
  columns?: number;
}

// ── The board's Spaltenfugen ──

/** A board's width that holds `n` columns of least width with its measures `m` and a scroll bar lane. */
function boardNeed(n: number, m: BoardMetrics, lane: number): number {
  return m.kwWidth + 2 * m.margin + n * m.minColumnWidth + (n - 1) * COLUMN_GAP + lane;
}

/**
 * The board's width at which exactly `n` columns of least width stand in it: with the narrow measures while the board stays under
 * 1024 px, else with the wide ones (boardMetricsFor asks the board's own width, E19).
 */
export function boardWidthFor(n: number, touch: boolean, lane = 0): number {
  const narrow = boardNeed(Math.max(1, n), boardMetricsFor(0, touch), lane);
  return narrow < BREAKPOINT_DESKTOP ? narrow : boardNeed(Math.max(1, n), boardMetricsFor(BREAKPOINT_DESKTOP, touch), lane);
}

/** The panel's width at which exactly `n` columns stand beside it in a window of `windowWidth` (a Spaltenfuge). */
export function boardFugeWidth(windowWidth: number, n: number, touch: boolean, lane = 0): number {
  return windowWidth - boardWidthFor(n, touch, lane);
}

/**
 * How many whole columns stand beside a panel of `panelWidth` (at most the board's own `columnCount`) – as the board counts them
 * (boardLayout computeColumnWidth): all of them where they fit at their least width without the lane (a board that fits ignores its
 * scroll bar), else as many as fit whole beside the lane (the board scrolls sideways, overflowColumnWidth).
 * Nachbesserung r14-sz (R14-SZ-B3): before, the lane counted always – at 1440 with 5 columns „breit“ (480) said 4 columns where
 * the board showed 5.
 */
export function columnsBeside(windowWidth: number, panelWidth: number, columnCount: number, touch: boolean, lane = 0): number {
  // r14-gl7 Nachbesserung (R14-GL7-B5): the board's width by the one rule of every view beside its panel (the window as given)
  const board = viewWidthBeside(windowWidth, 0, 0, panelWidth);
  const all = Math.max(1, columnCount);
  const m = boardMetricsFor(board, touch);
  if (columnsThatFit(board, m) >= all) return all;
  return Math.min(all, columnsThatFit(board - lane, m));
}

// ── Snap points ──

/** The multiples of SNAP_STEP strictly between `lo` and `hi`. */
function steps(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let w = (Math.floor(lo / SNAP_STEP) + 1) * SNAP_STEP; w < hi; w += SNAP_STEP) out.push(w);
  return out;
}

/**
 * Two snap points nearer than this are one (closer points cannot be told apart by hand or on the shield, a bar a few px wider than
 * narrow is no choice); the one listed first stays. Nachbesserung r14-sz (R14-SZ-B3): 16 px, two zones (before 8 – a fuge 10 px
 * beside „breit“ stood as a point of its own that looked the same).
 */
export const SNAP_MERGE_PX = 2 * PANEL_EDGE_ZONE;

/** Whole, only between lo and hi, in the order of priority without near neighbours, then sorted. */
function within(widths: readonly number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (const w of widths) {
    const r = Math.round(w);
    if (r >= lo && r <= hi && !out.some((o) => Math.abs(o - r) < SNAP_MERGE_PX)) out.push(r);
  }
  return out.sort((a, b) => a - b);
}

export interface PanelSnapInput {
  /** r14-tp2: the day plan's edge snaps in the 48-px steps as the calendar's and the pinboard's. */
  view: PanelSideView;
  cls: PanelClass;
  windowWidth: number;
  /** The most the panel may be wide where it stands (panelWidth panelMaxFor). */
  maxWidth: number;
  /** The board: its shown columns. */
  columnCount?: number;
  /** The board: its measures at the touch (least column 208 instead of 168, r14-ks E21). */
  touch?: boolean;
  /** The board: its classic scroll bar's lane (0 where bars float). */
  lane?: number;
}

/**
 * The snap points of an element panel's edge (E17): narrow, wide, the most and – on the board – every Spaltenfuge, in the calendar
 * and on the pinboard the 48-px steps; only between narrow and the most (a window too narrow for narrow: the most alone).
 */
export function panelSnaps(input: PanelSnapInput): PanelSnap[] {
  const { view, cls, windowWidth, maxWidth, columnCount = 1, touch = false, lane = 0 } = input;
  const { narrow, wide } = PANEL_STAGE_WIDTHS[cls];
  const hi = Math.max(0, Math.floor(maxWidth));
  const lo = Math.min(narrow, hi);
  // priority: narrow, the most, the board's Spaltenfugen (a fuge beats a stage a few px beside it) or the steps, wide
  const widths: number[] = [lo, hi];
  // the fuge with all columns beside lies where they fit without the lane (a board that fits ignores it, columnsBeside); the others
  // where n fit whole beside it (Nachbesserung r14-sz, R14-SZ-B3: at 1440 with 5 columns 470 px, 10 px beside „breit“)
  const all = Math.max(1, columnCount);
  if (view === 'board') for (let n = 1; n <= all; n++) widths.push(boardFugeWidth(windowWidth, n, touch, n >= all ? 0 : lane));
  else widths.push(...steps(lo, hi));
  if (typeof wide === 'number') widths.push(wide);
  return within(widths, lo, hi).map((width) => (view === 'board' ? { width, columns: columnsBeside(windowWidth, width, columnCount, touch, lane) } : { width }));
}

export interface TraySnapInput {
  windowWidth: number;
  /** The calendar's width with the bar (the window without in-flow details; calendarSidebar trayPlace `width`). */
  calendarWidth: number;
  axisWidth: number;
  dayCount: number;
  /** The day body's scroll bar lane (counts against the 110 px, R14-SL1-G7). */
  lane?: number;
}

/** The widest bar beside which every day keeps DAY_COLUMN_MIN (E17 d: „nie so weit, dass ein Tag unter 110 px käme“). */
export function trayMostBeside({ calendarWidth, axisWidth, dayCount, lane = 0 }: Omit<TraySnapInput, 'windowWidth'>): number {
  return Math.floor(calendarWidth - Math.max(0, lane) - axisWidth - AXIS_EDGE_PX - Math.max(1, dayCount) * DAY_COLUMN_MIN);
}

/** The tray's snap points (E17 d): narrow, the 48-px steps, wide 384 – never wider than every day's 110 px allow. */
export function traySnaps(input: TraySnapInput): PanelSnap[] {
  const lo = sidebarWidthFor(input.windowWidth);
  const hi = Math.max(lo, Math.min(TRAY_WIDE_WIDTH, trayMostBeside(input)));
  return within([lo, TRAY_WIDE_WIDTH, ...steps(lo, hi), hi], lo, hi).map((width) => ({ width }));
}

/**
 * The snap points of the tray as the drawer over the grid (Nachbesserung r14-sz, R14-SZ-B5; requirement 1 „und der Ablage im
 * Kalender“): narrow, the 48-px steps, wide 384 – at most the drawer's own limit (the window less DRAWER_REST_PX, trayDrawerWidth).
 * The days keep their width beneath it, so no 110-px bound.
 */
export function trayDrawerSnaps(windowWidth: number): PanelSnap[] {
  const lo = trayDrawerWidth(windowWidth, 'narrow');
  const hi = Math.max(lo, trayDrawerWidth(windowWidth, 'wide'));
  return within([lo, TRAY_WIDE_WIDTH, ...steps(lo, hi), hi], lo, hi).map((width) => ({ width }));
}

// ── Choosing ──

/** The index of the snap point nearest to `width` (the narrower one on a tie). Runs in the edge's worklet. */
export function nearestSnapIndex(widths: readonly number[], width: number): number {
  'worklet';
  let best = 0;
  for (let i = 1; i < widths.length; i++) if (Math.abs(widths[i] - width) < Math.abs(widths[best] - width)) best = i;
  return best;
}

/** The next snap point from `width` towards wider (`dir` 1) or narrower (−1); at the end it stays (the keys ←/→, requirement 4). */
export function snapStep(widths: readonly number[], width: number, dir: 1 | -1): number {
  if (widths.length === 0) return width;
  if (dir > 0) return widths.find((w) => w > width + 0.5) ?? widths[widths.length - 1];
  for (let i = widths.length - 1; i >= 0; i--) if (widths[i] < width - 0.5) return widths[i];
  return widths[0];
}

/** The value a snapped width stores (E20): the stage where it is one, else whole px. */
export function panelValueOf(width: number, cls: PanelClass): PanelWidthValue {
  const { narrow, wide } = PANEL_STAGE_WIDTHS[cls];
  if (width === narrow) return 'narrow';
  if (typeof wide === 'number' && width === wide) return 'wide';
  return Math.round(width);
}

/** The tray's stored value of a snapped width: narrow, wide (384) or px. */
export function trayValueOf(width: number, windowWidth: number): PanelWidthValue {
  if (width <= sidebarWidthFor(windowWidth)) return 'narrow';
  if (width >= TRAY_WIDE_WIDTH) return 'wide';
  return Math.round(width);
}

/** The shield's words (requirement 3): on the board „<n> Spalten · <px> px“, else „<px> px“. */
export function snapText(snap: PanelSnap): string {
  return snap.columns !== undefined ? `${snap.columns} ${snap.columns === 1 ? 'Spalte' : 'Spalten'} · ${snap.width} px` : `${snap.width} px`;
}

// ── Two columns (E18) ──

/** The least width of a column of the two-column panel: with the mouse 300, at the touch 360 (E18). */
export const TWO_COLUMN_MIN = { mouse: 300, touch: 360 } as const;
/** The gap between the two columns (E18). */
export const TWO_COLUMN_GAP = 24;

/**
 * Does a panel of `panelWidth` show two columns (inner width = panel − 2 × 16 px ≥ 2 × least + 24)? With the mouse the threshold
 * moves by `lane`, the classic scroll bar's lane (scrollBarLane, 0 where bars float): it moves every Spaltenfuge by as much, and
 * the same fuge keeps the same panel on every machine. Nachbesserung r14-sz (R14-SZ-B2, G1; Abnahme 7 (a) „der Rastpunkt mit 4
 * Spalten daneben … zweispaltig“): under Windows the fuge with 4 columns at 1440 lies at 650 (660 − 10) – one column before, the
 * week's switch 617 px wide; now two columns of 296 px.
 */
export function panelTwoColumns(panelWidth: number, touch: boolean, lane = 0): boolean {
  const least = touch ? TWO_COLUMN_MIN.touch : TWO_COLUMN_MIN.mouse;
  const relief = touch ? 0 : Math.max(0, lane);
  return panelWidth - 2 * PANEL_FULL_PAD >= 2 * least + TWO_COLUMN_GAP - relief;
}

/** The width of each of the two columns in a content box of `contentWidth` (the panel less its padding). */
export function twoColumnWidth(contentWidth: number): number {
  return Math.floor((contentWidth - TWO_COLUMN_GAP) / 2);
}

// ── The duration's row in a column (DurationChips `fit`; the paket's „Tag-Wahl und Dauer einzeilig“) ──

/** The row as it is (r14-sl1): chips with 8 px beside their mono label and a 1-px frame, 4 px apart, the field „eigene“ 73 px. */
export const DURATION_ROW = { pad: 8, gap: 4, field: 73, monoEm: 0.6, frame: 1, target: 44 } as const;
/**
 * Tighter where the row would wrap in a column, only with the mouse: 4 px beside the label, the gaps and the field as they are.
 * Nachbesserung r14-sz (R14-SZ-G3): at the touch the row stays as it is – its 44-px faces touched (gap 0) where an item had no
 * clock time, 4 px apart where it had one; now „eigene“ takes a row of its own there, as in the narrow stage at the touch (r14-sl1).
 * With the mouse 4 instead of 5 px: under Windows the column at the fuge with 4 columns is 296 px (650-px panel), the row with 5
 * needed 297. DURATION_ROW_LABELS decide the look, so every item of a column shows the same build.
 */
export const DURATION_ROW_TIGHT = { pad: 4, gap: 4, field: 73 } as const;
/** The labels the look is chosen for (DurationChips): „–“ and the choices – the widest row of every item, timed or not. */
export const DURATION_ROW_LABELS: readonly string[] = ['–', ...DURATION_CHOICES.map(String)];

/** The duration row's width: its chips (labels in mono of `fontSize`, at the touch at least 44 px), the field and the gaps. */
export function durationRowWidth(labels: readonly string[], fontSize: number, touch: boolean, look: { pad: number; gap: number; field: number } = DURATION_ROW): number {
  const chips = labels.map((l) => {
    const face = Math.ceil(l.length * DURATION_ROW.monoEm * fontSize) + 2 * look.pad + 2 * DURATION_ROW.frame;
    return touch ? Math.max(DURATION_ROW.target, face) : face;
  });
  return chips.reduce((a, b) => a + b, 0) + look.field + look.gap * labels.length;
}

/** How the duration row stands in `fit` px: as it is where it fits or at the touch, else tighter (undefined `fit`: as it is). */
export function durationRowLook(labels: readonly string[], fontSize: number, touch: boolean, fit: number | undefined): { pad: number; gap: number; field: number } {
  if (touch || fit === undefined || durationRowWidth(labels, fontSize, touch) <= fit) return DURATION_ROW;
  return DURATION_ROW_TIGHT;
}
