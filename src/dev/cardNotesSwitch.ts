// Switch of the short notes in the cards for the tests and the measuring runs (r13-g32, Auftrag runde13-gestaltung Paket G32; like
// wheelSnapSwitch.ts): the global `__APP_CARD_NOTES__`, set by a script before the app's code runs (Playwright addInitScript –
// tests/web/r13-g32.spec.ts, tests/perf/tools/lib.cjs with KASTERL_NOTIZEN):
//   true  | 'an'   → the cards show the line of their note (G32-E2)
//   false | 'aus'  → the cards show the sign (G31)
// Absent (the app on every device) → the device's choice decides (src/ui/state/cardNotesPref.ts; off by default, G32-E1). The
// switch only gives the start value – a choice made in the app afterwards wins. Pure TypeScript (tests/unit/cardNote.test.ts).

/** Name of the global switch. */
export const CARD_NOTES_SWITCH = '__APP_CARD_NOTES__';

/** The switch in `scope` (default globalThis): on or off, or null when it is not set (the device's choice decides). */
export function cardNotesSwitch(scope: object = globalThis): boolean | null {
  if (!(CARD_NOTES_SWITCH in scope)) return null;
  const value = (scope as Record<string, unknown>)[CARD_NOTES_SWITCH];
  if (value === true || value === 'an') return true;
  if (value === false || value === 'aus') return false;
  return null;
}
