// Heights of pinboard cards (r12c/p17b requirement 3: „Höhe nach Inhalt (Messung über measureText.web.ts/onLayout, gecacht je
// Dokumentversion und Breite)“; P17B-B4). A card's face measures its content's natural height (onLayout of an unconstrained
// inner view) and reports it here under a key of the card, its content's version (the document's revision, the item's title),
// its width and the density – a later change of any of them is a new key, so a stale measurement never applies. Until a card is
// measured the surface uses the estimate from its text (autoSize estimateContentHeight), cached under the same key, so a store
// change elsewhere (a board item, an editor keystroke in another document) costs a map lookup per card, not 500 estimates.
// Measurements arriving in one frame are published together: the surface renders once for them (`version`).

import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

import { runningCanvasGesture } from './canvasProbe';

/** Key of a card's content: card, content version, width, density. */
export function heightKey(cardId: Id, version: string | number, width: number, density: string): string {
  return `${cardId}|${version}|${width}|${density}`;
}

const measured = new Map<string, number>();
const estimated = new Map<string, number>();
/** Keys whose measurement arrived since the last publish. */
let pending = false;

/** Bumped when measurements arrived (at most once per frame): the surface re-reads the heights. */
export const useCardHeights = create<{ version: number }>(() => ({ version: 0 }));

function publish(): void {
  if (pending) return;
  pending = true;
  const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => number }).requestAnimationFrame;
  const run = () => {
    // during a gesture (a pan, a zoom, a drag) the heights wait for its end: no card changes its height under the pointer, and
    // nothing renders in the gesture's window for a measurement that came in late
    if (runningCanvasGesture()) {
      setTimeout(run, 100);
      return;
    }
    pending = false;
    useCardHeights.setState((s) => ({ version: s.version + 1 }));
  };
  if (raf) raf(run);
  else setTimeout(run, 0);
}

/** The measured content height under this key, if any. */
export function measuredHeight(key: string): number | undefined {
  return measured.get(key);
}

/** A card reports its content's natural height (world units); a change of more than half a px publishes it. */
export function reportHeight(key: string, height: number): void {
  if (!Number.isFinite(height) || height <= 0) return;
  const prev = measured.get(key);
  if (prev !== undefined && Math.abs(prev - height) < 0.5) return;
  measured.set(key, height);
  if (measured.size > 6000) measured.delete(measured.keys().next().value as string);
  publish();
}

/** The estimate under this key, computed once (`compute`) and kept. */
export function estimatedHeight(key: string, compute: () => number): number {
  const hit = estimated.get(key);
  if (hit !== undefined) return hit;
  const h = compute();
  estimated.set(key, h);
  if (estimated.size > 6000) estimated.delete(estimated.keys().next().value as string);
  return h;
}

/**
 * The estimates are outdated (the web's text face arrived after a provisional count, measureText subscribeTitleMetrics): they are
 * computed again, the surface re-reads the heights once.
 */
export function clearEstimates(): void {
  if (!estimated.size) return;
  estimated.clear();
  publish();
}
