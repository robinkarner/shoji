// Place of the calendar's tray (r14-ka2, Auftrag runde14-1.0.2-teil-b Paket KA2, E15; Robin N214 „es ist irgendwie schon komisch,
// dass das nicht seitlich angezeigt wird“, N224 „Logischerweise muss die Ablage dann rechts sein oder links, je nachdem.“, N235
// Wahl A, Frage 3). The tray always stands at the side – BESIDE the grid as the bar while every day of the shown view keeps
// DAY_COLUMN_MIN next to it, otherwise as the DRAWER from the left over the grid (no scrim, the grid does not move); in the
// phone's operation (E11) always the drawer:
//
//   day column = (calendar width − bar − time axis − 1 px axis edge) / days
//
// The calendar width includes the bar, i.e. it is the window without in-flow details (E16: from 1328 px), so the decision never
// depends on its own result. The axis is the shown view's: the strip of the time ranges (E12, 36 / 44 px) or the hours' axis.
// Beside, open or closed follows the stored choice (`trayCollapsed`); the drawer starts closed in every session.
// Überholt durch r14-ka2 (E15): die Fensterregel (ab 1280 px und Seitenverhältnis 1,45, `sidebarPossible`), der Ort „Zeile oben“
// (`row`, die Ablage-Zeile mit Chips) und der Ort „Kopf“ (`head`) als eigener Ort – der Knopf im Kalenderkopf ist jetzt der Griff
// jeder geschlossenen Ablage.

/** Width of the open bar: 17 % of the window, 248–320 px. */
const SIDEBAR_SHARE = 0.17;
export const SIDEBAR_MIN_W = 248;
export const SIDEBAR_MAX_W = 320;
/** Every day column keeps at least this width beside the bar (K06). */
export const DAY_COLUMN_MIN = 110;
/** Right edge of the time axis (1 px), as in the calendar's column width. */
export const AXIS_EDGE_PX = 1;
/** The drawer leaves at least this much of the window free on its right (E15: never wider than the window − 88 px). */
export const DRAWER_REST_PX = 88;

/** Width of the open bar for a window width. */
export function sidebarWidthFor(windowWidth: number): number {
  return Math.round(Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, windowWidth * SIDEBAR_SHARE)));
}

/** Width of the drawer: as wide as the bar, at most the window less DRAWER_REST_PX. */
export function drawerWidthFor(windowWidth: number): number {
  return Math.max(0, Math.min(sidebarWidthFor(windowWidth), windowWidth - DRAWER_REST_PX));
}

/** The tray's stages (r14-sl1, E17 d): narrow is the bar of today (sidebarWidthFor), wide 384 px. */
export type TrayStage = 'narrow' | 'wide';
export const TRAY_WIDE_WIDTH = 384;
/** r14-sz (E17 d): the tray's width as stored – a stage or a width dragged with the mouse (px between narrow and wide). */
export type TrayWidth = TrayStage | number;

/** Width of the tray's stage (or of a dragged width, kept between narrow and wide) at a window width (wide never narrower than narrow). */
export function trayStageWidth(windowWidth: number, stage: TrayWidth = 'narrow'): number {
  const narrow = sidebarWidthFor(windowWidth);
  const wide = Math.max(narrow, TRAY_WIDE_WIDTH);
  if (typeof stage === 'number') return Math.min(wide, Math.max(narrow, Math.round(stage)));
  return stage === 'wide' ? wide : narrow;
}

/** The drawer in the tray's stage: at most the window less DRAWER_REST_PX (E17 d, „in der Schublade dieselbe Stufe“). */
export function trayDrawerWidth(windowWidth: number, stage: TrayWidth = 'narrow'): number {
  return Math.max(0, Math.min(trayStageWidth(windowWidth, stage), windowWidth - DRAWER_REST_PX));
}

/** Width per day column beside a bar of `barWidth`. */
export function dayWidthBeside(width: number, barWidth: number, axisWidth: number, dayCount: number): number {
  return (width - barWidth - axisWidth - AXIS_EDGE_PX) / Math.max(1, dayCount);
}

/** Place of the tray in the calendar. */
export type TrayPlace = 'bar' | 'drawer';

export interface TrayPlaceInput {
  windowWidth: number;
  /** Width of the calendar including the bar – the window without in-flow details (measured, or estimated before). */
  width: number;
  /** The shown view's time axis: the strip of the time ranges (E12) or the hours' axis. */
  axisWidth: number;
  /** Days of the shown view (day 1, 3 days 3, week 7). */
  dayCount: number;
  /** The phone's operation (E11: narrower than 768 or lower than 500 px) – always the drawer. */
  phone: boolean;
  /**
   * r14-sl1 (E17 a, d): the chosen stage (default narrow). Wide stands beside while every day keeps 110 px, else narrow, else the
   * drawer – the tray gives way before the details; the drawer keeps the chosen stage. The phone's drawer is always narrow.
   * r14-sz: a dragged width (px) the same way – beside while every day keeps 110 px, else narrow, else the drawer in that width.
   */
  stage?: TrayWidth;
  /**
   * Nachbesserung r14-sl1 (R14-SL1-G7): the day body's scroll bar lane (classic bars: SCROLL_AREA_STABLE keeps it while nothing
   * scrolls; 0 where bars float and natively) – the days are that much narrower, so it counts against the 110 px as well (at 1440
   * beside 384-px details a lane of 10 px left 108.9 px a day beside the narrow bar).
   */
  lane?: number;
}

export interface TrayPlaceResult {
  place: TrayPlace;
  /** Width of the bar (place 'bar') or of the drawer (place 'drawer'). */
  width: number;
  /** Width per day column that remains beside the bar; for the drawer the grid's own (it lies over the grid). */
  dayWidth: number;
  /** The stage shown (r14-sl1): beside the one that fits, the drawer the chosen one; a dragged width counts as wide from 384 px on. */
  stage: TrayStage;
  /** r14-sz: the width value shown – the stage, or the dragged px where it stands. */
  shown: TrayWidth;
}

/** The stage a width value shows as (the switch): wide from TRAY_WIDE_WIDTH on. */
function stageOf(value: TrayWidth): TrayStage {
  return value === 'wide' || (typeof value === 'number' && value >= TRAY_WIDE_WIDTH) ? 'wide' : 'narrow';
}

/** Bar beside the grid or drawer over it (E15), in the chosen stage or the narrower one that fits (r14-sl1, E17 a, d). */
export function trayPlace(input: TrayPlaceInput): TrayPlaceResult {
  const { windowWidth, axisWidth, dayCount, phone, stage = 'narrow', lane = 0 } = input;
  const width = input.width - Math.max(0, lane);
  if (!phone) {
    for (const s of stage === 'narrow' ? (['narrow'] as const) : ([stage, 'narrow'] as const)) {
      const barW = trayStageWidth(windowWidth, s);
      const beside = dayWidthBeside(width, barW, axisWidth, dayCount);
      if (beside >= DAY_COLUMN_MIN) return { place: 'bar', width: barW, dayWidth: beside, stage: stageOf(s), shown: s };
    }
  }
  const shown = phone ? 'narrow' : stage;
  return { place: 'drawer', width: trayDrawerWidth(windowWidth, shown), dayWidth: dayWidthBeside(width, 0, axisWidth, dayCount), stage: stageOf(shown), shown };
}

// Open or closed (requirements 1, 3 and 7). Beside, the stored choice decides (`trayCollapsed`); the drawer has its own state in
// the session and starts closed. The one handle (TrayToggle) flips whichever is shown. When the place changes, what was shown
// stays shown (requirement 7: „offen/zu bleiben beim Wechsel zwischen daneben und Schublade erhalten“ – turning the iPad from
// 1180 × 820 to 820 × 1180 and back keeps an open tray open) – except when the in-flow details alone moved the tray: they took
// the bar's room (K06), the tray steps into its handle as before and comes back as the bar when they close (P08-B15: the details
// never make anything appear over the grid).

/** Why the tray's place changed. */
export type TraySwitchCause = 'details' | 'other';

export interface TraySwitchInput {
  from: TrayPlace;
  to: TrayPlace;
  /** The in-flow details alone changed the calendar's width (window and view stayed). */
  cause: TraySwitchCause;
  /** Stored choice of the bar (setting `trayCollapsed`). */
  collapsed: boolean;
  /** The drawer's state in the session. */
  drawerOpen: boolean;
  /**
   * The user opened or closed the drawer since the tray became the drawer. Only then does its state carry back to the bar's
   * stored choice – a drawer the details or the start left closed never overwrites the stored „open“.
   */
  drawerChosen?: boolean;
}

/** The drawer's state and the bar's stored choice after a change of place (unchanged where nothing switched). */
export function trayAfterSwitch(input: TraySwitchInput): { drawerOpen: boolean; collapsed: boolean } {
  const { from, to, cause, collapsed, drawerOpen, drawerChosen = false } = input;
  if (from === to) return { drawerOpen, collapsed };
  if (to === 'drawer') return { drawerOpen: cause === 'details' ? false : !collapsed, collapsed };
  // back beside: the bar shows what the user left the drawer showing – unless the details had only lent its room or nobody
  // touched the drawer (the stored choice returns)
  return { drawerOpen: false, collapsed: cause === 'details' || !drawerChosen ? collapsed : !drawerOpen };
}

/** The drawer closes when the details open on its side (requirement 3: the device's choice „Details links“). */
export function drawerYieldsTo(detailsEdge: 'left' | 'right' | undefined): boolean {
  return detailsEdge === 'left';
}
