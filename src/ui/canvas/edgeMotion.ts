// What the live layer of the pinboard's connections follows (r13-z0 requirement 3, Z-E6): every mounted card registers the
// SharedValues of its place, size and look (CanvasCardView) – the live layer takes them one by one into its worklets, never the
// whole object (Projektteil „Technik“, rule 3). And which cards move right now: set once when a card is lifted (with the cards
// it carries), when a size grip starts, emptied when they have landed – one render of the connection layers at each change,
// none per frame. A small store of its own (zustand), so only the two connection layers render.

import type { SharedValue } from 'react-native-reanimated';
import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

/** A mounted card's moving values (world units; the look as in CanvasCardView: lift 0–1, over the delete zone 0–1, vanish 0–1). */
export interface CardMotion {
  px: SharedValue<number>;
  py: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
  lift: SharedValue<number>;
  over: SharedValue<number>;
  vanish: SharedValue<number>;
}

const motions = new Map<Id, CardMotion>();

/** A card registers its values while it is mounted; the result takes them out again. */
export function registerCardMotion(id: Id, motion: CardMotion): () => void {
  motions.set(id, motion);
  return () => {
    if (motions.get(id) === motion) motions.delete(id);
  };
}

/** The values of a mounted card; undefined = not mounted (the live layer then takes its rectangle from the data). */
export function cardMotion(id: Id): CardMotion | undefined {
  return motions.get(id);
}

const NONE: ReadonlySet<Id> = new Set();

/** The cards that move now (lifted, carried along, resized); empty at rest. */
export const useMovingCards = create<{ ids: ReadonlySet<Id> }>(() => ({ ids: NONE }));

/** A lift or a size grip starts: these cards move (replaces any rest of a gesture before). */
export function setMovingCards(ids: Iterable<Id>): void {
  const next = new Set(ids);
  useMovingCards.setState({ ids: next.size ? next : NONE });
}

/** A card has landed (or is back, or its size is written): when the last one has, the connections rest again. */
export function settleMovingCard(id: Id): void {
  const now = useMovingCards.getState().ids;
  if (!now.has(id)) return;
  const next = new Set(now);
  next.delete(id);
  useMovingCards.setState({ ids: next.size ? next : NONE });
}

/** Every card rests again (the cards vanished into the delete zone, the surface unmounts). */
export function clearMovingCards(): void {
  if (useMovingCards.getState().ids.size) useMovingCards.setState({ ids: NONE });
}

/** What the resting layer draws from besides the connections: the shown pinboard, its cards' drawn rectangles, the area, labels. */
export interface EdgeScene {
  canvasId: Id | null;
  rects: readonly { id: Id; x: number; y: number; width: number; height: number }[];
  /** The culling's area (world units): only lines that meet it are drawn; empty = none yet. */
  area: { x: number; y: number; width: number; height: number };
  /** Labels shown (not at the title level, below 40 % zoom – Z-E2). */
  labels: boolean;
}

/**
 * The surface sets it in its commit (layout effects): the web's resting layer draws from it outside React – in the same commit,
 * never as a render (the pattern of the shapes layer, Z-E6) – and natively the layer renders from it.
 */
export const useEdgeScene = create<EdgeScene>(() => ({ canvasId: null, rects: [], area: { x: 0, y: 0, width: 0, height: 0 }, labels: true }));

export function setEdgeScene(change: Partial<EdgeScene>): void {
  const now = useEdgeScene.getState();
  if ((Object.keys(change) as (keyof EdgeScene)[]).every((k) => now[k] === change[k])) return;
  useEdgeScene.setState(change);
}
