// A tap beside the open details overlay, natively (Paket r14-gf13, Auftrag runde14-1.0.1 Paket GF13; Systemanalyse navigation N1,
// gleichheit F-1). In the web the overlay closes at the pointerdown beside it and the press acts at its target (Runde 11 D11,
// InspectorOverlay); natively a transparent full-area Pressable lay over the view until r14-gf13 – its tap only closed (a second
// card, the „+“ or ‹ › took two taps) and nothing beside could scroll. Now the panel's row watches the touch without taking the
// responder (React Native's touch events pass every view on the way and take no part in the responder negotiation): a touch is a
// tap beside when it started outside the panel and outside every element that keeps the details open (the native counterpart of
// KEEP_OPEN), with one finger, after the arming time, and ended where it started. A touch that travelled (a scroll, a pan, a drag),
// had a second finger (a zoom) or was taken by a native gesture (touchCancel) is none: a scroll beside keeps the details open, as
// the mouse wheel does in the web. One rule for the board, the calendar and the pinboard.

/**
 * Travel (pt) up to which a touch is still a tap: the views' own taps fail beyond the same 10 pt (Gesture Handler's Tap with
 * maxDistance TAP_SLOP_PX at the board's cells and table, the pinboard's surface, the calendar's blocks), so a touch that ends as
 * a tap there is a tap beside here.
 */
export const TAP_BESIDE_SLOP = 10;

/** One moment of the touch: where its finger is (page coordinates) and how many fingers are down. */
export interface TouchPoint {
  x: number;
  y: number;
  fingers: number;
}

/** A touch beside the overlay that is still a tap: where it went down. null: no such touch (or not any more). */
export type TapBeside = { readonly x: number; readonly y: number } | null;

function travelled(s: { x: number; y: number }, p: TouchPoint): boolean {
  const dx = p.x - s.x;
  const dy = p.y - s.y;
  return dx * dx + dy * dy > TAP_BESIDE_SLOP * TAP_BESIDE_SLOP;
}

/**
 * A touch starts: a tap beside, unless an element on its way keeps the details open (`kept`: the panel itself, a card, the „+“,
 * the calendar's head, the pinboard's islands, a list row), the overlay opened only just (`armed` false: the rest of the opening
 * gesture, D1) or another finger is down already (a zoom).
 */
export function tapBesideStart(p: TouchPoint, kept: boolean, armed: boolean): TapBeside {
  if (kept || !armed || p.fingers !== 1) return null;
  return { x: p.x, y: p.y };
}

/** The touch moves: beyond the slop or with a second finger it is a scroll, a pan or a zoom, no tap any more. */
export function tapBesideMove(s: TapBeside, p: TouchPoint): TapBeside {
  if (!s || p.fingers !== 1 || travelled(s, p)) return null;
  return s;
}

/** The touch ends: does it close the overlay? Only a tap beside that ended within the slop of where it went down. */
export function tapBesideCloses(s: TapBeside, p: TouchPoint): boolean {
  return s !== null && !travelled(s, p);
}
