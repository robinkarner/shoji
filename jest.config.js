// Komponententests (Plan §11): jest-expo + React Native Testing Library für reine Darstellungs-Bausteine (src/ui/**).
// Der Kern (src/core) bleibt bei Vitest (vitest.config.mts); Jest sieht nur tests/components/**.
// Aufruf: npm run test:components
//
// Workers (BLD-6, L-64): Jest's default starts cores − 1 workers (19 here); without a pagefile they died at about 5 GB free
// commit memory. The number is computed once at the start from the free commit memory, as for Playwright
// (scripts/ressourcen.mjs `jestWorkers`: min(cores / 2, (free − 4 GB − extra reserve for big foreign processes) / 0.5 GB),
// at least 1, measured there); JEST_WORKERS overrides it; a worker count on the command line (`--maxWorkers`, `-w`,
// `--runInBand`, `-i`) wins, and then nothing is measured. Jest reads this file in its parent process only – the workers get
// the resolved config – so the memory is read once per run.

/** @type {import('jest').Config} */
const config = {
  preset: 'jest-expo',
  // The test folder goes into `roots` (a path, resolved by Jest) and not into the `testMatch` glob: Jest turns the
  // backslashes of a Windows path into slashes except before `.`, which it keeps as a glob escape, so a rootDir inside a
  // dot folder such as `.worktrees\kalender` never matched (`boardy\.worktrees` → "No tests found", Los KD 2026-11-04).
  roots: ['<rootDir>/tests/components'],
  testMatch: ['**/*.test.tsx'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // lucide-react-native exportiert unter der Bedingung „react-native“ reine ESM-Dateien (.mjs), die babel-jest nicht
    // umschreibt (Transform-Muster nur .js/.ts/.tsx). Jest bekommt deshalb das CommonJS-Bundle des Pakets.
    '^lucide-react-native$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  // Muster aus jest-expo (Expo, React Native, React Navigation …), ergänzt um das reine ESM-Paket fractional-indexing (Kern-Sortierschlüssel).
  // react-native-reanimated, react-native-worklets, react-native-gesture-handler und react-native-svg fallen schon unter „react-native“,
  // expo-router unter „expo“. Nicht umgeschrieben werden müssen: lucide-react-native (CommonJS-Bundle, siehe oben – mit Babel über
  // seine ~1700 Icon-Dateien dauerte der kalte Lauf gemessen 26,7 s statt 15,7 s), zustand (Bedingung „react-native“ → CommonJS),
  // drizzle-orm und dexie (Bedingung „require“ → CommonJS).
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|fractional-indexing))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  // Offizielle Mocks: Gesture Handler (jestSetup.js) vor dem Testrahmen; Worklets/Reanimated in tests/components/jest.setup.ts.
  setupFiles: ['<rootDir>/node_modules/react-native-gesture-handler/jestSetup.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/components/jest.setup.ts'],
  // Limit of a case (CLAUDE.md "Zeitgrenzen der Tests"): 30 s instead of Jest's 5 s since 2026-11-19. A foreign program on
  // Robin's machine takes all 20 cores for 2 to 4 minutes about every quarter hour; npm run check then timed out 30 cases of
  // nativeViews.test.tsx that pass alone (46/46, run r17, GF9). The limit catches hangs, not slowness; cases with their own keep it.
  testTimeout: 30_000,
  // A worker whose heap passes this after a test file is replaced by a fresh one (Nacharbeit Los 1.1-WN). Without it the heap of
  // one process grows with every file: run in band – which Jest does by itself when the memory allows only one
  // worker (beside a big foreign program) – the heap ran out after 29 to 34 of 110 files (exit 134, abnahme 2026-12-16). With the
  // limit Jest takes a worker process even for one worker, so the heap stays bounded; `--runInBand` on the command line still
  // runs everything in the parent process and is not bounded by this.
  workerIdleMemoryLimit: '1GB',
};

// A worker count on the command line wins over the config (NACHTRAG-FS-B3): then nothing is measured, and it is said so.
const CLI_WORKERS_RE = /^(?:--maxWorkers|--max-workers|--runInBand|--run-in-band|-w|-i)(?:=|$)|^-w\d/;

/** The worker setting of this run: { maxWorkers } from the free memory, or nothing when the command line names it. */
async function workerSetting() {
  if (process.argv.slice(2).some((arg) => CLI_WORKERS_RE.test(arg))) {
    process.stderr.write('Jest: Worker von der Kommandozeile\n');
    return {};
  }
  const { jestWorkers } = await import('./scripts/ressourcen.mjs');
  const { workers, reason } = jestWorkers();
  process.stderr.write(`Jest: ${workers} Worker (${reason})\n`);
  return { maxWorkers: workers };
}

// Jest calls the exported function more than once per run (global and project config): measured and printed once.
let setting;
module.exports = async () => ({ ...config, ...(await (setting ??= workerSetting())) });
