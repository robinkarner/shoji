// Playwright (Plan §11 „Playwright (tests/web/)“). Target, parallel runs and limits (Auftrag runde12-tempo, Anf. 3, 4, 6, 8):
// - Target: by default the test build, a static dev export of the working tree (scripts/export-test.mjs) on port 8087; the
//   webServer builds it when its stamp changed and serves it, the global setup checks that the server on the port serves the
//   build of THIS working tree (P15-TEMPO-B2). APP_ZIEL=dev tests against the Metro dev server 8088 (N368;
//   never 8082, Robin's checked version with its service worker).
// - This file is loaded again in every worker process, so it only reads the environment and never measures or waits. The
//   start script scripts/test-web.mjs (npm run test:web …) decides once and hands over: PW_WORKERS (parallel runs from free
//   commit memory and cores), PW_GESAMTGRENZE_MS (limit of the whole run from cases and runs), PW_MAX_FEHLER (stop after so
//   many red cases), PW_BERICHT (JSON report of this run), PW_TAGS (tags the run asks for, e.g. @timing). Called directly
//   (npx playwright test …): one run, 60 min, at most 10 red cases, a report with a time stamp.

import { join } from 'node:path';

import { defineConfig } from '@playwright/test';

// the environment under its neutral names (APP_ZIEL, APP_TEST_PORT, APP_SHOTS …), scripts/umgebung.mjs
const target = process.env.APP_ZIEL === 'dev' ? 'dev' : 'test';
const testPort = Number(process.env.APP_TEST_PORT ?? 8087);
const baseURL = target === 'dev' ? 'http://localhost:8088' : `http://localhost:${testPort}`;
const positive = (value: string | undefined): number | undefined => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
const workers = positive(process.env.PW_WORKERS) ?? 1;

// Normal runs leave out what only runs on purpose (CLAUDE.md Abschnitt 5, tests/README.md): @timing (time- and load-dependent
// twins, npm run test:timing), @visual (baselines only on Windows), @perf (measuring run), @store (store screenshots, Los E).
// A tag is let in when the run asks for it: PW_TAGS from the start script, or the tag on the command line (--grep @perf).
// Playwright applies a CLI --grep/--grep-invert on top of the config's grepInvert, so excluding here never widens a run.
const OPTIONAL_TAGS = ['@timing', '@visual', '@perf', '@store'];
const askedFor = (tag: string) => (process.env.PW_TAGS ?? '').split(/[\s,|]+/).includes(tag) || process.argv.some((arg) => arg.includes(tag));
const excluded = OPTIONAL_TAGS.filter((tag) => !askedFor(tag));
const grepInvert = excluded.length ? new RegExp(excluded.join('|')) : undefined;

// One JSON report per run (Anf. 6): a later run never overwrites an earlier one; letzter-lauf.json is a copy of the newest.
const reportDir = join('.werkstatt', 'pw');
const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(/[: ]/g, '-');
const report = process.env.PW_BERICHT ?? join(reportDir, `${stamp}.json`);

export default defineConfig({
  testDir: 'tests/web',
  workers,
  // Tests of one file run in parallel too (Anf. 4): no spec shares state between tests (no serial mode, no beforeAll, no
  // storageState; every test has a fresh context) – measured with the whole suite in r12c2/p15-tempo (Nachweis there).
  // PW_GANZ_PARALLEL=0 runs whole files per worker again (only for comparisons).
  fullyParallel: process.env.PW_GANZ_PARALLEL !== '0',
  // Retries hide wobbling cases: none locally (a red case gets one targeted attempt, CLAUDE.md Abschnitt 5), one in the CI.
  retries: process.env.CI ? 1 : 0,
  maxFailures: positive(process.env.PW_MAX_FEHLER) ?? 10,
  globalTimeout: positive(process.env.PW_GESAMTGRENZE_MS) ?? 60 * 60_000,
  reporter: [['list'], ['json', { outputFile: report }], ['./tests/web/lauf-reporter.ts', { report, latest: join(reportDir, 'letzter-lauf.json') }]],
  // Per test 90 s (CLAUDE.md „Grenzen und Zeitbudgets“); exceptions per test.setTimeout in the spec, at most 360 s.
  timeout: 90_000,
  grepInvert,
  globalSetup: target === 'test' ? './tests/web/global-setup.mjs' : undefined,
  // Baselines je Projekt und Betriebssystem (Schriftglättung unterscheidet sich zwischen Windows und Linux-CI)
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}',
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' },
  },
  use: {
    baseURL,
    // Cloud containers have no Google Chrome, only a preinstalled Chromium (CODEKARTE „Fallstricke“):
    // PW_CHROMIUM=/opt/pw-browsers/chromium starts that one instead of the channel.
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : { channel: 'chrome' }),
    locale: 'de-AT',
    timezoneId: 'Europe/Vienna',
    trace: 'retain-on-failure',
  },
  // channel 'chrome' nutzt in der CI das auf ubuntu-latest vorinstallierte Google Chrome (kein `playwright install` nötig).
  // Test build: a running server on the port is reused – it reads the newest build on every request; test-web.mjs and the
  // global setup bring the build up to date first. Timeout: the export took 3.4–17.6 s with a warm Metro cache and 11.0 s with
  // a cold one (r12c2/p15-tempo, 2026-10-22); 120 s leave room for a slower CI runner.
  // Dev server: in the CI (CI=true, no TTY) expo start runs non-interactively (no prompts, no browser, no file watcher).
  webServer:
    target === 'dev'
      ? { command: 'npx expo start --web --port 8088', url: baseURL, reuseExistingServer: true, timeout: 240_000 }
      : { command: `node scripts/export-test.mjs --serve ${testPort}`, url: baseURL, reuseExistingServer: true, timeout: 120_000 },
  // Welche Tests in welchem Projekt laufen, sagen die Tags der Tests (@desktop, @tablet, @mobile) – keine Skip-Listen.
  projects: [
    {
      // Panel in-flow (≥ 1328 px), Maus-Drag
      name: 'desktop',
      grep: /@desktop/,
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      // Panel als Overlay (1024–1327 px), Maus-Drag
      name: 'tablet',
      grep: /@tablet/,
      use: { viewport: { width: 1024, height: 768 } },
    },
    {
      // Mobile-Board, Inspector als Route, Drag nur am Griff (CDP-Touch)
      name: 'mobile',
      grep: /@mobile/,
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
    {
      // iPad portrait: details as an overlay panel from 768 px (round 12, package 10 req. 1a), touch
      name: 'ipad',
      grep: /@ipad/,
      use: { viewport: { width: 820, height: 1180 }, hasTouch: true },
    },
  ],
});
