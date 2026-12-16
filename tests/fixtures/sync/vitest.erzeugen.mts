import { defineConfig } from 'vitest/config';

// r13-st1: runs only the generator of the frozen sync folder (tests/fixtures/sync/erzeugen.ts, README.md beside it) – never part
// of the suite (vitest.config.mts includes tests/unit only).
const root = new URL('../../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

export default defineConfig({
  test: {
    root,
    include: ['tests/fixtures/sync/erzeugen.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    maxWorkers: 1,
    testTimeout: 120_000,
  },
  resolve: { alias: { '@': `${root}/src` } },
});
