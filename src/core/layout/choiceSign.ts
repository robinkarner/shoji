// How a chosen element shows it (r14-ma1, E52; Robin N283 „auf der linken Seite von einem Element bisschen was, dass es ausgewählt
// ist. So ein bisschen ein dickerer Rahmen“ and „erstens einmal ist der verpackt, glaube ich“). Pure TypeScript, deterministic.
// Two signs, the same in the week board, on the phone and in the calendar:
// - the ring (chosen, alone or together): one stroke of 2 px on the element's edge, 1 px outside and 1 px inside it (SELECT_RING).
//   Until r14-ma1 it was two things, a 1-px border and a 1-px shadow around it: a calendar block showed only the shadow's 1 px on its
//   left, where its border is the column's colour – the ring was thinner there than on the other three sides;
// - with the keyboard's focus as well (Tab or an arrow brought it there; after Enter or Esc in the title it stays as it was, Sammelrunde
//   Los 1.0.2-D, R14-MA1-G2): the same ring 1 px stronger outwards (FOCUSED_RING_WIDTH), never a second ring around it;
// - the edge (chosen together, choiceMarked in core/domain/multiSelect): 4 px in the accent inside the element's left edge
//   (CHOICE_EDGE) and beside it a line in `surface` (CHOICE_EDGE_GAP), over the element – it covers the column's 3-px stripe, nothing
//   in the layout moves.

/** The ring: its stroke and where it starts, seen from the element's outer edge (negative = inside it). */
export const SELECT_RING = { width: 2, offset: -1 } as const;

/** The ring of a chosen element that has the keyboard's focus (web, src/app/_layout.tsx): from the same inner edge, px. */
export const FOCUSED_RING_WIDTH = 3;

/** The edge of an element chosen together with others, from the element's outer left edge, px. */
export const CHOICE_EDGE = 4;

/** Least contrast of the edge against the line beside it (WCAG 1.4.11). */
export const CHOICE_EDGE_CONTRAST = 3;

/**
 * The line in `surface` right of the edge, px – at every element chosen together with others, so that all of them look the same
 * (Sammelrunde Los 1.0.2-D, R14-MA1-G1; until then only beside a tone the edge would not stand out from). Chosen alone, an element
 * shows its column's stripe there: in a red column ring and stripe together are as wide as the edge and almost its colour. The line
 * is what tells the two apart without the colour. In the dark scheme 2 px: there 1 px between accent and a dark red tone is not seen.
 */
export const CHOICE_EDGE_GAP = { lite: 1, deep: 2 } as const;
