// The mouse pointer over a draggable element (Paket r14-ks, E22; Robin N236: no grip any more). Without the grip's dots the
// element itself shows that it can be dragged: the open hand („grab“) while the mouse is over a card, a calendar block or a tray
// chip, the closed hand („grabbing“) everywhere while one of them is dragged with the mouse. Web with a fine pointer only;
// natively and at the touch nothing changes (the hold lifts there).
//
// Two rules in one style element, added once:
// - `[data-grab="1"]` shows the open hand – with !important: Gesture Handler writes the cursor of its detector's view inline
//   (`grabbing` at the activation, `auto` after every end), which would outweigh a plain rule on that view. Children inherit it; a
//   title field that writes and the checkbox set their own cursor on their own element.
// - `html[data-itemdrag]` shows the closed hand on every element while a drag runs (set by DragContext while a ghost stands): the
//   pan's own `activeCursor` sits on the detector's view only, and the element the pointer was captured at keeps its open hand.

import { Platform } from 'react-native';

import { hasFinePointer } from '@/ui/state/density';

const DRAG_ATTR = 'data-itemdrag';
let rulesAdded = false;

function ensureRules(): void {
  if (rulesAdded || typeof document === 'undefined') return;
  rulesAdded = true;
  const style = document.createElement('style');
  style.textContent = `[data-grab="1"] { cursor: grab !important; } html[${DRAG_ATTR}], html[${DRAG_ATTR}] * { cursor: grabbing !important; }`;
  document.head.appendChild(style);
}

/** Web with a mouse: the open hand over the element carrying the returned dataSet entry (merge it into the element's `dataSet`). */
export function grabMark(on: boolean): { grab?: '1' } {
  if (!on || Platform.OS !== 'web') return {};
  ensureRules();
  return { grab: '1' };
}

/** Web with a mouse: the closed hand on the whole page while `on` (an element is dragged); natively and at the touch a no-op. */
export function setItemDragCursor(on: boolean): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (on && !hasFinePointer()) return;
  ensureRules();
  if (on) document.documentElement.setAttribute(DRAG_ATTR, '');
  else document.documentElement.removeAttribute(DRAG_ATTR);
}
