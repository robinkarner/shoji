// r14-ws (Robin N266, E36): the chosen card changes its week while the board shows it – ‹ › in the details, the sheet „Verschieben
// nach“, a key, the menu, „Rückgängig“. The card glides from where it is drawn into its new cell, and the board scrolls only where
// the new place would leave the view: just so far that the card stands at the edge (REVEAL_TOP under the heads, REVEAL_BOTTOM
// above the foot), step by step („solange es nicht aus dem Sichtfeld … weicht, dann natürlich schon nachgehen, immer schrittweise
// und aufs unterste oder aufs oberste quasi fixieren“). Before, the reading anchor kept the chosen card on its screen spot: every
// step scrolled the board by a whole week, and every row slid that far in screen space (measured at 1440: 1796, 854, 1558, 320 and
// 910 px for five steps, Nachweis r14-ws). Pure rules: where a card lies in a layout, whether a layout change is such a step, and
// the scroll of the step – reckoned with the layout after the change (E36 5).

import type { Id, IsoWeek } from '../domain/types';
import type { BoardLayout } from './boardLayout';
import { FAB_SIZE, FAB_TOAST_GAP, fabBottom } from './fabCorner';

/** Room the board keeps above a card it brings into view (to the heads) – the keyboard lift, a reveal, a week step. */
export const REVEAL_TOP = 16;
/** Room below such a card: clear of the undo toast (24 px from the edge + ≈ 44 px high). */
export const REVEAL_BOTTOM = 80;

/**
 * Nachbesserung r14-ws (R14-WS-G2, G4 „nichts stößt an“): the room below the chosen card a week step keeps at the foot of the view –
 * REVEAL_BOTTOM, and at the touch, where the floating pair stands in the corner (its foot `fabBottom` above the view's foot, its
 * height FAB_SIZE), clear above the pair with the gap a toast keeps above it (FAB_TOAST_GAP). Before, the card's foot lay on the
 * pair's top at 820t (0 to 2 px). Web 84, iPad app 88 (safe area 20).
 */
export function weekStepBottomRoom(touch: boolean, insetBottom: number): number {
  return touch ? Math.max(REVEAL_BOTTOM, fabBottom(insetBottom) + FAB_SIZE + FAB_TOAST_GAP) : REVEAL_BOTTOM;
}

/** Keys that scroll a focused scroll area by themselves (the browser's own): arrows, page keys, Home/End, Space. */
const SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/**
 * Nachbesserung r14-ws (R14-WS-B1): whether a key on the board ends a week step's scroll glide where it stands – only a key that
 * scrolls the board itself. Never the board's own commands that step the chosen card again (Strg/⌘+Umschalt+Pfeil, Strg/⌘+Z/Y),
 * nor a lone modifier pressed on their way: they stopped the scroll while the card glided on in its row, and the next step started
 * from there – the card fixed at the foot jumped 108 to 257 px down, partly out of view, and glided back (Prüfung 1).
 */
export function keyEndsWeekStep(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean {
  if (!SCROLL_KEYS.has(e.key)) return false;
  return !((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.startsWith('Arrow'));
}

/** A card's box in the board's content (px): its row's top plus its slot, left edge and width in content x (cell + slot). */
export interface SlotBox {
  top: number;
  height: number;
  left: number;
  width: number;
  week: IsoWeek;
}

/** The card's box in `layout`; undefined when the board does not lay it out (another week outside the rows, hidden, folded). */
export function slotBoxOf(layout: BoardLayout, itemId: Id): SlotBox | undefined {
  for (const row of layout.rows)
    for (const [c, cell] of row.cells.entries())
      for (const s of cell.slots) if (s.itemId === itemId) return { top: row.top + s.y, height: s.height, left: (layout.cellX[c] ?? 0) + s.x, width: s.width, week: row.week };
  return undefined;
}

/**
 * The smallest scroll that brings `box` with its room (REVEAL_TOP, REVEAL_BOTTOM) into a view of `viewportH` px under the heads,
 * held within 0 … totalHeight − viewportH; undefined when it is in view already (less than a pixel to go).
 */
export function revealScrollY(box: { top: number; height: number }, scrollY: number, viewportH: number, totalHeight: number): number | undefined {
  const top = box.top - REVEAL_TOP;
  const bottom = box.top + box.height + REVEAL_BOTTOM;
  const wanted = top < scrollY ? top : bottom > scrollY + viewportH ? bottom - viewportH : scrollY;
  const y = Math.max(0, Math.min(Math.max(0, totalHeight - viewportH), wanted));
  return Math.abs(y - scrollY) < 1 ? undefined : y;
}

/** The chosen card's boxes before and after a change that moved it to another week. */
export interface WeekStep {
  from: SlotBox;
  to: SlotBox;
}

/** The card's week step from `prev` to `next`: laid out in both, in another week now; undefined otherwise (also the same layout). */
export function weekStepOf(prev: BoardLayout, next: BoardLayout, itemId: Id): WeekStep | undefined {
  if (prev === next) return undefined;
  const from = slotBoxOf(prev, itemId);
  if (!from) return undefined;
  const to = slotBoxOf(next, itemId);
  return to && to.week !== from.week ? { from, to } : undefined;
}

/**
 * The scroll at the end of a week step (E36 2, 3): `base` – the scroll that keeps the content still – while the card's new box lies
 * wholly in the view of `viewH` px under the heads („solange es nicht aus dem Sichtfeld … weicht“: also a card 8 px under the heads
 * or just above the foot stays where it lands); else just so far that it stands at the edge it would leave by: its foot
 * REVEAL_BOTTOM above the view's foot, or its top REVEAL_TOP under the heads (a card taller than the view keeps its top in view).
 * Held within 0 … `maxScroll`. `bottomRoom`: the room at the foot (weekStepBottomRoom; at the touch clear above the floating pair).
 */
export function weekStepScroll(box: { top: number; height: number }, base: number, viewH: number, maxScroll: number, bottomRoom = REVEAL_BOTTOM): number {
  if (box.top >= base - 0.5 && box.top + box.height <= base + viewH + 0.5) return base;
  const top = box.top - REVEAL_TOP;
  const bottom = box.top + box.height + bottomRoom;
  const wanted = box.top < base ? top : Math.min(bottom - viewH, top);
  return Math.max(0, Math.min(Math.max(0, maxScroll), wanted));
}
