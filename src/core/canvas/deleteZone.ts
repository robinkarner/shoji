// The pinboard's delete zone (r12c/p17b requirement 4; KONZEPT-LEINWAND §4 „Wischen über den Papierkorb-Bereich“): while a card
// is lifted, „Von der Pinnwand entfernen“ appears at the bottom of the surface; a release over it takes the lifted cards off the
// pinboard (the documents and items stay). Where the zone lies and whether the pointer is over it – pure TypeScript, the hit is
// a worklet (the card's drag asks per move, L-01: constants inside the body).

import type { Point, Rect, Size } from './geometry';

/** The zone's measures in screen px of the surface: at most 360 wide, 56 high, 24 above the bottom edge, 16 from the sides. */
export const DELETE_ZONE = { maxWidth: 360, height: 56, bottom: 24, side: 16 } as const;

/**
 * The zone's rectangle in the surface's screen px (centred at the bottom). A worklet: the zone's animated style asks it on the UI
 * thread (CanvasSurface `DeleteZoneView`); without the directive the iOS app closed on opening the pinboard (r14-gf1, N214-1).
 * Not the board's `deleteZoneRect` (core/layout/geometry.ts), which has its own.
 */
export function deleteZoneRect(size: Size): Rect {
  'worklet';
  const width = Math.max(0, Math.min(DELETE_ZONE.maxWidth, size.width - 2 * DELETE_ZONE.side));
  return { x: (size.width - width) / 2, y: size.height - DELETE_ZONE.bottom - DELETE_ZONE.height, width, height: DELETE_ZONE.height };
}

/**
 * Is the pointer (surface screen px) over the zone? The zone of a surface of `width` × `height`; the pointer counts within the
 * rectangle, edges included. A surface without size has no zone.
 */
export function inDeleteZone(p: Point, width: number, height: number): boolean {
  'worklet';
  if (!(width > 0) || !(height > 0)) return false;
  const w = Math.max(0, Math.min(360, width - 32));
  const x = (width - w) / 2;
  const y = height - 24 - 56;
  return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + 56;
}
