// r14-h1 (Auftrag runde14-1.0.2-teil-a, Paket H1, Anf. 5): unit tests of worker counts and the environment run without
// JEST_WORKERS, VITEST_WORKERS, PW_WORKERS and CI of the calling shell. Lesson of r17: the closing step retried `npm run check`
// with JEST_WORKERS=1, and ressourcen.test.ts turned red – jestWorkers({ override: undefined }) falls back to its default
// process.env.JEST_WORKERS (a destructuring default applies to undefined). A case that tests a variable sets it with vi.stubEnv.

import { afterEach, beforeEach, vi } from 'vitest';

/** The variables that change worker counts (scripts/ressourcen.mjs, jest.config.js, playwright.config.ts). */
export const WORKER_UMGEBUNG = ['JEST_WORKERS', 'VITEST_WORKERS', 'PW_WORKERS', 'CI'] as const;

/** Removes WORKER_UMGEBUNG before each case of the calling file or describe block and restores the shell's values after it. */
export function ohneWorkerUmgebung(): void {
  beforeEach(() => {
    for (const name of WORKER_UMGEBUNG) vi.stubEnv(name, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
}
