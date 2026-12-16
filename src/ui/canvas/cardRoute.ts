// Where a pinboard card leads (r12c/p17b requirements 6 and 8): its record wherever it lies, and the full-screen route of its
// target – doc/[id] for a note or document, item/[id] for an item, image/[id] for an image (R13-S6-B8) – with `card` in the
// address, so the route's head carries the card menu („wenn sie von der Pinnwand geöffnet wurden“). Without a store import cycle:
// reads the app store lazily.

import type { CardTarget } from '@/core/canvas/cardRules';
import type { CanvasCard, Id } from '@/core/domain/types';
import type { CardsByCanvas } from '@/ui/state/canvasSlice';
import { useAppStore } from '@/ui/state/appStore';

/** The card with this id on any pinboard. */
export function findCanvasCard(cards: CardsByCanvas, id: Id): CanvasCard | undefined {
  for (const m of cards.values()) {
    const c = m.get(id);
    if (c) return c;
  }
  return undefined;
}

/** Is the card's target there (a sync on another device may have removed it: the card is a placeholder then)? */
export function targetThere(target: CardTarget, refId: Id): boolean {
  const s = useAppStore.getState();
  return target === 'item' ? !!s.items[refId] : target === 'asset' ? s.assets.has(refId) : s.docIndex.has(refId);
}

export type CardRoute =
  | { pathname: '/doc/[id]'; params: { id: string; card: string } }
  | { pathname: '/item/[id]'; params: { id: string; card: string } }
  | { pathname: '/image/[id]'; params: { id: string; card: string } };

/** The route of a card's target (undefined: the card or its target is gone). */
export function cardRoute(cardId: Id): CardRoute | undefined {
  const s = useAppStore.getState();
  const card = findCanvasCard(s.canvasCards, cardId);
  if (!card) return undefined;
  if (card.kind === 'item') return s.items[card.refId] ? { pathname: '/item/[id]', params: { id: card.refId, card: card.id } } : undefined;
  if (card.kind === 'image') return s.assets.has(card.refId) ? { pathname: '/image/[id]', params: { id: card.refId, card: card.id } } : undefined;
  return s.docIndex.has(card.refId) ? { pathname: '/doc/[id]', params: { id: card.refId, card: card.id } } : undefined;
}
