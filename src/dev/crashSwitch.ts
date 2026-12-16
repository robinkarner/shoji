// Test switch for the error pages (r14-gf14, GF14 requirement 3; like panelSideSwitch.ts): the global `__APP_ABSTURZ__`, set by a
// script before the app's code runs (Playwright addInitScript) or by a native test, names a route that throws while it draws –
// `kalender`, `wochenboard`, `pinnwand`, `tagesplan`, `editor`, `einstellungen`, `sync`, `details`, `dokument`, `bild`, `fotos`
// (r14-ph). Absent (the app on every device) nothing happens. Clearing it and pressing „Neu laden“ draws the route again. Pure
// TypeScript.

/** Name of the global switch. */
export const CRASH_SWITCH = '__APP_ABSTURZ__';

/** The routes the switch can name (each route calls crashProbe with its own). */
export type CrashRoute = 'wochenboard' | 'kalender' | 'pinnwand' | 'tagesplan' | 'editor' | 'einstellungen' | 'sync' | 'details' | 'dokument' | 'bild' | 'fotos';

/** The text of the thrown error (tests tell it from a real one). */
export function crashText(route: CrashRoute): string {
  return `Testabsturz: ${route} (${CRASH_SWITCH})`;
}

/** Throws when the switch in `scope` (default globalThis) names `route`. */
export function crashProbe(route: CrashRoute, scope: object = globalThis): void {
  if ((scope as Record<string, unknown>)[CRASH_SWITCH] === route) throw new Error(crashText(route));
}
