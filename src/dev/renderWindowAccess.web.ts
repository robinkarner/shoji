// Global access to the general render window of renderProbe (r12c/p15-mess) – web variant: while the measurement is on
// (Perf-HUD, setPerfEnabled), `window.__appRenderWindow` offers `start(label)`/`stop()` to the measuring scripts in
// tests/perf/tools/ and to the Playwright spec r12-p15-mess; switched off, the global is removed again. The probe names
// are string literals (`useRenderProbe('Board')`), so the counts carry readable names in the production export as well.
// Native variant: renderWindowAccess.ts (same base name, Plan §4.3 rule 6).

import type { RenderWindowAccess } from './renderWindowAccess';

export type { RenderWindowAccess } from './renderWindowAccess';

/** Name of the global; the scripts in tests/perf/tools/lib.cjs use the same string. */
const RENDER_WINDOW_GLOBAL = '__appRenderWindow';

/** Sets the global (`access`) or removes it (null). */
export function exposeRenderWindow(access: RenderWindowAccess | null): void {
  const g = globalThis as unknown as Record<string, RenderWindowAccess | undefined>;
  if (access) g[RENDER_WINDOW_GLOBAL] = access;
  else delete g[RENDER_WINDOW_GLOBAL];
}
