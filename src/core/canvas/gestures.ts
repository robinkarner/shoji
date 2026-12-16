// The arithmetic of the pinboard's gestures (r12c/p17b requirements 2 and 4): what a wheel event does to the camera (pan, or zoom
// about the pointer with Ctrl/Cmd), what a pinch does (zoom about its focal point, the focal point's movement pans), where a
// dragged card stands under the pointer and where it lands (snapping.ts), and when a zoom gesture of the wheel counts as ended.
// Pure TypeScript, deterministic. Functions a gesture calls per frame are worklets ('worklet' first, constants in the body, L-01).

import { type Camera, panBy, type Point, zoomAt } from './geometry';
import type { SnapResult } from './snapping';

/** Zoom per wheel notch (100 px of wheel travel, a mouse notch in Chrome): × 1.2 in, ÷ 1.2 out. */
export const WHEEL_ZOOM_PER_NOTCH = 1.2;
/** Wheel travel of one notch, px. */
export const WHEEL_NOTCH_PX = 100;
/** At most this much wheel travel counts per event (a page-mode or line-mode event must not jump the zoom). */
export const WHEEL_MAX_PX = 300;
/**
 * A wheel gesture (pan or zoom) ends this long after its last event (requirement 3: the semantic zoom level changes 150 ms after
 * the last Ctrl/Cmd+wheel event, never during the zoom).
 */
export const WHEEL_SETTLE_MS = 150;

/**
 * Zoom factor of a Ctrl/Cmd+wheel event with `deltaPx` px of travel (deltaY, page and line modes converted by the caller):
 * up (negative) zooms in. Exponential, so a notch in and a notch out cancel exactly and a trackpad pinch (many small events)
 * zooms as far as a mouse notch over the same travel.
 */
export function wheelZoomFactor(deltaPx: number): number {
  if (!Number.isFinite(deltaPx)) return 1;
  const d = Math.max(-WHEEL_MAX_PX, Math.min(WHEEL_MAX_PX, deltaPx));
  return Math.pow(WHEEL_ZOOM_PER_NOTCH, -d / WHEEL_NOTCH_PX);
}

/**
 * The camera after a plain wheel event: the view moves by the wheel's travel (down = the content further down comes into view);
 * with Shift a vertical wheel scrolls sideways (where the browser did not turn it into deltaX itself).
 */
export function wheelPanCamera(camera: Camera, deltaX: number, deltaY: number, shift: boolean): Camera {
  const dx = Number.isFinite(deltaX) ? deltaX : 0;
  const dy = Number.isFinite(deltaY) ? deltaY : 0;
  const [sx, sy] = shift && dx === 0 ? [dy, 0] : [dx, dy];
  return panBy(camera, -sx, -sy);
}

/** The camera after a Ctrl/Cmd+wheel event at the screen point `pointer` (zoomAt: the world point under it stays). */
export function wheelZoomCamera(camera: Camera, pointer: Point, deltaPx: number): Camera {
  return zoomAt(camera, pointer, camera.zoom * wheelZoomFactor(deltaPx));
}

/**
 * The camera during a pinch that started at `start` with its focal point at `startFocal` (screen px): the world point that lay
 * under the start focal point lies under the current focal point `focal`, at the zoom `start.zoom × scale` (clamped) – two
 * fingers move and zoom the view together.
 */
export function pinchCamera(start: Camera, startFocal: Point, focal: Point, scale: number): Camera {
  'worklet';
  const moved = panBy(start, focal.x - startFocal.x, focal.y - startFocal.y);
  return zoomAt(moved, focal, start.zoom * (Number.isFinite(scale) && scale > 0 ? scale : 1));
}

/** World position of a card dragged from `start` (its world position at the press) as the pointer went from `down` to `now`. */
export function dragPosition(start: Point, down: Point, now: Point, zoom: number): Point {
  'worklet';
  const z = zoom > 0 && Number.isFinite(zoom) ? zoom : 1;
  return { x: start.x + (now.x - down.x) / z, y: start.y + (now.y - down.y) / z };
}

/**
 * Where the dragged card stands while it is held: on an axis an edge or gap caught (snapPosition), at the caught place – it
 * visibly clicks into line with its guide; elsewhere exactly under the pointer (the 8-px grid only at the release, so the card
 * glides instead of stepping). The release lands on `snap` itself.
 */
export function heldPosition(raw: Point, snap: Pick<SnapResult, 'x' | 'y' | 'caughtX' | 'caughtY'>): Point {
  'worklet';
  return { x: snap.caughtX ? snap.x : raw.x, y: snap.caughtY ? snap.y : raw.y };
}

/**
 * r13-u3 requirement 2: a plain wheel over the field of a document written in its card scrolls that field while it has more text
 * than it shows (the field grows up to DOCUMENT_WRITE_FIELD_MAX, then scrolls inside); Ctrl/Cmd+wheel always zooms the view, and
 * a field that shows all its text leaves the wheel to the view's pan.
 */
export function wheelScrollsField(field: { scrollHeight: number; clientHeight: number } | undefined, zoomKey: boolean): boolean {
  return !zoomKey && !!field && field.scrollHeight > field.clientHeight + 1;
}
