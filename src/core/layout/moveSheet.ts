// The sheet „Verschieben nach“ (r14-mw, Auftrag runde14-1.0.2-teil-c Paket MW, E24, E25; Robin N222 „So kleine Menüs dann
// verschachtelt“, N237): its forms and widths, the five weeks of its week bar and where it stands. Pure TypeScript, deterministic.
//
// Forms (E25): with a mouse two columns (Woche, Tag, Zeit left, Spalte right), at the touch from 768 px one column, in the phone's
// operation a sheet from below over the whole width; where two columns do not fit by E24 it stands in one. Widths from the details'
// parts: a column holds the week bar (seven cells: ‹, five weeks, ›), the day choice (eight cells, at the touch 8 × 44 + its frame,
// DAY_TRACK_NEED) and the longest column chip whole (40 characters, the profile „voll“); 16 px padding as the details (CONTENT_PAD),
// 24 between the columns as the two-column details (TWO_COLUMN_GAP), 1-px frame: 2 × 312 + 24 + 2 × 16 + 2 = 682 with a mouse,
// 368 + 2 × 16 + 2 = 402 in one column.
// Place (E24): first under the element, else over it, else beside it on the side with more room, never on it (placeMenuInRoom with
// the element, MF's rule); from a button or a point as a menu there. A sheet taller than its room keeps its head, its content scrolls.

import { addWeeks, compareWeeks } from '../domain/isoWeek';
import type { IsoWeek } from '../domain/types';
import { type AnchorRect, type ElementRoom, MENU_EDGE, type MenuInRoom, placeMenuInRoom, type SafeSides } from './menuPlacement';
import { TWO_COLUMN_GAP } from './panelSnap';

/** The sheet's side padding (the details' CONTENT_PAD) and its frame. */
export const MOVE_SHEET_PAD = 16;
export const MOVE_SHEET_FRAME = 1;
/** A column's width: with a mouse in two columns, and the one column (touch, and with a mouse where two do not fit). */
export const MOVE_SHEET_COLUMN = { two: 312, one: 368 } as const;
/** The gap between the two columns (the two-column details, E18). */
export const MOVE_SHEET_GAP = TWO_COLUMN_GAP;

/** two: with a mouse, side by side; one: the touch from 768 px (and a mouse without room for two); bottom: the phone's sheet. */
export type MoveSheetForm = 'two' | 'one' | 'bottom';

/** A column's width in `form` (the bottom sheet: the window less the padding). */
export function moveSheetColumnWidth(form: MoveSheetForm, windowWidth = 0): number {
  if (form === 'two') return MOVE_SHEET_COLUMN.two;
  if (form === 'one') return MOVE_SHEET_COLUMN.one;
  return Math.max(0, Math.round(windowWidth) - 2 * MOVE_SHEET_PAD);
}

/** The sheet's outer width in `form` (two 682, one 402; the bottom sheet the window's). */
export function moveSheetWidth(form: MoveSheetForm, windowWidth = 0): number {
  if (form === 'bottom') return Math.max(0, Math.round(windowWidth));
  const columns = form === 'two' ? 2 * MOVE_SHEET_COLUMN.two + MOVE_SHEET_GAP : MOVE_SHEET_COLUMN.one;
  return columns + 2 * MOVE_SHEET_PAD + 2 * MOVE_SHEET_FRAME;
}

/** The form a sheet starts in: the phone's operation from below, the touch in one column, a mouse in two. */
export function moveSheetStartForm(phone: boolean, touch: boolean): MoveSheetForm {
  if (phone) return 'bottom';
  return touch ? 'one' : 'two';
}

// ── The week bar: five weeks, the item's own in the middle, ‹ › page by five ──

/** How many weeks the bar shows, and how far a press on ‹ or › pages. */
export const MOVE_WEEKS = 5;

/** The first week of the bar that shows `week` in its middle. */
export function weekBarStart(week: IsoWeek): IsoWeek {
  return addWeeks(week, -Math.floor(MOVE_WEEKS / 2));
}

/** The five weeks from `first`. */
export function weekBarWeeks(first: IsoWeek): IsoWeek[] {
  return Array.from({ length: MOVE_WEEKS }, (_, i) => addWeeks(first, i));
}

/** ‹ (−1) or › (+1): the bar's first week five weeks earlier or later. */
export function weekBarPage(first: IsoWeek, dir: -1 | 1): IsoWeek {
  return addWeeks(first, dir * MOVE_WEEKS);
}

/**
 * The bar after the item's week changed (a pick, „Andere …“, Strg+Z): it stays where it is while it shows the week – a pick in it
 * moves nothing under the pointer –, else it shows the week in its middle again.
 */
export function weekBarFollow(first: IsoWeek, week: IsoWeek): IsoWeek {
  const last = addWeeks(first, MOVE_WEEKS - 1);
  return compareWeeks(week, first) >= 0 && compareWeeks(week, last) <= 0 ? first : weekBarStart(week);
}

// ── Place (E24) ──

/** Where the sheet opens from: the element (its rectangle and its room under the head bar), a button, or a point. */
export type MoveSheetAnchor = { element: AnchorRect; room?: ElementRoom } | { button: AnchorRect } | { point: { x: number; y: number } };

export interface MoveSheetSpot extends MenuInRoom {
  /** It stands whole under, over or beside its element (or its button, its point) – neither cut nor clamped. */
  whole: boolean;
}

/**
 * Where a sheet of `size` stands with a mouse or at the touch from 768 px (E24, MF's rule placeMenuInRoom): under, over or beside the
 * element, never on it; taller than its room it is cut to it (`height`; its content scrolls). The host tries two columns first and
 * takes one where `whole` is false (E25 „Passt zweispaltig nicht nach E24, steht es einspaltig“). Sammelrunde Los 1.0.2-C
 * (R14-MW-G4, the mock-up's board: x 113 = the card's left edge): under or over the element it begins at the element's left edge
 * where it fits whole there, else it keeps the menu's place (its right edge flush with the element's, kept in the window) – a wide
 * sheet under a card at the window's left no longer hangs at the window's edge over the week column.
 */
export function placeMoveSheet(anchor: MoveSheetAnchor, size: { width: number; height: number }, viewport: { width: number; height: number }, safe?: SafeSides): MoveSheetSpot {
  const spot = placeMenuInRoom(anchor, size, viewport, { edge: MENU_EDGE, safe });
  let left = spot.left;
  if ('element' in anchor && (spot.side === 'below' || spot.side === 'above')) {
    const x = anchor.element.x;
    if (x >= (safe?.left ?? 0) + MENU_EDGE && x + size.width <= viewport.width - (safe?.right ?? 0) - MENU_EDGE) left = x;
  }
  return { ...spot, left, whole: spot.side !== 'clamped' && spot.height >= size.height };
}

/**
 * Where the toast stands while the sheet is open (Sammelrunde Los 1.0.2-C, R14-MW-G3): never on the sheet – at the phone it covered
 * the column chips one taps next, with a mouse the duration's chips of a sheet down to the window's foot. `sheet` the sheet's
 * rectangle, `toast` the toast's widest box (centred in the window, `bottom` px above the window's foot by default), window px.
 * Returns the toast's distance above the window's foot: its default where it is clear of the sheet, else `gap` above the sheet's
 * top where that leaves it under `minTop` (the head bar), else below the sheet where the room under it holds it, else the default.
 */
export function toastBesideSheet(
  sheet: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
  toast: { width: number; height: number; bottom: number },
  minTop: number,
  gap = 8,
): number {
  const left = (viewport.width - toast.width) / 2;
  const bottom = viewport.height - toast.bottom;
  const top = bottom - toast.height;
  const across = sheet.left < left + toast.width && sheet.left + sheet.width > left;
  const along = sheet.top < bottom && sheet.top + sheet.height > top;
  if (!across || !along) return toast.bottom;
  if (sheet.top - gap - toast.height >= minTop) return viewport.height - sheet.top + gap;
  const under = viewport.height - (sheet.top + sheet.height) - gap;
  if (under >= toast.height + gap) return under - toast.height;
  return toast.bottom;
}

/** The room a placed sheet may take vertically: under the head bar (or the window's top) and above the keyboard (or the bottom). */
export function moveSheetBounds(anchor: MoveSheetAnchor, viewportHeight: number, safe: Pick<SafeSides, 'top' | 'bottom'>, keyboard = 0): { lo: number; hi: number } {
  const roomTop = 'element' in anchor ? (anchor.room?.top ?? 0) : 0;
  return { lo: Math.max(safe.top, roomTop) + MENU_EDGE, hi: viewportHeight - Math.max(safe.bottom, keyboard) - MENU_EDGE };
}

/** The least height a sheet keeps on its side of the element before it moves towards it (the keyboard came up under it). */
export const MOVE_SHEET_LEAST = 160;

/**
 * A placed sheet whose content grew or shrank (a pick changed „Zeit“) or whose room changed (the keyboard came): beside the element
 * it may move up and down in `bounds` (it never covers the element there); under it its top stays and over it its bottom – it grows
 * away from the element and is cut where its side ends (its content scrolls), and only where less than MOVE_SHEET_LEAST is left on
 * that side (the keyboard) does it move towards the element.
 */
export function followMoveSheet(prev: { top: number; height: number; side: MenuInRoom['side'] }, natural: number, bounds: { lo: number; hi: number }): { top: number; height: number } {
  const need = Math.min(natural, MOVE_SHEET_LEAST);
  if (prev.side === 'left' || prev.side === 'right') {
    const height = Math.max(0, Math.min(natural, bounds.hi - bounds.lo));
    return { top: Math.max(bounds.lo, Math.min(prev.top, bounds.hi - height)), height };
  }
  if (prev.side === 'above') {
    let bottom = Math.min(prev.top + prev.height, bounds.hi);
    if (bottom - bounds.lo < need) bottom = Math.min(bounds.hi, bounds.lo + need);
    const height = Math.max(0, Math.min(natural, bottom - bounds.lo));
    return { top: bottom - height, height };
  }
  let top = Math.max(bounds.lo, prev.top);
  if (bounds.hi - top < need) top = Math.max(bounds.lo, bounds.hi - need);
  return { top, height: Math.max(0, Math.min(natural, bounds.hi - top)) };
}

/** The phone's sheet from below: as tall as its content, at most up to `topLimit` (the head bar's bottom). */
export function bottomSheetHeight(contentHeight: number, viewportHeight: number, topLimit: number): number {
  return Math.max(0, Math.min(Math.ceil(contentHeight), Math.floor(viewportHeight - topLimit)));
}
