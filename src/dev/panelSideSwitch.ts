// Switch of the element panel's side per view for the tests and the measuring runs (r13-kl1, Auftrag runde13-los-m Paket KL1
// requirement 2; like cardNotesSwitch.ts): the global `__APP_PANEL_SIDE__`, an object per view, set by a script before the
// app's code runs (Playwright addInitScript – tests/web/leisteSeite.ts, tests/perf/tools/lib.cjs with LEISTE_SEITE):
//   { board: 'right' }                    → the board's details on the right (the behaviour of r13-g5)
//   { kalender: 'links', pinnwand: 'left' } → German view names and sides are allowed (core/layout/panelSide panelSidesFrom)
// Absent (the app on every device) → the device's choice decides (src/ui/state/panelSidePref.ts), else the default. The switch
// only gives the start value of a view the device has not chosen – a choice made in the app wins and is stored. Pure TypeScript
// (tests/unit/panelSide.test.ts).

import type { PanelSides } from '@/core/layout/breakpoints';
import { panelSidesFrom } from '@/core/layout/panelSide';

/** Name of the global switch. */
export const PANEL_SIDE_SWITCH = '__APP_PANEL_SIDE__';

/** The switch in `scope` (default globalThis): the sides it names, or null when it is not set or names none. */
export function panelSideSwitch(scope: object = globalThis): PanelSides | null {
  if (!(PANEL_SIDE_SWITCH in scope)) return null;
  return panelSidesFrom((scope as Record<string, unknown>)[PANEL_SIDE_SWITCH]);
}
