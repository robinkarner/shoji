// Letting go of a lifted element at its own place (Paket r14-gf3, Auftrag runde14-1.0.1 Paket GF3 requirement 1, decision E1;
// Robin N215-3 „wenn man dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist auch komplett
// unerwünscht“). Robin's tap rule stays: a release without travel is a tap, however long the press (Plan §13). Until r14-gf3 the
// Leitung's rule D4 stretched it to a lift: a card lifted and let go without a target was a long tap and chose it (details,
// title). Now that holds for the mouse only – it lifts from 4 px of travel, so a slow click that wobbled a few pixels is still a
// click. At the touch (natively and in the touch web) a lift comes from holding: letting go without a target is a cancel – the
// card glides back, nothing is chosen, no details. One rule for the board, the phone and the calendar.
// Sammelrunde Los 1.0.2-A (R14-NA-B2): „without travel“ is the farthest the pointer ever was from the press point, not where it
// lets go – pulled 80 px away and exactly back is a drag that changed nothing, not a click (before, the details opened).
// Paket r14-mt (E26, Robin N235 „wie man am iPad arbeitet normalerweise“, N237): the touch's cancel became the iPad's way to the
// element's menu – held until it lifts and let go without moving, the element stays at its place and its menu opens at it (the
// menu the right click opens there). „Without moving“ counts from where the element lifted (liftReleaseOpensMenu): a finger that
// went beyond HOLD_SLOP since then drags, also when it came back.

import { HOLD_SLOP } from './holdPress';

/**
 * Is the release of a lifted element a tap? Only with the mouse (`mouse`), at the element's own place (`atHome`: the drop would
 * change nothing) and when the pointer never went `slopPx` or more from the press point (`travel`: farthestTravel over the
 * gesture, its release included).
 */
export function liftReleaseTaps(mouse: boolean, atHome: boolean, travel: number, slopPx: number): boolean {
  'worklet';
  return mouse && atHome && travel < slopPx;
}

/**
 * r14-mt (E26): does the release of a lifted element open its menu? Only for a lift of a hold at the touch (`held`: no mouse, no
 * stylus that lifted by moving), at the element's own place (`atHome`: the drop would change nothing) and when the finger never went
 * beyond HOLD_SLOP from the point where the element lifted (`liftTravel`: farthestTravel from the lift point, the release included).
 * An end of the net, a cancel or a second finger never get here: they end the lift without success.
 */
export function liftReleaseOpensMenu(held: boolean, atHome: boolean, liftTravel: number): boolean {
  'worklet';
  return held && atHome && liftTravel <= HOLD_SLOP;
}

/**
 * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E38; Robin N215-7: „… eine andere Kalenderwoche ziehen willst, dann … brauche ich
 * diese vertikalen Ansichten“): do the strips of the neighbour weeks stand while an element is lifted at the phone? Once it is
 * dragged – the finger went beyond HOLD_SLOP from where it lifted, the complement of liftReleaseOpensMenu: a hold let go without
 * that opens the menu and never shows them – or once an edge counts (`edgeSide` ≠ 0: a push into the zone it lifted in, which
 * arms after fewer px than HOLD_SLOP), so no week turns under the finger without its strip.
 */
export function liftShowsWeekStrips(liftTravel: number, edgeSide: number): boolean {
  'worklet';
  return liftTravel > HOLD_SLOP || edgeSide !== 0;
}

/** Farthest distance from the press point so far, with the pointer now at (dx, dy) from it. */
export function farthestTravel(prev: number, dx: number, dy: number): number {
  'worklet';
  const d = Math.sqrt(dx * dx + dy * dy);
  return d > prev ? d : prev;
}
