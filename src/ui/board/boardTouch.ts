// Web touch on the board while it scrolls sideways (r12s/p11; moved here from WeekRow.tsx so the card can take it too, P11-B11).
//
// Requirement 1 and the Leitung's decision 4 (b) after the early review (P11-B1)
// 
// While the board scrolls sideways the browser
// takes pans in both axes on the table, the cells, the gaps between the lanes, the KW pane, the heads outside the edit mode – and,
// since the Nachbesserung (P11-B11), on a card's body and its checkbox: a swipe that starts on a card scrolls like one beside it.
// The hold keeps its precedence without `pan-y`: the body's pan activates after the hold, and from the lift on DragContext blocks
// the browser's scroll (touchmove preventDefault) – before the lift everything is the browser's, as with `pan-y` before. Only the
// 44-px grip stays `none` (it lifts without a hold). Without sideways scroll everything stays `pan-y` as before: a sideways swipe
// there would chain to the page and could become the browser's back gesture (P04-B1); with it, the edge guard in Board.tsx keeps
// it inside: at an end the scroll area allows only the direction that scrolls (`pan-right pan-y` / `pan-left pan-y`) –
// `overscroll-behavior-x: contain` alone did not stop the back gesture (measured headless, Nachbesserung P11-B11; P11-B15).
// The value changes when the board starts or stops scrolling sideways (rotating the iPad, a column more or less): RNGH writes
// a detector's touch-action into its view only when the handler starts – keying the detector by the value rebuilt the card body
// and lost a title being typed (P11-B14); until r14-gl1 the card wrote the new value into its node itself (useLiveTouchAction).
// r14-gl1 (Auftrag runde14-1.1-grundlagen Paket GL1 Schritt 1, N367): the cards no longer take the sideways
// state as a prop – a new value rendered every card (179 at the iPad with four columns) whenever the panel opened or closed and the
// board started or stopped scrolling sideways, though only the mobile web needs it. The board root carries the state as a data mark
// (`data-boardsideways`), the card's body and checkbox in the mobile web carry `data-sidewaystouch`, and one CSS rule gives them
// both axes while the root says so (ensureSidewaysTouchRule) – the touch-action of an element is read at the touch's start, so the
// rule acts from the next touch on, as the written value did. Natively nothing (no touch-action there).

import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import type { GestureDetector } from 'react-native-gesture-handler';

/** Web: the data mark of a card part whose touch-action follows the board's sideways scroll (body, checkbox in the mobile web). */
export const SIDEWAYS_TOUCH_DATA: Readonly<Record<string, string>> = { sidewaystouch: '1' };

/**
 * Web: the board root's marks – `data-boardsideways="1"` while it scrolls sideways (the rule below reads it) and `data-boardpanel`, the
 * panel width its layout is for (r14-gl1, G-E8 Weg b: it follows the hull's width once the hull stands – tests wait for both to
 * agree before they read the board); natively nothing.
 */
export function boardRootMark(sideways: boolean, panelWidth: number): object {
  return Platform.OS === 'web' ? { dataSet: { boardsideways: sideways ? '1' : '0', boardpanel: String(Math.round(panelWidth)) } } : {};
}

let sidewaysRuleAdded = false;
/**
 * Web: the one rule – a card part marked SIDEWAYS_TOUCH_DATA pans in both axes while its board scrolls sideways (P11-B11), above the
 * vertical value RNGH or the style wrote into it (hence `!important`, which wins against an inline value). Added once.
 */
export function ensureSidewaysTouchRule(): void {
  if (sidewaysRuleAdded || Platform.OS !== 'web' || typeof document === 'undefined') return;
  sidewaysRuleAdded = true;
  const style = document.createElement('style');
  style.textContent = '[data-boardsideways="1"] [data-sidewaystouch="1"] { touch-action: pan-x pan-y !important; }';
  document.head.appendChild(style);
}

/** RNGH's type knows no list of values; it only writes the string into the view's style. */
export type TouchAction = NonNullable<ComponentProps<typeof GestureDetector>['touchAction']>;
export const PAN_BOTH = 'pan-x pan-y' as TouchAction;

/**
 * r14-gl7 (KP-4): the touch-action of the board's free surface (cells, table, the KW pane) – in the web vertical, and both axes by the
 * board's rule while it scrolls sideways (the surface carries SIDEWAYS_TOUCH_DATA, as the card since r14-gl1); natively none. Before,
 * the value followed the sideways state and keyed the cells' and tables' gesture detectors: opening the panel at the iPad (the board
 * starts to scroll sideways) mounted every cell anew.
 */
export const FREE_SURFACE_TOUCH: TouchAction | undefined = Platform.OS === 'web' ? 'pan-y' : undefined;
