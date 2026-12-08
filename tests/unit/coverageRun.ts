// Time limits for the coverage run (r13-rv0 requirement 6, R13-W3-B1): v8 coverage counts every block, so CPU-heavy cases run
// several times slower in `npm run test:coverage` than in `npx vitest run`. On the CI runner (2 cores, 2 workers) four cases
// overran their limits there although every expectation held (2026-11-13: the flip-flop sweep of deleteZone 25.2 s of 30 s and
// over 30 s, mediaSync 8.8 s and uiWords 9.7 s of 5 s; plain and alone on Robin's machine 3.8 s, 1.7 s, 1.0 s). Such a case
// keeps its limit in every other run and gets COVERAGE_SLOWDOWN times as long only while coverage is collected. Nothing else
// changes: the expectations stay as they are. Since 2026-11-16 the default limit of every case (5 s) follows the same factor in
// the coverage run (vitest.config.mts; CI run 43801016600: syncSections „vor 48 KB …“ 7.0 s of 5 s, alone here 1.0 s).
//
// Vitest hands no public „coverage on“ to a test file; it does hand each worker its serialized config (`__vitest_worker__`,
// the state Vitest's own runtime reads). `coverageRun.test.ts` fails in every run if that state or its boolean `coverage.enabled`
// moves (R13-RV0-B4: it cannot see whether the field is true under `--coverage` – that showed a probe of r13-rv0, a 1000 ms limit
// running out without coverage and holding with it). Were a Vitest update to keep the field but stop setting it, the four cases
// would lose their longer limits unnoticed, until the old timeouts came back in the CI coverage step.

/** How much longer a listed case may take while coverage is collected: the worst case seen in CI (9.7 s of 5 s), twice over. */
export const COVERAGE_SLOWDOWN = 4;

interface WorkerState {
  config?: { coverage?: { enabled?: unknown } };
}

/** The config Vitest gave this worker, or undefined outside Vitest. */
export function vitestWorkerConfig(): WorkerState['config'] {
  return (globalThis as { __vitest_worker__?: WorkerState }).__vitest_worker__?.config;
}

/** True while this run collects coverage (`vitest run --coverage`, the CI step „Kern-Tests mit Coverage“). */
export function coverageRun(): boolean {
  return vitestWorkerConfig()?.coverage?.enabled === true;
}

/** A case's own time limit: `ms` as before, COVERAGE_SLOWDOWN times as long in the coverage run. */
export function coverageTimeout(ms: number, coverage = coverageRun()): number {
  return coverage ? ms * COVERAGE_SLOWDOWN : ms;
}
