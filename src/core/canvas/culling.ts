// Which cards a pinboard mounts (r12c/p17a requirement 3, KONZEPT-LEINWAND §6 „Fensterung“; budget at most 150 mounted cards):
// the cards in the visible part of the world ± one screen on every side; above 150 hits the 150 nearest to the centre. And when
// to compute that again (needsRecull): not per frame, only once the view left the reserve – its centre moved more than half a
// screen from the centre of the last computation, or its size in world units changed by more than 25 % (zooming). Pure
// TypeScript, deterministic; needsRecull and cullBasis are worklets (a pan or pinch asks per frame, 17b).

import { type Camera, type Rect, rectsMeet, type Size, viewportRect } from './geometry';
import type { Id } from '../domain/types';

/** At most this many cards are mounted (KONZEPT-LEINWAND §6). */
export const CULL_MAX = 150;

/** A card as culling sees it: its id and its rectangle in world units (height measured or estimated by the caller). */
export interface CullCard extends Rect {
  id: Id;
}

/** The view a culling was computed for: centre and size of the visible part, world units. */
export interface CullBasis {
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export function cullBasis(camera: Camera, size: Size): CullBasis {
  'worklet';
  const w = size.width / camera.zoom;
  const h = size.height / camera.zoom;
  return { cx: camera.x + w / 2, cy: camera.y + h / 2, width: w, height: h };
}

/** The part of the world whose cards are mounted: the visible part and one screen of reserve on every side. */
export function cullRect(camera: Camera, size: Size): Rect {
  const v = viewportRect(camera, size);
  return { x: v.x - v.width, y: v.y - v.height, width: v.width * 3, height: v.height * 3 };
}

/**
 * Ids of the cards to mount, in the order of `cards` (the caller's z order stays): every card whose rectangle meets cullRect;
 * above `max` hits the cards that meet the visible part come first (r12c/p17b: at a low zoom a corner of the view lies farther
 * from the centre than reserve cards straight above it – nearest-only left visible cards out, an empty spot where the store has
 * cards, V144), then the reserve; within each group the `max` whose centre lies nearest to the centre of the view (ties by id,
 * so the choice is stable). `keep` (the card being dragged, the chosen and the focused cards – r12c/p17b) is always mounted while
 * it is a card of the list, first in the budget.
 */
export function cullCards(cards: readonly CullCard[], camera: Camera, size: Size, max = CULL_MAX, keep?: Id | readonly Id[]): Id[] {
  const area = cullRect(camera, size);
  const kept = keep === undefined ? undefined : typeof keep === 'string' ? new Set([keep]) : new Set(keep);
  const isKept = (id: Id) => !!kept && kept.has(id);
  const hits = cards.filter((c) => rectsMeet(c, area) || isKept(c.id));
  if (hits.length <= max) return hits.map((c) => c.id);
  const view = viewportRect(camera, size);
  const { cx, cy } = cullBasis(camera, size);
  const dist = (c: CullCard) => (c.x + c.width / 2 - cx) ** 2 + (c.y + c.height / 2 - cy) ** 2;
  const rank = (c: CullCard) => (isKept(c.id) ? 0 : rectsMeet(c, view) ? 1 : 2);
  const chosen = new Set(
    [...hits]
      .sort((a, b) => rank(a) - rank(b) || dist(a) - dist(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, Math.max(0, max))
      .map((c) => c.id),
  );
  return hits.filter((c) => chosen.has(c.id)).map((c) => c.id);
}

/**
 * Must the cards be culled again for the view `camera`/`size`, last culled at `prev`? Yes once the centre moved more than half a
 * screen (of the last computation) on an axis, or the visible size in world units changed by more than 25 % – so the view always
 * lies inside the last cull rectangle (one screen of reserve) without a computation per frame. No basis yet: yes.
 */
export function needsRecull(prev: CullBasis | undefined, camera: Camera, size: Size): boolean {
  'worklet';
  if (!prev) return true;
  const now = cullBasis(camera, size);
  if (Math.abs(now.cx - prev.cx) > prev.width / 2 || Math.abs(now.cy - prev.cy) > prev.height / 2) return true;
  const grow = now.width / prev.width;
  const growH = now.height / prev.height;
  return Math.abs(grow - 1) > 0.25 || Math.abs(growH - 1) > 0.25;
}
