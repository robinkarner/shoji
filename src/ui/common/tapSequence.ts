// Doppeltipp-Erkennung für Kasterl (Board) und Blöcke (Kalender), Design-Runde 10: der erste Tipp wählt SOFORT aus, ein zweiter
// Tipp binnen 350 ms (UIKit-Standard; 250 ms war am iPad zu knapp) und nahe am ersten (24 px) gilt als Doppeltipp und meint das
// ERSTE Element – auch wenn der zweite Tipp wegen einer wegfedernden Ansicht ein Nachbarelement träfe. Reines TypeScript ohne
// React; der Zustand ist modulweit, weil immer nur ein Finger bzw. eine Maus tippt.
// r12s/p08 (Robin N046): the details open with the first tap, so the board glides while a double tap is still possible; the
// second tap may then land on free space instead of a card – takeSecondTap lets that free-space tap complete the double tap.

export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_DIST = 24;

interface LastTap {
  id: string;
  at: number;
  x: number;
  y: number;
}

let last: LastTap | undefined;

function continues(now: number, x: number, y: number): boolean {
  return !!last && now - last.at < DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_TAP_DIST;
}

/** Meldet einen Tipp. `double` = zweiter Tipp einer Folge; `id` ist dann das zuerst getippte Element, sonst das getippte. */
export function registerTap(id: string, x: number, y: number, now: number = Date.now()): { double: boolean; id: string } {
  if (continues(now, x, y)) {
    const first = last!.id;
    last = undefined;
    return { double: true, id: first };
  }
  last = { id, at: now, x, y };
  return { double: false, id };
}

/**
 * A tap on free space (cell background, day body) within the window and distance of the last card tap: the second tap of a
 * double tap whose first tap opened the details and let the view glide away under the pointer. Returns the first-tapped id and
 * ends the sequence; undefined otherwise (the free tap then means what it always meant).
 */
export function takeSecondTap(x: number, y: number, now: number = Date.now()): string | undefined {
  if (!continues(now, x, y)) return undefined;
  const first = last!.id;
  last = undefined;
  return first;
}

/**
 * Like takeSecondTap, but only looks: the id a second tap at (x, y) would belong to, without ending the sequence – so a guard
 * can decide first whether it takes the press at all (secondTapGuard.web.ts: a press on the first-tapped element itself is
 * left to that element's own gestures, which register the tap as usual).
 */
export function peekSecondTap(x: number, y: number, now: number = Date.now()): string | undefined {
  return continues(now, x, y) ? last!.id : undefined;
}

/**
 * How far the second press may lie from the first tap and still count as the pointer standing still (r13-g5, R13-G5-B2): the
 * tap slop of the board and the calendar (TAP_SLOP_PX, 10 px) – below it nobody aimed at something else.
 */
export const SECOND_TAP_STILL_PX = 10;

/**
 * How far a press at (x, y) lies from the first tap that awaits its second one (Infinity without one) – secondTapTakes asks
 * whether the pointer stood still.
 */
export function travelFromFirstTap(x: number, y: number): number {
  return last ? Math.hypot(x - last.x, y - last.y) : Number.POSITIVE_INFINITY;
}

/**
 * Whether the second-tap guard (secondTapGuard.web.ts) takes a press while `first` awaits its second tap. `pressedItem` is the
 * element under the press (`data-itemid` of the card, block or tray chip; null: free space, the details panel), `checkboxFor`
 * the element whose checkbox was pressed (`data-checkfor`; null: no checkbox), `travel` how far the press lies from the first
 * tap (travelFromFirstTap). Left alone are only the first element itself – its own tap and pan decide (pan from 4 px drags it,
 * Plan §13 D4) – and its own checkbox when the pointer went there (it toggles done: a click beside it, then on it). Everything
 * else is taken, a NEIGHBOUR's card or checkbox included (P08-B16): the view glided under the pointer, what lies there now is
 * not what the user aimed at – the release without travel edits the first element's title, a release after travel does nothing.
 * r13-g5 (R13-G5-B2): the own checkbox under a pointer that stood still (less than SECOND_TAP_STILL_PX) is taken as well – with
 * the panel on the right the card shrinks under the pointer while the details open, and a slow double click on its body found
 * its checkbox there (it ticked the card off instead of editing the title).
 */
export function secondTapTakes(first: string, pressedItem: string | null, checkboxFor: string | null, travel: number = Number.POSITIVE_INFINITY): boolean {
  if (checkboxFor !== null) return checkboxFor !== first || travel < SECOND_TAP_STILL_PX;
  return pressedItem !== first;
}

/**
 * The second press of the last double tap (r13-u4, R13-U4-B2): which element it completed, where and when it went down. A third
 * press soon after it and near it is the triple click on that element (it marks the whole title, U-E8) – the browser's own triple
 * click only works where the element still lies under the pointer, and at 1440 the board glides away with the opening panel.
 */
let second: LastTap | undefined;

/** The second press of `id`'s double tap went down at (x, y) – whoever handles it (secondTapGuard.web.ts notes every one). */
export function noteSecondPress(id: string, x: number, y: number, now: number = Date.now()): void {
  second = { id, at: now, x, y };
}

/**
 * A press at (x, y) within DOUBLE_TAP_MS of the noted second press and near it (DOUBLE_TAP_DIST): the id of the element whose
 * triple tap it completes – the whole sequence ends (the first tap too, if no one took the second). undefined otherwise.
 */
export function takeThirdTap(x: number, y: number, now: number = Date.now()): string | undefined {
  const s = second;
  if (!s || now - s.at >= DOUBLE_TAP_MS || Math.hypot(x - s.x, y - s.y) >= DOUBLE_TAP_DIST) return undefined;
  second = undefined;
  last = undefined;
  return s.id;
}

/**
 * Whether the second-tap guard takes the third press of `first`'s triple tap (r13-u4): not on the first element's own text field
 * (`onOwnField` – its own mousedown, the browser's third click, marks the whole title) and not on its own checkbox (it toggles
 * done); everything else, the first element's body included (its tap is blocked while its title is open).
 */
export function thirdTapTakes(first: string, checkboxFor: string | null, onOwnField: boolean): boolean {
  if (checkboxFor !== null) return checkboxFor !== first;
  return !onOwnField;
}

/** Vergisst den letzten Tipp (Tests, Ansichtswechsel). */
export function resetTapSequence(): void {
  last = undefined;
  second = undefined;
}
