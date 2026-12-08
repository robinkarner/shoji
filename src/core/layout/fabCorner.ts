// Where the floating „+“ stands (r14-gf7; Robin N215-6 „das größte Problem, dass es nicht ganz unten in der Ecke ist … wie bei
// Google … in jedem Format“; Auftrag runde14-1.0.1 Paket GF7 requirement 2, E5): in the corner, the way Material places its
// floating action button – 16 px from the right and the bottom edge (Material's margin for the FAB) – and, where the system keeps
// a zone at the bottom (home indicator: iPhone 34 pt, iPad 20 pt), standing on that zone's edge, never in it. Until r14-gf7 the
// button stood 20 px ABOVE the safe area (iPad 40 pt from the screen's foot, iPhone 54 pt): Robin saw it float, not sit in the
// corner (his picture 4 of N217). Google's own apps on the iPhone sit just there (his picture 8: ≈ 16 pt from the right, ≈ 32 pt
// from the foot with a 34-pt safe area). Only the place: the look of the pair stays until 1.0.2.
// One rule for everything that stands at the button's place or keeps room for it: the pair itself (CreateFab), the phone's delete
// bar, the board's multiple choice bar (SelectionBar), the toast above the button and the scroll room below the last row.

/** The floating „+“ (Plan §6.3). */
export const FAB_SIZE = 56;
/** Material's margin for the floating action button: from the right edge and, without a system zone, from the bottom edge. */
export const FAB_MARGIN = 16;
/** Between the button and a toast above it (handy-11). */
export const FAB_TOAST_GAP = 12;

/** Inset values from the system are never negative; anything else counts as none. */
function zone(inset: number): number {
  return Number.isFinite(inset) && inset > 0 ? inset : 0;
}

/**
 * Distance of the button's foot from the window's bottom edge: Material's margin, or the safe area below where that is wider –
 * the button stands on the zone's edge (iPhone 34, iPad 20, the web 16), never the margin on top of the zone.
 */
export function fabBottom(insetBottom: number): number {
  return Math.max(FAB_MARGIN, zone(insetBottom));
}

/**
 * Distance of the pair's right edge from the view's right edge: Material's margin from the edge of what the view shows – beside the
 * scroll bar a browser draws inside the view's scroll area (`barRight`: web with classic bars, 10 px; floating bars and natively
 * 0). One rule for the board and the calendar, so the pair stands at the same place in both (Nachbesserung r14-gf7, R14-GF7-G2).
 */
export function fabRight(barRight = 0): number {
  return FAB_MARGIN + zone(barRight);
}

/**
 * How far the pair moves left beside an open details overlay on the right (`cover` px of the view's right edge): it keeps Material's
 * margin from the overlay's edge – the scroll bar it stood beside lies under the overlay then, so its room does not count twice
 * (R14-GF7-G2: 26 or 31 px beside the overlay instead of 16).
 */
export function fabCoverShift(cover: number, barRight = 0): number {
  return Math.max(0, zone(cover) - zone(barRight));
}

/** How far the button's foot stands above the safe area (0 where the zone is higher than the margin). */
export function fabAboveSafeArea(insetBottom: number): number {
  return fabBottom(insetBottom) - zone(insetBottom);
}

/**
 * r14-kl (Auftrag runde14-1.0.2-teil-a, Paket KL requirement 2): the height of a scroll content below which the „Löschen“ bar may
 * stand at the button's place – `height` at rest; `room` more while the bar stands (`standing`), so the content's end scrolls clear
 * above the bar, and while the view still reaches into that room (`scrollTop` past the end without it): letting it go then would
 * pull the content under the finger. `viewport` = the view's height. A worklet (the calendar's BarRoom maps it).
 * Nachbesserung r14-kl (R14-KL-B2, G6 „nichts scrollt, was nicht scrollen soll“): only a content that scrolls at rest gains the
 * room – one that fits its view („Zeitbereiche“ with the mouse) would show a scroll bar only while lifted; its last section
 * reaches above the bar anyway.
 */
export function contentWithBarRoom(height: number, room: number, viewport: number, standing: boolean, scrollTop: number): number {
  'worklet';
  if (!(room > 0) || !(height > viewport + 0.5)) return height;
  return standing || scrollTop > height - viewport + 0.5 ? height + room : height;
}

/**
 * The toast's distance above the safe area (Toast adds the safe area itself) while it stands above the button: the button's foot
 * above the zone, the room a scroll bar at the foot takes (`extraBottom`), the button and the gap.
 */
export function fabToastInset(insetBottom: number, extraBottom = 0): number {
  return fabAboveSafeArea(insetBottom) + Math.max(0, extraBottom) + FAB_SIZE + FAB_TOAST_GAP;
}
