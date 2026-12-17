// GP1 (Gebrauchsprobe 1.1-GL, GP-01): may the details lie over the board while a new card's title is written (ui/inspector/writeOver)?
// Only where the card stays clear of the panel – a card under the panel is written where the board puts it beside the panel.

import { viewWidthBeside } from './viewWidth';

/** Air between the card and the panel's inner edge, px (the chosen card's ring and a little more). */
export const WRITE_OVER_ROOM = 8;

/**
 * Whether a card at `card.left` … `card.left + card.width` (window px, the panel still shut) stays clear of a panel `panelWidth` wide
 * at the window's `edge` (`windowWidth` wide), with WRITE_OVER_ROOM between them. A panel of no width never covers.
 */
export function cardClearOfPanel(card: { left: number; width: number }, edge: 'left' | 'right', panelWidth: number, windowWidth: number): boolean {
  if (panelWidth <= 0) return true;
  // the panel's inner edge on the right: the room beside it (the one rule of viewWidth.ts)
  return edge === 'left' ? card.left >= panelWidth + WRITE_OVER_ROOM : card.left + card.width <= viewWidthBeside(windowWidth, 0, 0, panelWidth) - WRITE_OVER_ROOM;
}
