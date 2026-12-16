import { defineConfig } from 'vitest/config';
import { vitestWorkers } from './scripts/ressourcen.mjs';
import { COVERAGE_SLOWDOWN } from './tests/unit/coverageRun';

// Workers from the free memory (CLAUDE.md "Grenzen und Zeitbudgets"): without a limit Vitest starts one per core and took
// the free commit down to 0.4 GB (2026-10-30); big foreign programs count half their private memory on top (DAZ Studio,
// 2026-11-06). VITEST_WORKERS or --maxWorkers on the command line override it.
const workers = vitestWorkers();
console.log(`Vitest-Worker: ${workers.workers} (${workers.reason})`);

// Default limit of a case (CLAUDE.md "Zeitgrenzen der Tests"): 30 s, COVERAGE_SLOWDOWN times as long while coverage is collected
// (tests/unit/coverageRun.ts). The CI coverage step ran syncSections „vor 48 KB …“ for 7.0 s of 5 s on 2026-11-16 (run
// 43801016600; alone on Robin's machine about 1 s) – every expectation held. Raised from 5 s on 2026-11-19: a foreign program
// on Robin's machine takes all 20 cores for 2 to 4 minutes about every quarter hour, and npm run check then timed out cases
// that pass alone in 4 s (syncConformance „Snapshot über 1 MB“, run r16; sampling .werkstatt/leitung/ressourcen/sampling.csv).
// The limit catches hangs, not slowness. Cases with their own limit keep it (coverageTimeout).
const coverage = process.argv.includes('--coverage') || process.argv.some((a) => a.startsWith('--coverage.enabled'));
const testTimeout = coverage ? 30_000 * COVERAGE_SLOWDOWN : 30_000;
console.log(`Vitest-Zeitgrenze je Fall: ${testTimeout / 1000} s${coverage ? ' (Coverage)' : ''}`);

// Nur der Kern (src/core) wird mit Vitest getestet — reines TypeScript ohne React Native.
export default defineConfig({
  test: {
    maxWorkers: workers.workers,
    testTimeout,
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    // Coverage (Plan §11): npm run test:coverage → Kurzfassung im Terminal, HTML-Bericht in coverage/.
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts'],
      exclude: ['src/core/store/createRepository.native.ts', 'src/core/store/db.native.ts'],
      reporter: ['text-summary', 'html'],
      // Schwellen = am 2026-10-09 gemessener Stand, auf ganze Prozent abgerundet (97,51 / 93,10 / 98,64 / 99,02 %).
      // Sie verhindern nur Rückschritte; sobald die Kern-Tests vollständig sind, werden alle vier auf 100 angehoben.
      thresholds: {
        statements: 97,
        branches: 93,
        functions: 98,
        lines: 99,
      },
    },
  },
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
    },
  },
});
