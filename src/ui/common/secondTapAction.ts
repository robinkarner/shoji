// The double action of each view (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 3): the second-tap guard (secondTapGuard.web.ts,
// Los B P8+9) gives the second tap of a double tap to the element tapped first – also when the view glided away under the pointer
// with the opening panel. What that second tap DOES belongs to the view: board and calendar edit the title (cardTap.editFirstTapped,
// as built), the pinboard its card's text (17b Anf. 6). The shell (ViewShell) registers the view's action; the guard calls the
// one of the visible view. Before, the guard called the board's title edit directly (a common module importing the board).

import type { Id } from '@/core/domain/types';
import { currentView, type ViewKey } from '@/ui/app/views';

/**
 * `at`: where the second press was (client coordinates; r13-u1: a pinboard note takes the caret there). `presses` 3 (r13-u4,
 * R13-U4-B2): the third press of a triple tap – board and calendar mark the whole title; absent: the double tap.
 */
export type SecondTapAction = (id: Id, at?: { x: number; y: number }, presses?: 3) => void;

const actions = new Map<ViewKey, SecondTapAction>();

/** Set (or with undefined remove) the double action of `view`. */
export function setSecondTapAction(view: ViewKey, action: SecondTapAction | undefined): void {
  if (action) actions.set(view, action);
  else actions.delete(view);
}

/** Run the double (or with `presses` 3 the triple) action of the visible view for the first-tapped element; false when it has none. */
export function runSecondTapAction(id: Id, at?: { x: number; y: number }, presses?: 3): boolean {
  const view = currentView();
  const action = view ? actions.get(view) : undefined;
  if (!action) return false;
  if (presses === 3) action(id, at, 3);
  else if (at) action(id, at);
  else action(id);
  return true;
}
