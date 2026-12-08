// Geometry of the quiet switch (Segmented `quiet`; r13-gk2, Robin N187 „Zeitbereiche, Stunden komplett hässlich … vom Design
// abweichen“; docs/runde13/n187/SPEZ.md §4.1): ONE recipe for every quiet switch of the app – a track with 2 px padding and 2 px
// between its faces, the faces 4 px lower than the track, each label keeps its semibold width (choosing a segment moves nothing).
// Two sizes: the head size (a page head: track 34 with a mouse, 44 at the touch, Inter 14/20) and the small one (menus, the
// details: track 28, Inter 13/18). The numbers stand here once – Segmented.tsx draws with them, the calendar head's rule
// (calendarHead.ts) reckons its widths with them before the paint.

import { boldReserve } from './textWidth';

/** The track's padding around its faces and the gap between two faces, px. */
export const QUIET_PAD = 2;
export const QUIET_GAP = 2;

/** The track's height: head size with a mouse, small size with a mouse, and both where a touch target is wanted. */
export const QUIET_TRACK = { head: 34, small: 28, roomy: 44 } as const;

/** 'm' the head size, 's' the small one. */
export type QuietSize = 'm' | 's';

/** Label size and line of a size (TYPE.control / TYPE.chip). */
export function quietType(size: QuietSize): { fontSize: number; lineHeight: number } {
  return size === 's' ? { fontSize: 13, lineHeight: 18 } : { fontSize: 14, lineHeight: 20 };
}

/** A face's horizontal padding: head 12 (touch 14, phone 10), small 10. */
export function quietPadX(size: QuietSize, touch: boolean, phone: boolean): number {
  if (size === 's') return 10;
  return phone ? 10 : touch ? 14 : 12;
}

/** The track's height of a size: `roomy` where the density or the pointer wants a 44-px target. */
export function quietTrackHeight(size: QuietSize, roomy: boolean): number {
  return roomy ? QUIET_TRACK.roomy : size === 's' ? QUIET_TRACK.small : QUIET_TRACK.head;
}

/** A text face's width: its label's semibold width reserved, the padding on both sides. */
export function quietFaceWidth(label: string, size: QuietSize, padX: number): number {
  return 2 * padX + boldReserve(label, quietType(size).fontSize);
}

/** A bare symbol's face: as wide as it is high with a mouse (track − 4), a full target at the touch. */
export function quietIconFace(trackHeight: number, touch: boolean): number {
  return touch ? QUIET_TRACK.roomy : trackHeight - 2 * QUIET_PAD;
}

/** The whole track's width for its faces' widths. */
export function quietTrackWidth(faces: readonly number[]): number {
  if (faces.length === 0) return 0;
  return 2 * QUIET_PAD + faces.reduce((sum, w) => sum + w, 0) + (faces.length - 1) * QUIET_GAP;
}
