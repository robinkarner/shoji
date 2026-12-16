// Switch of the gentle snap after the mouse wheel for the tests and the measuring runs (r13-g14, Auftrag runde13-gestaltung
// Paket G14, G14-E7; like backupSwitch.ts): the global `__APP_WHEEL_SNAP__`, set by a script before the app's code runs
// (Playwright addInitScript – tests/web/fixtures.ts sets false for every test, tests/perf/tools/lib.cjs false unless a session asks):
//   false | 'aus'  → never snap (the whole web suite: 26 specs wheel and then read positions)
//   true  | 'an'   → snap as in the app (r13-g14's spec, the measuring scenarios)
// Absent (the app on every device) → on. Only while the switch is set, the board shows the snap's state in the global
// `__appWheelSnap` (src/ui/board/wheelSnap.web.ts) – specs wait for its decision instead of a time; on Robin's devices it never
// exists. Pure TypeScript (tests/unit/wheelSnap.test.ts).

/** Name of the global switch. */
export const WHEEL_SNAP_SWITCH = '__APP_WHEEL_SNAP__';

/** Whether the switch in `scope` (default globalThis) lets the board snap; `set` = the switch is there (tests, measuring). */
export function wheelSnapSwitch(scope: object = globalThis): { on: boolean; set: boolean } {
  if (!(WHEEL_SNAP_SWITCH in scope)) return { on: true, set: false };
  const value = (scope as Record<string, unknown>)[WHEEL_SNAP_SWITCH];
  return { on: !(value === false || value === 'aus'), set: true };
}
