// How much of a view's right edge the open details overlay covers (r13-g5, G5-E5, Robin N083/V408: the element panel on the
// right). DetailsSide provides it around the view; what stands at the view's right edge and must stay reachable beside the
// overlay reads it – the touch board's floating „+“ pair (CreateFab) shifts left by it and glides with the overlay. A context,
// not a prop of the view: opening and closing the overlay render only its readers, never the board (no render per frame either –
// the shift glides per CSS transition). 0 without an overlay, while it slides out, on the left and below 768 px.
// r13-gk2: the same for the left edge (the details on the left, „Ansicht“ › „Details links“) – the pinboard's island with its
// name stands at the surface's top-left corner and steps beside the overlay; 0 without an overlay, on the right and below 768 px.

import { createContext, useContext } from 'react';

export const SideCoverContext = createContext(0);
export const SideCoverLeftContext = createContext(0);
/**
 * Nacharbeit Los 1.0.2-B (r14-sl1, E19): the width of the panel that stands open in the flow on the view's right (0: none, on the
 * left, while it glides or lies over the view). The view is narrower then, so its right edge – and the touch board's „+“ pair with
 * it – stands near the window's middle, where the toast stands: the pair lifts the toast above itself, as beside the overlay.
 */
export const SideBesideRightContext = createContext(0);

/** Width of the view's right edge the details overlay covers now (0: nothing). */
export function useSideCoverRight(): number {
  return useContext(SideCoverContext);
}

/** Width of the view's left edge the details overlay covers now (0: nothing). */
export function useSideCoverLeft(): number {
  return useContext(SideCoverLeftContext);
}

/** Width of the panel standing open in the flow on the view's right (0: none). */
export function useSideBesideRight(): number {
  return useContext(SideBesideRightContext);
}
