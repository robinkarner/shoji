// The coverage-run limits of coverageRun.ts (r13-rv0 requirement 6): the flag comes from the config Vitest gives each worker;
// if Vitest moves it, this file turns red in every run. Whether it is true under `--coverage` it cannot see (R13-RV0-B4,
// coverageRun.ts).

import { describe, expect, it } from 'vitest';

import { COVERAGE_SLOWDOWN, coverageRun, coverageTimeout, vitestWorkerConfig } from './coverageRun';

describe('time limits for the coverage run (R13-W3-B1)', () => {
  it('Vitest still hands this worker its config with the coverage switch (a boolean either way)', () => {
    const config = vitestWorkerConfig();
    expect(config).toBeDefined();
    expect(typeof config?.coverage?.enabled).toBe('boolean');
    expect(coverageRun()).toBe(config?.coverage?.enabled);
  });

  it('a limit stays as it was outside the coverage run and grows by COVERAGE_SLOWDOWN in it', () => {
    expect(COVERAGE_SLOWDOWN).toBe(4);
    expect(coverageTimeout(5_000, false)).toBe(5_000);
    expect(coverageTimeout(30_000, false)).toBe(30_000);
    expect(coverageTimeout(5_000, true)).toBe(20_000);
    expect(coverageTimeout(30_000, true)).toBe(120_000);
    expect(coverageTimeout(5_000)).toBe(coverageRun() ? 20_000 : 5_000);
  });
});
