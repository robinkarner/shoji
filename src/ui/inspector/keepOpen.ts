// What keeps the open details overlay open when a press lands on it – one list for the web and the app (Paket r14-gf13, Auftrag
// runde14-1.0.1 Paket GF13 requirement 2; Runde 11 D11). Everything else beside the overlay closes it with a tap, and the tap acts
// at its target at the same time (InspectorOverlay in the web, useTapBeside natively).
// - Web: the selector KEEP_OPEN, read at the pointerdown in the capture phase (`closest`).
// - Natively: there is no document to ask. The same elements carry KEEP_OPEN_TOUCH – an onTouchStart that only notes the touch
//   (markKeepOpen) and takes nothing: React Native's touch events bubble from the touched view through every ancestor, before the
//   panel's row (DetailsSide) sees the same event and asks keptOpen. The responder is never taken, so the element's own press,
//   gesture or scroll goes on as without the details.
// Natively the topbar lies outside the panel's row: it watches its own touches (ViewShell, R14-GF13-B1), and its view switch carries
// the mark; menus, dialogs and the toast stand at the app's root (ItemMenuHost, ToastHost, _layout.tsx) – a modal opened from inside
// the panel is its descendant in React's tree and passes the panel's own mark.

import { type GestureResponderEvent, Platform } from 'react-native';

/**
 * Web: targets a press does not count as „beside“: Kasterl (wechseln die Auswahl), Menüs, Dialoge, Toast; r12c/p17b: die Karten
 * der Pinnwand und ihre Bedienelemente („⋯“, Griffe, Checkbox) – ihr eigener Tipp wählt, ihr „⋯“ öffnet das Kartenmenü.
 * r12fs/fs5: the view track of the topbar (`data-viewswitch`) – the switch parks the open panel with its view. r13-u0: the touch
 * board's floating „+“ (`data-createfab`) – it creates beside the chosen card, and the open details follow the new item.
 * r13-g10 (R13-G7-B1): the rows of the pinboard's list (`data-listrow`) – a row chooses (the details follow), its „⋯“ opens the
 * card menu beside the open panel.
 * R13-GK2-B8: the pinboard's islands (`data-canvasisland`: name, tools, zoom, the mode bar) – they glide with the panel, so closing
 * it at the press slid the pressed button away under the pointer and the press did nothing. Like the floating „+“ the tool acts
 * and the panel stays (a new card is chosen and the details follow it).
 * R13-GK2-B7: the calendar's head (`data-calhead`) – beside the overlay it stands in its own place (left of it, or shifted right of
 * it, r13-gk5 R7-E6 c), so closing it at the press moved the pressed switch or the whole head away under the pointer. The head
 * steers the page like the view switch: its control acts and the panel stays; Esc, X or a press into the page close it.
 * r14-sz (requirement 1): the panel's dragged edge (`data-paneledge`, PanelEdge) – a press on it closes nothing and chooses nothing.
 */
export const KEEP_OPEN = '[data-itemid], [data-canvascard], [data-cardcontrols], [data-viewswitch], [data-createfab], [data-listrow], [data-canvasisland], [data-calhead], [data-paneledge], [role="menu"], [role="menuitem"], [role="dialog"], [role="alertdialog"], [data-toast], [role="alert"]';

type TouchNative = GestureResponderEvent['nativeEvent'];

/** The touch start that passed an element keeping the details open (natively; the last one, read once by keptOpen). */
let kept: TouchNative | null = null;

/** One dispatch of a touch start: the same event object on its whole way – or, should a renderer copy it, the same touch. */
function sameTouch(a: TouchNative, b: TouchNative): boolean {
  if (a === b) return true;
  return a.timestamp !== undefined && a.timestamp === b.timestamp && a.identifier === b.identifier && a.pageX === b.pageX && a.pageY === b.pageY;
}

/** Natively: a touch started on an element that keeps the details open (onTouchStart, nothing taken). */
export function markKeepOpen(e: GestureResponderEvent): void {
  kept = e.nativeEvent;
}

/** Did this touch start pass an element that keeps the details open? Read once, at the panel's row (useTapBeside). */
export function keptOpen(e: GestureResponderEvent): boolean {
  const k = kept !== null && sameTouch(kept, e.nativeEvent);
  kept = null;
  return k;
}

/**
 * Natively: the props that make a view keep the open details – the native counterpart of the web's marks in KEEP_OPEN (Kasterl,
 * „+“, the calendar's head, the pinboard's cards, islands and list rows, the panel itself). Web: none, the data marks do it.
 * Spread on a view without an onTouchStart of its own.
 */
export const KEEP_OPEN_TOUCH: object = Platform.OS === 'web' ? {} : { onTouchStart: markKeepOpen };
