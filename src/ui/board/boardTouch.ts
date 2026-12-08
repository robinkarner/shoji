// Web touch on the board while it scrolls sideways (r12s/p11; moved here from WeekRow.tsx so the card can take it too, P11-B11).
//
// Requirement 1 „am Touch per Wischen“ and the Leitung's decision 4 (b) after the early review (P11-B1): „Am Touch lässt sich das
// Board überall seitwärts wischen, wo kein Kasterl gezogen wird (Tisch, Lücken, Zellen, Köpfe), senkrecht und waagrecht wie in
// einem Scroll-Bereich üblich; Ziehen eines Kasterls behält Vorrang nach dem Halten.“ While the board scrolls sideways the browser
// takes pans in both axes on the table, the cells, the gaps between the lanes, the KW pane, the heads outside the edit mode – and,
// since the Nachbesserung (P11-B11), on a card's body and its checkbox: a swipe that starts on a card scrolls like one beside it.
// The hold keeps its precedence without `pan-y`: the body's pan activates after the hold, and from the lift on DragContext blocks
// the browser's scroll (touchmove preventDefault) – before the lift everything is the browser's, as with `pan-y` before. Only the
// 44-px grip stays `none` (it lifts without a hold). Without sideways scroll everything stays `pan-y` as before: a sideways swipe
// there would chain to the page and could become the browser's back gesture (P04-B1); with it, the edge guard in Board.tsx keeps
// it inside: at an end the scroll area allows only the direction that scrolls (`pan-right pan-y` / `pan-left pan-y`) –
// `overscroll-behavior-x: contain` alone did not stop the back gesture (measured headless, Nachbesserung P11-B11; P11-B15).
// The value changes when the board starts or stops scrolling sideways (rotating the iPad, a column more or less): RNGH writes
// a detector's touch-action into its view only when the handler starts, so the card writes the new value into the node itself
// (useLiveTouchAction) – keying the detector by the value rebuilt the card body and lost a title being typed (P11-B14).

import { type ComponentProps, type RefObject, useLayoutEffect, useRef } from 'react';
import { Platform, type View } from 'react-native';
import type { GestureDetector } from 'react-native-gesture-handler';

/** RNGH's type knows no list of values; it only writes the string into the view's style. */
export type TouchAction = NonNullable<ComponentProps<typeof GestureDetector>['touchAction']>;
export const PAN_BOTH = 'pan-x pan-y' as TouchAction;

/** The touch-action of the board's surface (free surface, card body): both axes while it scrolls sideways (PAN_BOTH), else vertical only. */
export function freeSurfaceTouch(sideways: boolean): TouchAction {
  return sideways ? PAN_BOTH : 'pan-y';
}

/**
 * Web: keeps the touch-action of a detector's view current without remounting it (P11-B14). Pass the same value to the
 * GestureDetector (it writes it once when its handlers start) and the returned ref to the detector's direct child view; a later
 * value is written straight into that node – no key on the detector, so a title field inside survives the change. Natively a no-op.
 */
export function useLiveTouchAction(value: TouchAction): RefObject<View | null> {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as unknown as HTMLElement | null;
    if (node?.style) node.style.touchAction = value;
  }, [value]);
  return ref;
}
