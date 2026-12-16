// The phone's page of a pinboard card closes with its card (Sammelrunde Los 1.0.2-D, R14-PT-B4; before only the picture's page did).
// The card taken off the pinboard or moved to another one (its id names the pinboard, so it is a new card there) leaves a page whose
// „Kartenmenü“ does nothing: it goes back to the pinboard, for every kind of card and for both ways alike.

import { useEffect, useRef } from 'react';

import type { Id } from '@/core/domain/types';
import { useAppStore } from '@/ui/state/appStore';

import { findCanvasCard } from './cardRoute';

/** `card`: the card the page was opened from (undefined: from elsewhere, the page stays). `close` is called at most once. */
export function useCloseWithCard(card: Id | undefined, close: () => void): void {
  const there = useAppStore((s) => !card || !!findCanvasCard(s.canvasCards, card));
  // an address with a card that never was there opens the page all the same
  const seen = useRef(false);
  useEffect(() => {
    if (there) seen.current = true;
    else if (seen.current) {
      seen.current = false;
      close();
    }
  }, [there, close]);
}
