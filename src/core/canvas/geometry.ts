// Coordinates of a pinboard (r12c/p17a requirement 3, KONZEPT-LEINWAND §6): world units (logical px at zoom 1) ↔ screen px of
// the pinboard's area, zoom about a fixed point, the visible part of the world, and the camera that shows every card. Pure
// TypeScript, deterministic. The functions a gesture calls per frame (pan, pinch, wheel – 17b) are worklets: 'worklet' first,
// constants inside the body (L-01), only plain numbers and objects.

/**
 * Camera of a pinboard: the world point at the top-left corner of the pinboard's area and the zoom (screen px per world unit).
 * Screen = (world − camera) × zoom.
 */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Size of the pinboard's area in screen px. */
export interface Size {
  width: number;
  height: number;
}

/** A rectangle (world units unless said otherwise). */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Zoom limits (requirement 3: 0.25–4); clampZoom carries the same numbers in its body (worklet, L-01). */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;

/** Free space around the cards of fitAll, screen px. */
export const FIT_PADDING = 48;
const FIT_EVEN = { top: FIT_PADDING, bottom: FIT_PADDING } as const;
/**
 * r13-gk2 (N187, docs/runde13/n187/SPEZ.md §6.1): the room „Einpassen“ and „Alles zeigen“ keep free at the top and the bottom of
 * the pinboard for its islands – an island's 46 px and 16 px on both of its sides –, so no card lies under one after the fit.
 */
export const FIT_ISLANDS = { top: 78, bottom: 78 } as const;

/** The zoom within 0.25–4; a value that is not a finite number is 1. */
export function clampZoom(zoom: number): number {
  'worklet';
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(4, Math.max(0.25, zoom));
}

export function worldToScreen(camera: Camera, p: Point): Point {
  'worklet';
  return { x: (p.x - camera.x) * camera.zoom, y: (p.y - camera.y) * camera.zoom };
}

export function screenToWorld(camera: Camera, p: Point): Point {
  'worklet';
  return { x: camera.x + p.x / camera.zoom, y: camera.y + p.y / camera.zoom };
}

/**
 * Zoom to `zoom` (clamped) about the screen point `fixed`: the world point under it stays under it (a pinch's focal point, the
 * pointer of a wheel). At a limit the camera keeps its zoom and nothing moves.
 */
export function zoomAt(camera: Camera, fixed: Point, zoom: number): Camera {
  'worklet';
  const next = clampZoom(zoom);
  if (next === camera.zoom) return camera;
  const wx = camera.x + fixed.x / camera.zoom;
  const wy = camera.y + fixed.y / camera.zoom;
  return { x: wx - fixed.x / next, y: wy - fixed.y / next, zoom: next };
}

/** Zoom by `factor` about the screen point `fixed` (zoomAt). */
export function zoomBy(camera: Camera, fixed: Point, factor: number): Camera {
  'worklet';
  return zoomAt(camera, fixed, camera.zoom * factor);
}

/** Moves the view by a screen distance (a drag of the area by dx, dy: the world follows the pointer). */
export function panBy(camera: Camera, dx: number, dy: number): Camera {
  'worklet';
  return { x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom, zoom: camera.zoom };
}

/** The part of the world the area shows. */
export function viewportRect(camera: Camera, size: Size): Rect {
  'worklet';
  return { x: camera.x, y: camera.y, width: size.width / camera.zoom, height: size.height / camera.zoom };
}

/** Do the two rectangles share area (culling, the marquee, a connection's hull)? Edges that only touch do not count. */
export function rectsMeet(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Smallest rectangle around the rectangles; undefined when there are none. */
export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * The camera that shows every card (the rectangles of the cards, world units) in an area of `size`, centred, with FIT_PADDING
 * screen px around: the largest zoom that fits, never above 1 (a few small cards are not blown up) and never below the zoom
 * limit (then the cards' centre is centred and the edges may lie outside). Without cards: the world's origin at zoom 1.
 * r13-gk2: `inset` – other free room at the top and the bottom (FIT_ISLANDS: the pinboard's islands), the cards centred between.
 */
export function fitAll(rects: readonly Rect[], size: Size, inset: { top: number; bottom: number } = FIT_EVEN): Camera {
  const bounds = boundsOf(rects);
  if (!bounds) return { x: 0, y: 0, zoom: 1 };
  const room = { width: Math.max(1, size.width - 2 * FIT_PADDING), height: Math.max(1, size.height - inset.top - inset.bottom) };
  const fit = Math.min(bounds.width > 0 ? room.width / bounds.width : Infinity, bounds.height > 0 ? room.height / bounds.height : Infinity);
  const zoom = clampZoom(Math.min(1, fit));
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  // centred in the room between the insets (even insets: the area's middle, as before)
  const middleY = (size.height + inset.top - inset.bottom) / 2;
  return { x: cx - size.width / 2 / zoom, y: cy - middleY / zoom, zoom };
}
