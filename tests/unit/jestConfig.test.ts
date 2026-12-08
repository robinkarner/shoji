// jest.config.js finds the component tests wherever the working tree lies (Los KD acceptance, 2026-11-04): Jest turns the
// backslashes of a resolved Windows glob into slashes except before `.`, which it keeps as a glob escape, so a glob that embeds
// the rootDir never matched in a worktree under `.worktrees\` ("No tests found", 0 component tests checked). The folder goes
// into `roots` (a path), the globs stay relative.

// TypeScript 6 no longer includes @types/node by itself (types: []); this test needs node:module.
/// <reference types="node" />

import { createRequire } from 'node:module';

import { describe, expect, it, vi } from 'vitest';

import { ohneWorkerUmgebung } from './workerUmgebung';

// r14-h1 (Anf. 5): independent of JEST_WORKERS, VITEST_WORKERS, PW_WORKERS and CI of the shell.
ohneWorkerUmgebung();

interface JestConfig {
  roots?: string[];
  testMatch?: string[];
}

async function loadConfig(): Promise<JestConfig> {
  // a fixed worker count: the config then measures no memory (restored after the case by ohneWorkerUmgebung)
  vi.stubEnv('JEST_WORKERS', '1');
  const load = createRequire(import.meta.url)('../../jest.config.js') as () => Promise<JestConfig>;
  return await load();
}

describe('jest.config.js', () => {
  it('looks for tests only in tests/components, named by roots', async () => {
    const config = await loadConfig();
    expect(config.roots).toEqual(['<rootDir>/tests/components']);
  });

  it('matches with relative globs only: no rootDir and no absolute path in testMatch', async () => {
    const config = await loadConfig();
    expect(config.testMatch?.length).toBeGreaterThan(0);
    for (const glob of config.testMatch ?? []) {
      expect(glob, glob).not.toContain('<rootDir>');
      expect(/^([A-Za-z]:)?[\\/]/.test(glob), glob).toBe(false);
    }
  });
});
