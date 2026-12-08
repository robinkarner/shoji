// Environment variables of the Vitest runs under neutral names (r13-rb4, Robin N191; R6-E4):
// APP_WRITE_SEQUENCES (sequences.test.ts writes the files anew), APP_LANGLAUF_SEEDS and APP_LANGLAUF_SEED (syncLanglauf.test.ts).
// Those of the scripts and Playwright: scripts/umgebung.mjs. The former names are gone (r14-kr1, V629).

/// <reference types="node" />

/** The three names; nothing else is read under another one. */
export const TEST_ENV_NAMES = ['APP_WRITE_SEQUENCES', 'APP_LANGLAUF_SEEDS', 'APP_LANGLAUF_SEED'] as const;

export type TestEnvName = (typeof TEST_ENV_NAMES)[number];

/** The value of `name`, else undefined. */
export function testEnv(name: TestEnvName, env: Record<string, string | undefined> = process.env): string | undefined {
  return env[name];
}
