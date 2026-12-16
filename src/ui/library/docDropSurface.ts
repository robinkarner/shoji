// The drop surface of a dragged document chip (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3; docChipDrag.ts): the view
// showing registers a snapshot function while its scene is active – the board (Board.tsx) and the calendar (Calendar.tsx,
// calendarDropSurface.ts) through useDocDropSurface. Its own small module without dependencies on the router or the store, so the
// views import only this.

import { useEffect } from 'react';

import type { SideScroll } from '@/core/layout/boardScroll';
import type { CardRow, DropArea, ScreenRect } from '@/core/layout/geometry';

/** Edge scrolling of a surface while a chip is dragged (P16B2-B2): its scroll view on screen and how to move it. */
export interface DocDropEdge {
  /** The scrolling viewport on screen (the board's rows, the calendar's hour grid). */
  view: ScreenRect;
  /** What the frozen KW pane covers at its left (the board scrolled sideways), else 0. */
  frozenLeft: number;
  /** Moves the view by whole pixels (the browser clamps at the ends); its scroll event follows. */
  scrollBy: (dx: number, dy: number) => void;
}

/** What a drop surface hands at the lift: the board's rows, or drop areas (the calendar). */
export interface DocDropSnapshot {
  /** The board: its rows' viewport on screen (left, top where the rows begin, client width and height), cards per row in content
   * coordinates (core cardRows), the sideways scroll. */
  board?: { view: ScreenRect; rows: CardRow[]; side: SideScroll | null };
  /** Another view: its drop areas (core areaBoxUnderPointer), e.g. the calendar's hour grid and its rows above. */
  areas?: DropArea[];
  /** The offsets at the lift: the board's (one entry) or each area's (same order). */
  scrolls: { x: number; y: number }[];
  /** Reports offsets while the drag runs (a wheel moves the surface under the ghost): `index` as in `scrolls`; returns the stop. */
  subscribeScroll?: (onScroll: (index: number, x: number, y: number) => void) => () => void;
  edge?: DocDropEdge;
}

export type DocDropSurface = () => DocDropSnapshot | null;

let surface: DocDropSurface | null = null;

/** Registers the shown view as the drop surface; returns the unregister (only its own registration). */
export function setDocDropSurface(next: DocDropSurface): () => void {
  surface = next;
  return () => {
    if (surface === next) surface = null;
  };
}

/** The registered surface's snapshot at the lift; null without a surface (another view, natively). */
export function docDropSnapshot(): DocDropSnapshot | null {
  return surface ? surface() : null;
}

/** A view is the drop surface while its scene is shown (`active`); `snapshot` stable (useCallback). */
export function useDocDropSurface(active: boolean, snapshot: DocDropSurface): void {
  useEffect(() => (active ? setDocDropSurface(snapshot) : undefined), [active, snapshot]);
}

/** The scroll node of a web scroll view (Animated.ScrollView's getScrollableNode) or null. */
export function scrollableNode(ref: unknown): HTMLElement | null {
  return (ref as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.() ?? null;
}

/** Listens to one node's scroll for a snapshot's subscribeScroll. */
export function listenScroll(node: HTMLElement, onScroll: (x: number, y: number) => void): () => void {
  const listener = () => onScroll(node.scrollLeft, node.scrollTop);
  node.addEventListener('scroll', listener, { passive: true });
  return () => node.removeEventListener('scroll', listener);
}
