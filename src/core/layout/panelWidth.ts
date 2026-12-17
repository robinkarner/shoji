// Width of the element panel and of the calendar's tray in stages (r14-sl1, Auftrag runde14-1.0.2-teil-b Paket SL1, E17, E19,
// E20; N214, N218
// N222, N235 Wahl B). Fixed stages per class of
// the window instead of 24 % of it (überholt: inspectorWidthFor, 320–520 px):
//
//   class    window       narrow (default)   wide
//   compact  768–1023     384                the whole view under the topbar (only through the switch, E17 c, e)
//   medium   1024–1679    384                480
//   large    from 1680    432                576
//
// The phone's operation (E11) has no class: the details are a page there. 384 is the widest content that must never wrap – the day
// choice with 8 fields of 44 px and 2 × 16 px of padding (Attrappe B). The width a view shows is the stage clamped to the most the
// view allows (panelMaxWidth: min(800, window − least area beside it); over the calendar min(800, window − 88), E17 b). When room
// runs short (E17 a) the calendar's tray gives way first (wide → narrow → drawer, trayPlace), then the panel is clamped – the stored
// value always stays. A value dragged with the mouse (r14-sz) is a whole number of px between narrow and the most.
// Stored per device, view and class in the flag store (E20): `view.panelWidth.<board|calendar|canvas|tray>.<compact|medium|large>`,
// value `narrow`, `wide` or a whole number as a string – never exported, never synced, no field in Settings
// (src/ui/state/panelWidthPref.ts reads them once at the start, as panelSidePref.ts the side).
// Pure TypeScript, deterministic.

import { BREAKPOINT_DESKTOP, boardMetricsFor, isPhoneLayout, type PanelSideView, selectionPlacement } from './breakpoints';
import { AXIS_EDGE_PX, DAY_COLUMN_MIN, DRAWER_REST_PX, TRAY_WIDE_WIDTH } from './calendarSidebar';

/** From this window width on the large class (E17). */
export const BREAKPOINT_LARGE = 1680;

/** The classes of a wide window (E17); the phone's operation has none. */
export type PanelClass = 'compact' | 'medium' | 'large';
export const PANEL_CLASSES: readonly PanelClass[] = ['compact', 'medium', 'large'];

/** The class of a window (undefined in the phone's operation, E11). */
export function panelClassFor(width: number, height: number): PanelClass | undefined {
  if (isPhoneLayout(width, height)) return undefined;
  if (width >= BREAKPOINT_LARGE) return 'large';
  if (width >= BREAKPOINT_DESKTOP) return 'medium';
  return 'compact';
}

/** The two stages of the switch (E17). */
export type PanelStage = 'narrow' | 'wide';

/** A stored width: a stage or a dragged width in px (r14-sz). */
export type PanelWidthValue = PanelStage | number;

/** The stage widths per class; compact wide is the whole view (`'full'`). */
export const PANEL_STAGE_WIDTHS: Readonly<Record<PanelClass, { narrow: number; wide: number | 'full' }>> = {
  compact: { narrow: 384, wide: 'full' },
  medium: { narrow: 384, wide: 480 },
  large: { narrow: 432, wide: 576 },
};

/** The most a panel is ever wide beside a view (E17). */
export const PANEL_MAX_WIDTH = 800;
/** Compact wide fills the view; its content keeps this padding on both sides and is not centred (E17 e). */
export const PANEL_FULL_PAD = 16;

/**
 * The views with a stored width: the element panels and the calendar's tray (E20). r14-tp2 (TP-E10): the day plan's panel too –
 * appended, the others' flags keep their order.
 */
export type PanelWidthView = 'board' | 'calendar' | 'canvas' | 'tray' | 'dayplan';
export const PANEL_WIDTH_VIEWS: readonly PanelWidthView[] = ['board', 'calendar', 'canvas', 'tray', 'dayplan'];

/** The flag store's key of a view's width in a class (E20). */
export function panelWidthFlag(view: PanelWidthView, cls: PanelClass): string {
  return `view.panelWidth.${view}.${cls}`;
}

/** A stored value → the width it names, or undefined (absent, invalid: the default narrow holds). */
export function panelWidthFromFlag(raw: string | undefined): PanelWidthValue | undefined {
  if (raw === 'narrow' || raw === 'wide') return raw;
  if (raw !== undefined && /^\d{1,4}$/.test(raw)) {
    const px = Number(raw);
    return px > 0 ? px : undefined;
  }
  return undefined;
}

/** The value to store. */
export function panelWidthFlagValue(value: PanelWidthValue): string {
  return typeof value === 'number' ? String(Math.round(value)) : value;
}

// ── Least area beside the panel (E17) ──

/**
 * The board: the KW column, the margins and one column of least width – the board's measures at that width (below 1024 px the
 * narrow ones, E19): 56 + 2 × 8 + 168 = 240 with the mouse, 280 at the touch.
 */
export function boardLeastArea(touch: boolean): number {
  const m = boardMetricsFor(0, touch);
  return m.kwWidth + 2 * m.margin + m.minColumnWidth;
}

/** The calendar: its axis (the strip or the hours'), 1 px of axis edge and every shown day with 110 px (E17). */
export function calendarLeastArea(axisWidth: number, dayCount: number): number {
  return axisWidth + AXIS_EDGE_PX + Math.max(1, dayCount) * DAY_COLUMN_MIN;
}

/** The pinboard: half the window (G7). */
export function canvasLeastArea(windowWidth: number): number {
  return windowWidth / 2;
}

/** r14-tp2 (TP-E10): the day beside the details keeps at least this width („Der Tag wird schmaler, mindestens 360 px“). */
export const DAYPLAN_LEAST_AREA = 360;

/** The most a panel may be wide beside a view of `windowWidth` that keeps `leastArea` (E17): min(800, window − least area). */
export function panelMaxWidth(windowWidth: number, leastArea: number): number {
  return Math.max(0, Math.min(PANEL_MAX_WIDTH, Math.floor(windowWidth - leastArea)));
}

/** Over the calendar (768–1327 px, E16) the panel beside nothing: min(800, window − 88) (E17 b). */
export function panelMaxOver(windowWidth: number): number {
  return Math.max(0, Math.min(PANEL_MAX_WIDTH, windowWidth - DRAWER_REST_PX));
}

// ── The panel's width ──

export interface PanelWidthInput {
  cls: PanelClass;
  /** The stored value (undefined: narrow). */
  value: PanelWidthValue | undefined;
  /** The width of the view under the topbar – compact wide fills it. */
  viewWidth: number;
  /** The most the panel may be wide where it stands (panelMaxWidth beside, panelMaxOver over the calendar). */
  maxWidth: number;
}

export interface PanelWidth {
  /** The width the panel shows. */
  width: number;
  /** The stage the switch shows: wide when wider than narrow (a dragged width too), narrow else. */
  stage: PanelStage;
  /** Compact wide: the panel fills the view (E17 c, e). */
  full: boolean;
}

/**
 * The width of the element panel (E17): the stored stage or dragged width of the class, clamped to the most where it stands; the
 * stored value is never changed by it (E20). Compact „wide“ is the whole view, only through the switch: a dragged width there stays
 * beside (E17 c).
 */
export function panelWidthFor({ cls, value, viewWidth, maxWidth }: PanelWidthInput): PanelWidth {
  const stages = PANEL_STAGE_WIDTHS[cls];
  if (value === 'wide' && stages.wide === 'full') return { width: Math.max(0, Math.round(viewWidth)), stage: 'wide', full: true };
  const want = value === 'wide' ? (stages.wide as number) : typeof value === 'number' ? Math.max(stages.narrow, value) : stages.narrow;
  const width = Math.max(0, Math.round(Math.min(want, maxWidth)));
  return { width, stage: width > stages.narrow ? 'wide' : 'narrow', full: false };
}

/** The value the switch stores: the other stage of the shown one (E17: narrow ↔ wide, from a dragged width back to narrow). */
export function panelStageToggled(shown: PanelStage): PanelStage {
  return shown === 'wide' ? 'narrow' : 'wide';
}

/**
 * The switch's name and symbol (requirement 3): „Leiste breiter“ (UnfoldHorizontal) at narrow, „Leiste schmaler“ at wide.
 * 1.1-WN-GP1 (Gebrauchsprobe GP-03, N370): where the class's wide stage fills the whole view
 * (compact, E17 c – the iPad upright) the switch says so: „Vollbild“ (Maximize2) and back „Vollbild beenden“ (Minimize2).
 */
export function panelToggleLabel(shown: PanelStage, wideFull = false): string {
  if (wideFull) return shown === 'wide' ? 'Vollbild beenden' : 'Vollbild';
  return shown === 'wide' ? 'Leiste schmaler' : 'Leiste breiter';
}

/** 1.1-WN-GP1: the class's wide stage fills the whole view (compact, E17 c). */
export function wideStageFills(cls: PanelClass | undefined): boolean {
  return !!cls && PANEL_STAGE_WIDTHS[cls].wide === 'full';
}

/** The tray's switch (requirement 4): the same symbols, named after the tray – two switches on one screen never share a name. */
export function trayToggleLabel(shown: PanelStage): string {
  return shown === 'wide' ? 'Ablage schmaler' : 'Ablage breiter';
}

// ── The day choice in one row (requirement 1) ──

/**
 * The day choice's eight cells at the touch – 44 px each (D7) and the track's 1-px frame on both sides. The narrow stage of 384 px
 * was chosen for them (Attrappe B: 8 × 44 + 2 × 16), but its content box is 351 px (the panel's 1-px edge): the track may reach at
 * most DAY_REACH_MAX px into the 16-px padding on each side to keep them in one row.
 */
export const DAY_TRACK_NEED = 8 * 44 + 2;
export const DAY_REACH_MAX = 2;

/** How far the day choice's track reaches into the padding (0 with the mouse, where it fits, or where more would be needed – 4 + 4). */
export function dayTrackReach(contentBox: number, touch: boolean): number {
  if (!touch) return 0;
  const reach = Math.ceil((DAY_TRACK_NEED - contentBox) / 2);
  return reach > 0 && reach <= DAY_REACH_MAX ? reach : 0;
}

// ── The calendar's tray (E17 d; its widths and place: calendarSidebar trayStageWidth, trayDrawerWidth, trayPlace) ──

/** The tray's stage from its stored value: a dragged width (r14-sz) at the wide stage or wider counts as wide. */
export function trayStageOf(value: PanelWidthValue | undefined): PanelStage {
  return value === 'wide' || (typeof value === 'number' && value >= TRAY_WIDE_WIDTH) ? 'wide' : 'narrow';
}

// ── A view's element panel at a window (the one rule the app asks: useSidePanel, panelWidthNow) ──

/** The calendar's widest axis (the hours', Calendar TIME_AXIS_W_HOURS) for its least area beside the panel. */
export const CALENDAR_WIDEST_AXIS = 56;

/**
 * The most a view's element panel may be wide (E17): beside the board its KW column, margins and one column, beside the calendar
 * (from 1328 px) the week with the hours' axis – the widest least area, so a dragged width (r14-sz) never squeezes a day under 110
 * px whatever the calendar shows (the stages fit every view) –, over the calendar the window less 88 px, over the pinboard half
 * the window. r14-tp2 (TP-E10): beside the day plan the day keeps 360 px.
 */
export function panelMaxFor(view: PanelSideView, placement: 'inflow' | 'overlay' | 'route', windowWidth: number, touch: boolean): number {
  if (view === 'board') return panelMaxWidth(windowWidth, boardLeastArea(touch));
  if (view === 'canvas') return panelMaxWidth(windowWidth, canvasLeastArea(windowWidth));
  if (view === 'dayplan') return panelMaxWidth(windowWidth, DAYPLAN_LEAST_AREA);
  return placement === 'inflow' ? panelMaxWidth(windowWidth, calendarLeastArea(CALENDAR_WIDEST_AXIS, 7)) : panelMaxOver(windowWidth);
}

/** A view's element panel at a window size: what it shows, and the room the view beside keeps (compact wide: the narrow stage's). */
export interface PanelWidthAt {
  shown: PanelWidth;
  beside: number;
}

/** No stage: the phone (the details are a page). */
const NO_WIDTH: PanelWidth = { width: 0, stage: 'narrow', full: false };

/**
 * The one rule of the element panel's width at a window (r14-sl1): its view's stored value in the window's class, clamped where it
 * stands – useSidePanel and the readers at an event (panelWidthNow) ask it alike. `viewWidth`: the view under the topbar (the window
 * less its safe sides).
 * Precedence in the calendar (E17 a; Nachbesserung R14-SL1-B6: one way, the app's): the panel's stage holds here; the room beside it
 * (`beside`, in the flow from 1328 px) is the calendar's width, and the tray gives way in it first (calendarSidebar trayPlace: wide →
 * narrow → drawer) – the panel is clamped only by its most. Example (the Abnahme): 1440, week, tray open, panel wide – the panel 480,
 * beside it 960: 960 − 248 − 36 − 1 < 7 × 110, the tray as the drawer.
 */
export function panelWidthAt(view: PanelSideView, windowWidth: number, windowHeight: number, viewWidth: number, value: PanelWidthValue | undefined, touch: boolean): PanelWidthAt {
  const cls = panelClassFor(windowWidth, windowHeight);
  const placement = selectionPlacement(view, windowWidth, windowHeight);
  if (!cls || placement === 'route') return { shown: NO_WIDTH, beside: 0 };
  const maxWidth = panelMaxFor(view, placement, windowWidth, touch);
  const shown = panelWidthFor({ cls, value, viewWidth, maxWidth });
  return { shown, beside: shown.full ? panelWidthFor({ cls, value: 'narrow', viewWidth, maxWidth }).width : shown.width };
}
