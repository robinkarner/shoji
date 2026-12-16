// Where a card laid onto a pinboard from another view lands (r12c/p17c requirement 1: „mittig im zuletzt gemerkten Ausschnitt
// dieser Pinnwand; ohne gemerkten Ausschnitt mittig in „Einpassen““): the middle of the pinboard's remembered camera, without one
// the middle of the camera that fits every card (fitAll) – the card centred there with its kind's default width and least height,
// its top-left corner on the grid. Pure TypeScript, deterministic.

import { CARD_SIZES } from './autoSize';
import { snapToGrid } from './cardRules';
import { type Camera, fitAll, type Point, type Rect, type Size } from './geometry';
import type { CanvasCardKind } from '../domain/types';

/** The world point in the middle of the view `camera` shows in an area of `size`. */
export function viewCentre(camera: Camera, size: Size): Point {
  return { x: camera.x + size.width / 2 / camera.zoom, y: camera.y + size.height / 2 / camera.zoom };
}

/**
 * The top-left corner (world units, on the grid) of a new card of `kind` centred in the pinboard's view: `remembered` = its
 * remembered camera, undefined = „Einpassen“ over `rects` (the cards' rectangles; without cards the world's origin at 100 %).
 */
export function placementOrigin(kind: CanvasCardKind, remembered: Camera | undefined, rects: readonly Rect[], size: Size): Point {
  const area = { width: Math.max(1, size.width), height: Math.max(1, size.height) };
  const centre = viewCentre(remembered ?? fitAll(rects, area), area);
  const s = CARD_SIZES[kind];
  return { x: snapToGrid(centre.x - s.width / 2), y: snapToGrid(centre.y - s.minHeight / 2) };
}
