// Global access to the general render window of renderProbe (r12c/p15-mess) – native variant: nothing is exposed. The
// measuring scripts (tests/perf/tools/) drive a browser; on a device the window is read through the probe API itself.
// Web variant: renderWindowAccess.web.ts (same base name, Plan §4.3 rule 6).

/** What the measuring scripts call: open a window under a label, close it and read the renders per probe name. */
export interface RenderWindowAccess {
  /** Opens (or restarts) the window; false while the measurement is off – then nothing is counted. */
  start(label: string): boolean;
  /** Closes the window: renders per `useRenderProbe` name since `start` (names without a render are missing). */
  stop(): Record<string, number>;
  /** r14-gl1: renders per probe name and key (a card's element id) of the window closed last – only probes that pass a key. */
  keyed(): Record<string, Record<string, number>>;
}

/** Native: no global; `access` null removes nothing. */
export function exposeRenderWindow(access: RenderWindowAccess | null): void {
  void access;
}
