// The toast keeps clear of what was just changed (Gebrauchsprobe 1.1-GL, GP3, GP-19; N378):
// on the pinboard at the iPad across a note pulled long reached down to the toast above the toolbar – „Kartengröße geändert ·
// Rückgängig“ lay over its lower part, and the next tap into the note to write on took „Rückgängig“ (then „Wiederholen“), the
// typed text went nowhere. A toast with a rectangle to keep clear of stands beside it at its own height where it fits (the side
// nearer its middle place), else above or below it (toastBesideSheet), else where it always stands.

import { toastBesideSheet } from './moveSheet';

/** A rectangle in window px. */
export interface ToastBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What a toast keeps clear of: the rectangle (window px) and the highest its top may go (the head bar's foot, window px). */
export interface ToastClear {
  rect: ToastBox;
  minTop: number;
}

/** The toast's place: `bottom` px above the window's foot; `left` its left edge in window px, undefined = centred. */
export interface ToastSpot {
  bottom: number;
  left?: number;
}

/** Room the toast keeps from the window's sides (ToastCard's HOST_PADDING) and from the rectangle. */
export const TOAST_CLEAR_EDGE = 16;
export const TOAST_CLEAR_GAP = 8;

/**
 * Where a toast of `toast` (its measured width and height, `bottom` px above the window's foot by default, centred) stands so that
 * it does not cover `clear.rect`: where it is anyway when it does not; else beside the rectangle at the same height – the side whose
 * place is nearer the centred one, at least TOAST_CLEAR_EDGE from the window's sides; else above the rectangle (under `minTop`) or
 * below it (toastBesideSheet); else its default place (a rectangle that fills the window).
 */
export function toastClearOf(clear: ToastClear, viewport: { width: number; height: number }, toast: { width: number; height: number; bottom: number }): ToastSpot {
  const r = clear.rect;
  const centred = (viewport.width - toast.width) / 2;
  const top = viewport.height - toast.bottom - toast.height;
  const across = r.left < centred + toast.width && r.left + r.width > centred;
  const along = r.top < top + toast.height && r.top + r.height > top;
  if (!across || !along) return { bottom: toast.bottom };
  const sides = [r.left + r.width + TOAST_CLEAR_GAP, r.left - TOAST_CLEAR_GAP - toast.width].filter((l) => l >= TOAST_CLEAR_EDGE && l + toast.width <= viewport.width - TOAST_CLEAR_EDGE);
  if (sides.length) {
    const left = sides.reduce((a, b) => (Math.abs(b - centred) < Math.abs(a - centred) ? b : a));
    return { bottom: toast.bottom, left: Math.round(left) };
  }
  return { bottom: toastBesideSheet(r, viewport, toast, clear.minTop, TOAST_CLEAR_GAP) };
}
