// Breakpoints und feste Maße des Boards (Plan §5.4, §6.5). Theme und Dichte sind eigene Achsen.
// r14-fo (E11, Robin N224 „Das Problem heute sieht man quer vom Kalender nichts.“, N235 Ansatz A R1): the phone's operation follows
// the width AND the height – isPhoneLayout is the one place of that rule; every operation (form of a view, details as a page,
// sheets, the phone's bar) asks it, through usePhoneLayout/phoneLayoutNow (src/ui/common/usePhoneLayout.ts). What only depends on
// the room across (columns, axes, menu widths) keeps the width (Nachweis r14-fo, table; guard tests/unit/phoneLayoutGuard.test.ts).

import type { ViewKey } from '../domain/types';

type LayoutMode = 'desktopWide' | 'desktop' | 'tablet' | 'mobile';

export const BREAKPOINT_TABLET = 768;
export const BREAKPOINT_DESKTOP = 1024;
const BREAKPOINT_WIDE = 1440;

/**
 * Below this window height the phone's operation holds at every width (E11, A R1). The iPhone across is 390 px high (844 × 390,
 * 932 × 430 for the largest), the smallest iPad window (iPad mini across, Split View) 744 – 500 lies between with room on both
 * sides; a desktop browser window lower than 500 px has no room for the tablet's bar, a view and a panel either.
 */
export const PHONE_HEIGHT_BELOW = 500;

/**
 * R14-FO-G1 (r14-fo, G5 „Kontextfest“, Robin N222 „nicht robust in jedem Format“): the widest the phone's form of a page (the
 * item's page) and of the board's list stands; a wider window in the phone's operation (a desktop window lower than 500 px, 1440 ×
 * 480) shows it in the middle – as the settings (760) and the Markdown editor already do – instead of stretching a week stepper or
 * a card over 1400 px. 840: the widest iPhone across keeps its full width (956 − 2 × 62 px safe area = 832).
 */
export const PHONE_PAGE_MAX_WIDTH = 840;

/** E11: the phone's operation – the window narrower than 768 px OR lower than 500 px (until r14-fo only the width). */
export function isPhoneLayout(width: number, height: number): boolean {
  return width < BREAKPOINT_TABLET || height < PHONE_HEIGHT_BELOW;
}

/**
 * Which of the rule's two limits holds a window in the phone's operation (R14-FO-B3/G5: a hint names the limit it waits for – at
 * 844 × 390 the height, not the width).
 */
export function phoneLayoutLimits(width: number, height: number): { narrow: boolean; low: boolean } {
  return { narrow: width < BREAKPOINT_TABLET, low: height < PHONE_HEIGHT_BELOW };
}

/** The layout of a window; below the phone's rule (isPhoneLayout) always 'mobile'. */
export function modeFor(width: number, height: number): LayoutMode {
  if (isPhoneLayout(width, height)) return 'mobile';
  if (width >= BREAKPOINT_WIDE) return 'desktopWide';
  if (width >= BREAKPOINT_DESKTOP) return 'desktop';
  return 'tablet';
}

export const KW_COLUMN_WIDTH = 88;
export const BOARD_MARGIN = 16; // links und rechts → 32 gesamt
export const COLUMN_GAP = 12;
export const COLUMN_MIN_WIDTH = 168;
export const INSPECTOR_WIDTH = 320;

/** Schmales Board (768–1023 px, iPad hoch; Runde 11 D8): KW-Spalte 56 px, Rand 8 px – die Spalten bekommen den Platz. */
export const KW_COLUMN_WIDTH_NARROW = 56;
const BOARD_MARGIN_NARROW = 8;
/**
 * Least width of a column at the touch (r14-ks, E21; Robin N222 „Schlitzer“, Überläufe Fund 4): 208 px (before 150, D8: four
 * columns in the iPad 9.7″ held upright) – a card's title keeps at least 135 px and no word breaks in the middle in the profile
 * „voll“. More columns than fit: the board scrolls sideways, whole columns (overflowColumnWidth). With a mouse 168 as before.
 */
export const COLUMN_MIN_WIDTH_TOUCH = 208;

/** Feste Maße der Board-Matrix für eine Fensterbreite und Zeigerart. */
export interface BoardMetrics {
  kwWidth: number;
  margin: number;
  minColumnWidth: number;
}

/** Standardmaße (Desktop): KW 88, Rand 16, Spalten ab 168 px. */
export const BOARD_METRICS: BoardMetrics = { kwWidth: KW_COLUMN_WIDTH, margin: BOARD_MARGIN, minColumnWidth: COLUMN_MIN_WIDTH };

/**
 * Maße der Matrix: unter 1024 px schmale KW-Spalte und Ränder (D8); am Touch Spalten ab 208 px (r14-ks, E21), mit Maus ab 168 px.
 * r14-sl1 (E19): `boardWidth` is the board's own width (the window less the panel beside it), no longer the window's – with the
 * panel beside the board at 1440 px (1056) the board keeps its wide measures, at 1180 (796) it takes the narrow ones.
 */
export function boardMetricsFor(boardWidth: number, touch: boolean): BoardMetrics {
  const narrow = boardWidth < BREAKPOINT_DESKTOP;
  return {
    kwWidth: narrow ? KW_COLUMN_WIDTH_NARROW : KW_COLUMN_WIDTH,
    margin: narrow ? BOARD_MARGIN_NARROW : BOARD_MARGIN,
    minColumnWidth: touch ? COLUMN_MIN_WIDTH_TOUCH : COLUMN_MIN_WIDTH,
  };
}

/**
 * Wie viele Spalten passen nebeneinander, ohne unter die Mindestbreite zu fallen (mindestens eine)? `width` ist die Breite des
 * Boards selbst (Fenster minus Leiste). (The reserve `extraRight` for „+ am Ende“ of the edit mode went with r12s/p12 req. 7 –
 * the field lies over the margin; removed in the Sammel-Nachbesserung of Los B, P12-B7.)
 * r12s/p11: the board no longer hides the columns beyond this number (Runde 11 D8 overturned, Leitung 4 (a)) – it is the number of
 * whole columns a board that scrolls sideways shows at offset 0 (boardScroll overflowColumnWidth, decision 4 (c)).
 */
export function columnsThatFit(width: number, metrics: BoardMetrics): number {
  const available = width - metrics.kwWidth - 2 * metrics.margin;
  return Math.max(1, Math.floor((available + COLUMN_GAP) / (metrics.minColumnWidth + COLUMN_GAP)));
}

/**
 * Ab dieser Breite liegt der Inspector in-flow: 88 + 32 + 320 + 5·168 + 4·12. r14-sl1: the boundary of the calendar's details only
 * (E16: over the calendar 768–1327 px) – the board's panel stands beside it from 768 px on (E19, selectionPlacement).
 */
export const INSPECTOR_INFLOW_MIN = KW_COLUMN_WIDTH + 2 * BOARD_MARGIN + INSPECTOR_WIDTH + 5 * COLUMN_MIN_WIDTH + 4 * COLUMN_GAP;

// Überholt durch r14-sl1 (E17): inspectorWidthFor (24 % des Fensters, 320–520 px) – the panel's width comes in stages per class
// from core/layout/panelWidth (panelWidthFor), the same at every place (placement, cover, tap beside, camera).

/**
 * Below this window width the details are a full-screen route (the phone); from here on they are a panel beside the view (its
 * edge from sideEdge) – in-flow or as an overlay (r12s/p10 requirement 1a, E-06 A: „Auch am iPad hoch kommt dann eine Leiste
 * statt der Vollbild-Seite“; V020).
 * The one place of that boundary: placement, the route's hand-over to the panel and the second-tap guard all ask
 * inspectorPlacement. Until r12s/p10 it was BREAKPOINT_DESKTOP (1024): the iPad in portrait got the route. r14-fo (E11, AS-47):
 * the route also below PHONE_HEIGHT_BELOW – inspectorPlacement asks isPhoneLayout.
 */
export const DETAILS_ROUTE_BELOW = BREAKPOINT_TABLET;

/**
 * Wo die Details stehen: ab 1328 px in-flow, 768–1327 px als Overlay (r12s/p10: vorher erst ab 1024), in der Handy-Bedienung
 * (isPhoneLayout: schmaler als 768 px oder niedriger als 500 px, r14-fo E11) als Vollbild-Route. r14-sl1: the rule of the
 * calendar's details (E16); the board's stand beside it from 768 px on and the pinboard's over it (selectionPlacement). Überholt
 * durch r14-sl1 (E19, Robin N235 Frage 4 „eher Nein“): `columnCount` (Board, Runde 11 D11: 1024–1327 nach Platz in-flow oder
 * Overlay) – das Board hat keine Leiste mehr über sich.
 */
export function inspectorPlacement(width: number, height: number): 'inflow' | 'overlay' | 'route' {
  if (isPhoneLayout(width, height)) return 'route';
  if (width >= INSPECTOR_INFLOW_MIN) return 'inflow';
  return 'overlay';
}

/**
 * Where a view's element panel stands (r14-sl1): the board's beside it from 768 px on (E19 „Keine Leiste über dem Board“), the
 * calendar's by inspectorPlacement (E16: over it 768–1327 px), the pinboard's over it at every width (G7, C-E3); a page in the
 * phone's operation (E11). Views without an element panel follow the details' rule.
 */
export function selectionPlacement(view: ViewKey, width: number, height: number): 'inflow' | 'overlay' | 'route' {
  if (isPhoneLayout(width, height)) return 'route';
  // r14-tp2 (TP-E10): the day plan's details beside the day like the board's (E19) – the day gets narrower, never covered
  if (view === 'board' || view === 'dayplan') return 'inflow';
  if (view === 'canvas') return 'overlay';
  return inspectorPlacement(width, height);
}

// ── Side panel of a view (r12c/p15a, ViewShell, C-E3) ──

/** From here on the library of „Editor & Dateien“ stands in flow beside the editor; below it is a page of its own (C-E3). */
export const LIBRARY_INFLOW_MIN = BREAKPOINT_DESKTOP;
/** Library width: 22 % of the window, at least 280 (two lines of a title and its date stay readable), at most 360. */
export const LIBRARY_MIN_WIDTH = 280;
export const LIBRARY_MAX_WIDTH = 360;
const LIBRARY_SHARE = 0.22;

/**
 * Width of the persistent library column (C-E3, Apple Notes/Obsidian: a list beside the editor that is always there): 0 below
 * LIBRARY_INFLOW_MIN (then the library is a page), else 22 % of the window between 280 and 360 px – narrower than the details
 * (core/layout/panelWidth, from 384 px), the editor keeps the room. Only asked while the library stands in flow (sidePlacement 'persistent').
 */
export function libraryWidthFor(windowWidth: number): number {
  if (windowWidth < LIBRARY_INFLOW_MIN) return 0;
  return Math.round(Math.min(LIBRARY_MAX_WIDTH, Math.max(LIBRARY_MIN_WIDTH, windowWidth * LIBRARY_SHARE)));
}

/** How a view's side panel behaves: open with a selection (details), or always there (the library). */
export type SideMode = 'selection' | 'persistent';

/**
 * Where a view's side panel stands. 'selection' follows the details' rule (inspectorPlacement) – no second boundary; with
 * `overlayOnly` (the pinboard, C-E3: the surface keeps its full width, no world point wanders under the pointer) it is an
 * overlay at every width from 768 px on. 'persistent' (the library) stands in flow from LIBRARY_INFLOW_MIN, below that it is a
 * page of its own ('route'). r14-fo (E11): in the phone's operation (isPhoneLayout, also below 500 px high) both are a page.
 * r14-sl1 (E19): with `view` the element panel's rule of that view (selectionPlacement – the board's beside it from 768 px on).
 */
export function sidePlacement(mode: SideMode, width: number, height: number, overlayOnly = false, view?: ViewKey): 'inflow' | 'overlay' | 'route' {
  if (mode === 'persistent') return width >= LIBRARY_INFLOW_MIN && !isPhoneLayout(width, height) ? 'inflow' : 'route';
  const placement = view ? selectionPlacement(view, width, height) : inspectorPlacement(width, height);
  return overlayOnly && placement === 'inflow' ? 'overlay' : placement;
}

/** The window edge a view's side panel stands at (in flow and as an overlay). */
export type SideEdge = 'left' | 'right';

/**
 * The views with an element panel of their own (`selection`): its side is a choice of the device (r13-kl1, KL1-E1). r14-tp2
 * (TP-E10): the day plan too – appended, the stored flags of the others keep their order (storedNames.test.ts).
 */
export type PanelSideView = 'board' | 'calendar' | 'canvas' | 'dayplan';
export const PANEL_SIDE_VIEWS: readonly PanelSideView[] = ['board', 'calendar', 'canvas', 'dayplan'];

/** The device's choice per view (core/layout/panelSide reads it from the flag store); a view left out takes its default. */
export type PanelSides = Readonly<Partial<Record<PanelSideView, SideEdge>>>;

/**
 * The side of each element panel without a choice of the device (r13-kl1, KL1-E1). The board on the left (Robin N125 V481:
 * „standard positionierung detailansicht wochenboard bitte schon noch links.“ – overturns N083 V389 for the board, which G5 had put
 * on the right); the calendar (G6: from the left tray | grid | details, its tray stays on the left) and the pinboard (G7: its camera
 * frees a chosen card beside the panel, core/canvas/camera.ts) on the right (N083 V389 „element seitenmenü … bitte rechts“, N095 V408
 * „Nur die Element-Leiste“). Without a choice board and calendar stand on different sides – the younger N125 against N037 „bitte
 * immer links … vereinheitlichen“ (V060); each view can be switched (menu „Ansicht“, Einstellungen › Darstellung). r14-tp2 (TP-E10):
 * the day plan's on the right („Grundseite rechts“).
 */
export const PANEL_SIDE_DEFAULTS: Readonly<Record<PanelSideView, SideEdge>> = { board: 'left', calendar: 'right', canvas: 'right', dayplan: 'right' };

/** Has `view` an element panel whose side the device chooses? („Editor & Dateien“ has none: its library is persistent.) */
export function isPanelSideView(view: ViewKey): view is PanelSideView {
  return view === 'board' || view === 'calendar' || view === 'canvas' || view === 'dayplan';
}

/**
 * Where a view's side panel stands (r13-g5 G5-E1, r13-kl1 KL1-E1): the element panel (`selection`) at the device's choice for the
 * view (`sides`), else at its default (PANEL_SIDE_DEFAULTS); the library (`persistent`) always on the left – the source to drag
 * from (V408 keeps the library and the calendar's tray left). The width rule (sidePlacement) is the same on either edge.
 */
export function sideEdge(mode: SideMode, view: ViewKey, sides: PanelSides = {}): SideEdge {
  if (mode === 'persistent' || !isPanelSideView(view)) return 'left';
  return sides[view] ?? PANEL_SIDE_DEFAULTS[view];
}
