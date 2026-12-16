// Start script of the browser tests (Auftrag runde12-tempo, Anf. 3, 4, 6, 9, 10): decides target, selection, parallel runs and
// limits once, prints them, brings the test build up to date and hands everything to Playwright.
//
//   npm run test:web -- <specs> [playwright options]   chosen specs, all projects (narrow with --project=desktop)
//   npm run test:web -- --alle                         the whole suite of all projects (without @timing/@visual/@perf/@store);
//                                                      locally in one part per project when one run would not fit the overall
//                                                      limit (R14-ABN-1, betroffen.mjs wholeSuiteSplit)
//   npm run test:web:betroffen [-- <basis>]            only the areas the change touches (scripts/betroffen.mjs), else @smoke
//   npm run test:web:betroffen -- --abschluss [<basis>] [--projekt=<name>] [--nur-plan]
//                                                      closing run at the end of a package (E8-A, Paket r13-h3b; N135, Paket
//                                                      r13-t2): in the changed, new and named specs the new and changed
//                                                      cases ×3 in all projects, the others ×3 in mobile, ipad, tablet and ×1
//                                                      in desktop; @smoke once; the areas of the changed source files once
//                                                      while they cover at most 50 % of the cases; plan from betroffen.mjs
//   npm run test:web:rot                               the cases red in the last run (@timing/@visual/@perf too): one run, trace
//   npm run test:timing                                the @timing twins: one run, no retry (results are measurements)
//   APP_ZIEL=dev …                                     against the dev server 8082 instead of the test build 8087
//   PW_WORKERS=6 …                                     fixed number of parallel runs (no load bound, no waiting, no limit
//                                                      beside foreign programs – only the memory floor still holds)
//
// Load (r14-pr2, M2; scripts/ressourcen.mjs): right before a run – and before each part of a split suite or closing run – the
// load of the PC is measured and bounds the runs (⌊cores × (1 − load) / 1.4⌋); a big run (more cases than twice its runs, modes
// alle, abschluss, betroffen) waits from 85 % load for at most 5 min with a line every 30 s, then goes on with fewer runs; a
// part of the suite that would surely exceed the local limit with them does not start (L-75). Not in the CI.
//
// playwright.config.ts only reads the environment this script sets (it is loaded again in every worker process).
// Every run (test build and Playwright) holds the shared lock of scripts/pruefen.cjs, from that file's own
// code, in every working tree; not in the CI; under pruefen.cjs it runs nested without waiting (Paket r13-h3a).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import {
  abschlussPlan,
  abschlussProjects,
  baseIdsOfRed,
  changedFiles,
  decideAbschluss,
  describeAbschluss,
  describeAbschlussEnd,
  describeSelection,
  grepFor,
  listedFromReport,
  parseList,
  redCaseLine,
  redCases,
  selectFor,
  wholeSuiteSplit,
} from './betroffen.mjs';
import { describeResult, ensureTestExport, REPO, TEST_PORT } from './export-test.mjs';
import { FLOOR_GB, loadWaitLeft, measureForeignReserve, measureLoad, mustWaitForLoad, surelyOverLimit, waitForFloor, waitForLoad, workersFor } from './ressourcen.mjs';

const require = createRequire(import.meta.url);
const cli = require.resolve('@playwright/test/cli');
/** The one implementation of the lock for heavy runs (holdForScript, ENV_KEY). */
const sperre = require('../scripts/pruefen.cjs');

/**
 * Mean duration of a case per kind of run, in seconds – the base of the run's overall limit. Measured in r12c2/p15-tempo at
 * the test build: whole suite 4.4–4.6 s (e.g. sum 2261 s / 487 cases at 5 runs; median 3.7 s, p90 7.2 s, max 49 s) → 5; @timing
 * with one run 6.6 s (sum 304 s / 46 cases; median 5.3 s, max 32 s) → 10.
 * Sammelrunde Los 1.0.2-A (R14-ABN-1): normal 5 → 6.5 – the acceptance of Los 1.0.1 measured 6.25 s a case and run (1728 cases in
 * 60 min with 3 runs beside a big foreign program; docs/nachweise/runde14/los-1.0.1/NACHARBEIT-abnahme.md) and 7.4 s for ipad and
 * mobile with 5 runs: the suite has grown slower per case since r12c2 (more touch cases, more waiting for glides).
 */
const CASE_SECONDS = { normal: 6.5, timing: 10 };
/** Overall limit = cases × mean / runs × RESERVE + FIXED_MS, at least MIN_MS, at most MAX_MS. */
const RESERVE = 2;
const FIXED_MS = 5 * 60_000;
const MIN_MS = 10 * 60_000;
/**
 * In the CI at most 35 min (P15-TEMPO-B8): the job web-e2e stops after 40 min (ci.yml) – npm ci and the test build take the
 * rest. A run over the limit ends with Playwright's own report instead of a job GitHub cancels without one.
 */
const MAX_MS = (process.env.CI === 'true' ? 35 : 60) * 60_000;
/** Tags a normal run leaves out – the same list as OPTIONAL_TAGS in playwright.config.ts. */
const OPTIONAL_TAGS = ['@timing', '@visual', '@perf', '@store'];

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Does git know `ref` as a commit (a branch, tag, hash, HEAD~1 …)? */
function isCommit(ref) {
  return spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: REPO, stdio: 'ignore' }).status === 0;
}

// ------------------------------------------------------------------------------------------------ command line → mode
const argv = process.argv.slice(2);
const take = (flag) => {
  const i = argv.indexOf(flag);
  if (i < 0) return false;
  argv.splice(i, 1);
  return true;
};
// --abschluss (npm run test:web:betroffen -- --abschluss) is the closing run; without it every mode stays as it was
const abschluss = take('--abschluss');
if (abschluss) take('--betroffen');
const mode = abschluss ? 'abschluss' : take('--betroffen') ? 'betroffen' : take('--rot') ? 'rot' : take('--timing') ? 'timing' : take('--alle') ? 'alle' : 'gezielt';
const target = process.env.APP_ZIEL === 'dev' ? 'dev' : 'test';
const port = target === 'dev' ? 8082 : Number(process.env.APP_TEST_PORT ?? TEST_PORT);

const pwArgs = [];
const env = { ...process.env, APP_ZIEL: target };
// Cloud containers (PW_CHROMIUM, CODEKARTE „Fallstricke“) often run without a UTF-8 locale: Chromium then drops download names
// with umlauts („download“, R13-CLOUD-LANG). Only there and only without a UTF-8 locale; Windows and the CI stay as they are.
if (process.env.PW_CHROMIUM && !/utf-?8/i.test(process.env.LC_ALL || process.env.LANG || '')) {
  env.LANG = 'C.UTF-8';
  if (process.env.LC_ALL) env.LC_ALL = 'C.UTF-8';
}
let selectionNote = '';
/** Playwright's own listing with these arguments: no browser, no web server, no global setup (list mode loads files only). */
const listCases = (args) =>
  spawnSync(process.execPath, [cli, 'test', ...args, '--list', '--reporter=list'], {
    cwd: REPO,
    env: { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: '', PLAYWRIGHT_JSON_OUTPUT_FILE: '' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
/** The closing run's stages with their counts and decision (decideAbschluss), null in every other mode. */
let closing = null;
/** The closing run's files (test lists, reports, red cases) share the time of its plan. */
const closingStamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(/[: ]/g, '-');
/** Stage (a)'s Playwright arguments per run key with its --test-list-invert (written below the plan). */
const closingArgs = new Map();
if (mode === 'abschluss') {
  // the plan and its share come from betroffen.mjs (the only source); here only the command line, counting and running
  const nurPlan = take('--nur-plan');
  const named = [];
  for (let i = 0; i < argv.length; ) {
    const m = /^--projekt(?:=(.*))?$/.exec(argv[i]);
    if (!m) {
      i++;
      continue;
    }
    const value = m[1] ?? argv[i + 1];
    if (!value || value.startsWith('-')) fail('--projekt braucht einen Namen: --projekt=<name> (desktop läuft immer).');
    named.push(value);
    argv.splice(i, m[1] === undefined ? 2 : 1);
  }
  const own = argv.find((a) => /^(--project|--grep|--grep-invert|-g|--repeat-each|--retries|--output|--last-failed)(=|$)/.test(a));
  if (own) fail(`Mit --abschluss wählt das Skript Projekte, Auswahl und Wiederholungen selbst (${own}); ein berührtes Projekt mit --projekt=<name> nennen, desktop läuft immer.`);
  // specs on the command line run along in stage (a): specs guarding earlier fixes of the same function (L-78, L-82)
  const namedSpecs = [];
  for (let i = 0; i < argv.length; ) {
    const p = argv[i].replace(/\\/g, '/').replace(/^\.\//, '');
    if (!/\.spec\.ts$|^tests\//.test(p)) {
      i++;
      continue;
    }
    if (!/^tests\/web\/.+\.spec\.ts$/.test(p) || !existsSync(join(REPO, p))) fail(`Keine Spec unter tests/web/: ${argv[i]}`);
    namedSpecs.push(p);
    argv.splice(i, 1);
  }
  const baseIndex = argv.findIndex((a) => !a.startsWith('-') && isCommit(a));
  const base = baseIndex >= 0 ? argv.splice(baseIndex, 1)[0] : 'HEAD';
  // any other word would reach Playwright as a file filter and narrow every stage; only the value of an option may stay
  const stray = argv.find((a, i) => !a.startsWith('-') && !(i > 0 && /^--?[a-z][a-z-]*$/i.test(argv[i - 1])));
  if (stray) fail(`Unbekanntes Argument für --abschluss: ${stray} (weder Commit noch Spec unter tests/web/).`);
  let projects;
  try {
    projects = abschlussProjects(named);
  } catch (err) {
    fail(err.message);
  }
  const files = changedFiles(base);
  // what the diff changed in each changed spec (test bodies, H2-E4) comes from git against the same base
  const plan = abschlussPlan(files, { projects, named: namedSpecs, base });
  const count = (args) => {
    const listed = listCases([...args, ...argv]);
    const parsed = parseList(listed.stdout);
    if (listed.status === 0 && Number.isFinite(parsed.total)) return parsed;
    if (parsed.total === 0 || /No tests found/i.test(`${listed.stdout}${listed.stderr}`)) return { ...parsed, total: 0 };
    return fail(`Auflisten der Fälle fehlgeschlagen (Code ${listed.status}):\n${(listed.stderr || listed.stdout || '').slice(-3000)}`);
  };
  // stage (a) splits its cases by title: a JSON listing has them exactly (the list reporter joins titles with „ › “)
  const countCases = (args) => {
    const listed = spawnSync(process.execPath, [cli, 'test', ...args, ...argv, '--list', '--reporter=json'], {
      cwd: REPO,
      env: { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: '', PLAYWRIGHT_JSON_OUTPUT_FILE: '' },
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    try {
      return listedFromReport(JSON.parse(listed.stdout.slice(listed.stdout.indexOf('{'))));
    } catch {
      if (/No tests found/i.test(`${listed.stdout}${listed.stderr}`)) return { total: 0, perFile: new Map(), perProject: new Map(), cases: [] };
      return fail(`Auflisten der Fälle fehlgeschlagen (Code ${listed.status}):\n${(listed.stderr || listed.stdout || '').slice(-3000)}`);
    }
  };
  const counts = {};
  for (const stage of plan.stages) {
    if (stage.args) counts[stage.key] = stage.key === 'specs' ? countCases(stage.args) : count(stage.args);
    if (stage.totalArgs) counts.alle = count(stage.totalArgs);
  }
  closing = decideAbschluss(plan, counts);
  console.log(describeAbschluss(plan, files, closing, base));
  // stage (a)'s runs: the cases a run leaves out stand in a test list (--test-list-invert); its listing must give the planned
  // number of runs (a list that leaves out fewer only adds runs, never drops one)
  for (const run of closing.stages.find((s) => s.key === 'specs')?.teil1?.runs ?? []) {
    let args = run.args;
    if (run.invert.length) {
      const list = join('.werkstatt', 'pw', `${closingStamp}-abschluss-${run.key}-ohne.txt`);
      mkdirSync(join(REPO, '.werkstatt', 'pw'), { recursive: true });
      writeFileSync(join(REPO, list), `# Abschlusslauf ${closingStamp}, Teil 1 ${run.how}: diese Fälle laufen hier nicht\n${run.invert.join('\n')}\n`);
      args = [...args, '--test-list-invert', list];
    }
    closingArgs.set(run.key, args);
    const listed = count(args);
    if (listed.total !== run.cases) {
      console.log(`Hinweis: Teil 1 ${run.how} listet ${listed.total} Läufe statt geplant ${run.cases}; es laufen die gelisteten.`);
      run.cases = listed.total;
    }
  }
  if (!closing.stages.some((s) => s.runs)) fail('Abschlusslauf: kein Teil hat Fälle – Befehlszeile prüfen.');
  if (nurPlan) process.exit(0);
  selectionNote = 'Abschlusslauf';
} else if (mode === 'betroffen') {
  // the first argument without a dash that git knows as a commit is the base (default HEAD with the working tree); any other
  // goes to Playwright – the value of `--project desktop` is no base (P15-TEMPO-B10)
  const baseIndex = argv.findIndex((a) => !a.startsWith('-') && isCommit(a));
  const base = baseIndex >= 0 ? argv.splice(baseIndex, 1)[0] : 'HEAD';
  const files = changedFiles(base);
  const selection = selectFor(files);
  console.log(`Geändert gegen ${base}:\n${describeSelection(selection, files)}`);
  const grep = grepFor(selection);
  if (grep) pwArgs.push('--grep', grep);
  selectionNote = grep === null ? 'ganze Suite' : grep;
} else if (mode === 'rot') {
  // Playwright notes the red cases of every run in test-results/.last-run.json; without the file --last-failed would run all
  let lastRun = null;
  try {
    lastRun = JSON.parse(readFileSync(process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE || join(REPO, 'test-results', '.last-run.json'), 'utf8'));
  } catch {
    fail('Kein letzter Lauf gefunden (test-results/.last-run.json fehlt).');
  }
  if (!lastRun.failedTests?.length) {
    console.log('Keine roten Fälle im letzten Lauf.');
    process.exit(0);
  }
  pwArgs.push('--last-failed', '--retries=0', '--trace=on');
  env.PW_WORKERS = '1';
  // the ids of the last run narrow the selection already: let every optional tag in, else a red @timing/@visual/@perf case
  // would be filtered out by the config's grepInvert and the run would report „no red cases“ (P15-TEMPO-B6)
  env.PW_TAGS = [env.PW_TAGS, ...OPTIONAL_TAGS].filter(Boolean).join(',');
  selectionNote = 'zuletzt rote Fälle';
} else if (mode === 'timing') {
  pwArgs.push('--grep', '@timing', '--retries=0');
  env.PW_WORKERS = '1';
  env.PW_TAGS = [env.PW_TAGS, '@timing'].filter(Boolean).join(',');
  selectionNote = '@timing';
} else if (mode === 'alle') {
  selectionNote = 'ganze Suite, alle Projekte';
} else {
  if (!argv.some((a) => !a.startsWith('-'))) {
    fail('Welche Specs? npm run test:web -- <specs> (gezielt), -- --alle (ganze Suite), npm run test:web:betroffen (nur betroffene).');
  }
  selectionNote = 'gezielt';
}
pwArgs.push(...argv);

// ------------------------------------------------------------------------------------------------ lock
// One heavy run at a time across all working trees (Analyse §4.4 Regel 7, HD-14): wait for the lock before the memory floor,
// the test build and Playwright; children get its token (a pruefen.cjs call inside runs nested); released at exit.
const held = await sperre.holdForScript({ cmd: ['node scripts/test-web.mjs', ...process.argv.slice(2)].join(' '), quelle: 'test-web', cwd: REPO });
if (!held.ok) process.exit(3);
if (held.token) env[sperre.ENV_KEY] = held.token;
const lockNote = held.ci
  ? 'keine (CI)'
  : held.nested
    ? 'verschachtelt (hält der aufrufende Lauf)'
    : `genommen${held.waitedMs >= 1000 ? ` nach ${Math.round(held.waitedMs / 1000)} s Warten` : ''}`;

// ------------------------------------------------------------------------------------------------ parallel runs
// PW_WORKERS (or the mode) wins; otherwise computed from free memory and cores. --workers on the command line overrides both.
const cliWorkers = pwArgs.find((a) => a === '-j' || a.startsWith('--workers') || /^-j\d/.test(a));
const ci = process.env.CI === 'true';
/** A fixed number of runs (PW_WORKERS, or the mode's own for rot and timing): no formula, no load, no waiting. */
const fixedWorkers = env.PW_WORKERS && /^\d+$/.test(env.PW_WORKERS) && Number(env.PW_WORKERS) > 0 ? Number(env.PW_WORKERS) : null;
// the floor holds in every mode, also with a fixed number of runs (P15-TEMPO-B7; CLAUDE.md „Speicher“)
const floorFrom = Date.now();
const freeGB = waitForFloor();
/** The memory wait of this call in ms (speicherMs in the lock's protocol). */
let floorWaitMs = Date.now() - floorFrom;
held.note({ speicherMs: floorWaitMs });

/**
 * R14-PR2-B2: the free memory right before a later part of a split run – below the floor it waits as at the start (at most 10 min;
 * CLAUDE.md „Speicher“), the wait counted in speicherMs.
 */
function freeNow() {
  const from = Date.now();
  const free = waitForFloor();
  floorWaitMs += Date.now() - from;
  held.note({ speicherMs: floorWaitMs });
  return free;
}

/**
 * The parallel runs for `free` GB and the `load` (r14-pr2, M2; null: no load bound): a fixed number wins, otherwise the formula;
 * below the floor one run; --workers on the command line over all. → { workers, reason }
 */
function decideWorkers(free, load) {
  let w;
  let why;
  if (fixedWorkers) {
    w = fixedWorkers;
    why = process.env.PW_WORKERS === env.PW_WORKERS ? 'aus PW_WORKERS' : `fest für ${mode === 'rot' ? 'test:web:rot' : 'test:timing'}`;
    why += ` (frei ${free.toLocaleString('de-AT')} GB)`;
  } else {
    // big foreign programs (DAZ Studio, 2026-11-06) keep half their private memory free on top (Windows, not in the CI)
    ({ workers: w, reason: why } = workersFor({ freeGB: free, cores: availableParallelism(), target, foreign: measureForeignReserve(), load }));
  }
  if (free < FLOOR_GB) {
    w = 1;
    why += ` – unter ${FLOOR_GB} GB frei weiter mit 1 Lauf`;
  }
  if (cliWorkers) {
    const n = Number(cliWorkers.replace(/^(--workers=?|-j)/, '') || pwArgs[pwArgs.indexOf(cliWorkers) + 1]);
    if (Number.isInteger(n) && n > 0) w = n;
    why += ` (überschrieben durch ${cliWorkers} auf der Befehlszeile)`;
  }
  return { workers: w, reason: why };
}

/** Load wait of this call in ms (one line in the lock's protocol: lastMs, like speicherMs for the memory). */
let loadWaitMs = 0;
/**
 * r14-pr2 (M2): the runs right before a run of `cases` cases starts – the load measured now, and for a big run of a waiting mode
 * from 85 % a wait (at most 5 min for the whole call, R14-PR2-B1; a line every 30 s, the time announced on the lock); fixed counts,
 * --workers and the CI as before (no load). Big counts against the runs without the load bound: a small run at full load ends sooner
 * than any wait. `free` is measured anew for every later part of a split run, with the wait below the floor (freeNow, R14-PR2-B2).
 */
async function workersNow({ cases, free = freeGB, what }) {
  if (fixedWorkers || cliWorkers || ci) return decideWorkers(free, null);
  let load = await measureLoad();
  const unloaded = decideWorkers(free, null);
  // R14-PR2-B1: one budget of 5 min for the whole call, not per part – once it is spent, only fewer runs
  const left = loadWaitLeft(loadWaitMs);
  const waits = mustWaitForLoad({ mode, cases, workers: unloaded.workers, percent: load.percent, ci });
  if (waits && left === 0) {
    console.log(`Last ${load.percent} % (${load.source}) – die Wartezeit dieses Aufrufs ist aufgebraucht, weiter mit weniger Läufen`);
  } else if (waits) {
    held.extendBy(left + 60_000);
    const waited = await waitForLoad({ load, maxMs: left, what: `${what}: ${cases} Fälle > 2 × ${unloaded.workers} Läufe` });
    loadWaitMs += waited.waitedMs;
    held.note({ lastMs: loadWaitMs });
    load = waited.load;
  }
  return decideWorkers(free, load);
}

// before the first measurement of the load: the formula without it (the closing run's and the split suite's lock estimate)
let { workers, reason } = decideWorkers(freeGB, null);
env.PW_WORKERS = String(workers);

// ------------------------------------------------------------------------------------------------ test build
if (target === 'test') {
  try {
    const result = ensureTestExport();
    console.log(describeResult(result));
    env.APP_TESTFASSUNG = result.stand.stempel;
  } catch (err) {
    fail(err.message);
  }
}

// ------------------------------------------------------------------------------------------------ cases → limits
// Playwright's own listing with the same selection (listCases: no browser, no server): the number of cases sets the overall
// limit and the stop after too many red cases – once per run; the closing run counted its stages in the plan already.
const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(/[: ]/g, '-');
mkdirSync(join(REPO, '.werkstatt', 'pw'), { recursive: true });
const minutes = (ms) => Math.round(ms / 6000) / 10;

/**
 * One Playwright run: overall limit and stop after red cases from its number of cases and its parallel runs (`decided`, default
 * the current ones; r14-pr2: each part of a split run with its own), and the report it writes.
 */
function prepareRun(args, total, note, report, decided = { workers, reason }) {
  const perCase = mode === 'timing' ? CASE_SECONDS.timing : CASE_SECONDS.normal;
  const uncappedLimit = Math.ceil(((total * perCase * 1000) / decided.workers) * RESERVE + FIXED_MS);
  const computedLimit = Math.min(MAX_MS, Math.max(MIN_MS, uncappedLimit));
  const cliLimit = args.find((a) => a.startsWith('--global-timeout'));
  return {
    args,
    total,
    note,
    report,
    workers: decided.workers,
    reason: decided.reason,
    // L-75: even without the reserve the cases would not fit the limit with these runs – a suite part then does not start
    overLimit: !cliLimit && surelyOverLimit({ cases: total, workers: decided.workers, caseSeconds: perCase, limitMs: MAX_MS }),
    perCase,
    uncappedLimit,
    computedLimit,
    cliLimit,
    // waiters at the lock wait as long as this run may take (its limit plus 10 min), not only the default 60 min
    lockMs: Number(/^--global-timeout=(\d+)$/.exec(cliLimit ?? '')?.[1] ?? computedLimit),
    maxFailures: Math.max(10, Math.ceil(total * 0.05)),
  };
}

/** Prints the lines of a run and starts Playwright with its limits (`extra.args` after the run's own, `extra.env` on top). */
function startRun(run, extra = {}) {
  console.log(`Ziel: ${target === 'dev' ? 'Dev-Server' : 'Testfassung'} http://localhost:${port}`);
  console.log(`Sperre: ${lockNote}`);
  console.log(`Auswahl: ${run.note} – ${run.total} Fälle`);
  console.log(`Läufe: ${run.workers} (${run.reason})`);
  console.log(
    `Gesamtgrenze: ${run.cliLimit ? `${run.cliLimit} (Befehlszeile)` : `${minutes(run.computedLimit)} min (${run.total} Fälle × ${run.perCase} s / ${run.workers} Läufe × ${RESERVE} + ${FIXED_MS / 60_000} min)`}; Abbruch nach ${run.maxFailures} roten Fällen; je Test 90 s`,
  );
  console.log(`Bericht: ${run.report}`);
  const runEnv = { ...env, PW_WORKERS: String(run.workers), PW_GESAMTGRENZE_MS: String(run.computedLimit), PW_MAX_FEHLER: String(run.maxFailures), PW_BERICHT: run.report, ...extra.env };
  return spawn(process.execPath, [cli, 'test', ...run.args, ...(extra.args ?? [])], { cwd: REPO, stdio: 'inherit', env: runEnv });
}

/**
 * R14-ABN-1 (Fehlersuche Los 1.0.1): the whole suite in one Playwright run per project (`parts`), one after another under the same
 * lock, test build and parallel runs – each part with its own overall limit, report and output folder; afterwards the red cases of
 * all parts go to the last-run file (npm run test:web:rot) and the run ends with the first failing part's code. `whole` is the run
 * that did not fit (for the line that says why).
 */
async function runInParts(whole, parts) {
  console.log(`Ganze Suite in ${parts.length} Teilen je Projekt: eine Gesamtgrenze von ${minutes(whole.uncappedLimit)} min (${whole.total} Fälle × ${whole.perCase} s / ${whole.workers} Läufe × ${RESERVE} + ${FIXED_MS / 60_000} min) passt nicht in die lokale Obergrenze von ${MAX_MS / 60_000} min`);
  const runs = [];
  for (const project of parts) {
    const args = [...pwArgs, `--project=${project}`];
    const listed = listCases(args);
    const count = Number(/Total: (\d+) tests?/.exec(listed.stdout ?? '')?.[1] ?? NaN);
    if (listed.status !== 0 || !Number.isFinite(count)) {
      if (/No tests found/i.test(`${listed.stdout}${listed.stderr}`)) continue;
      fail(`Auflisten der Fälle von ${project} fehlgeschlagen (Code ${listed.status}):\n${(listed.stderr || listed.stdout || '').slice(-3000)}`);
    }
    const report = process.env.PW_BERICHT ? `${process.env.PW_BERICHT.replace(/\.json$/i, '')}-${project}.json` : join('.werkstatt', 'pw', `${stamp}-alle-${project}.json`);
    // the first part runs with the runs just decided for the whole; each later part decides anew right before it starts (M2)
    runs.push({ project, args, count, report, run: prepareRun(args, count, `${selectionNote} · Teil ${runs.length + 1}: ${project}`, report, whole) });
  }
  held.extendBy(runs.reduce((sum, r) => sum + r.run.lockMs, 0) + (runs.length > 1 ? loadWaitLeft(loadWaitMs) : 0));
  let child = null;
  let stopped = false;
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      stopped = true;
      child?.kill(sig);
    });
  }
  const codes = [];
  const failed = new Set();
  for (const [i, part] of runs.entries()) {
    if (stopped) break;
    const { project } = part;
    const out = join('test-results', `alle-${project}`);
    const lastRun = join(REPO, out, '.last-run.json');
    console.log(`\n── Teil ${i + 1} von ${runs.length}: ${project} ──`);
    let run = part.run;
    if (i > 0) {
      run = prepareRun(part.args, part.count, run.note, part.report, await workersNow({ cases: part.count, free: freeNow(), what: `Teil ${project}` }));
      part.run = run;
      held.extendBy(runs.slice(i).reduce((sum, r) => sum + r.run.lockMs, 0) + (i < runs.length - 1 ? loadWaitLeft(loadWaitMs) : 0));
    }
    if (run.overLimit) {
      // L-75: with these runs the part would surely exceed the local limit – it does not start, the others go on
      console.log(`Teil ${project} startet nicht: ${run.total} Fälle × ${run.perCase} s / ${run.workers} Läufe = ${minutes((run.total * run.perCase * 1000) / run.workers)} min, schon ohne Reserve über ${MAX_MS / 60_000} min (L-75). Läufe: ${run.workers} (${run.reason}). Später mit mehr freiem Speicher oder weniger Last neu starten: npm run test:web -- --alle --project=${project}`);
      codes.push(1);
      part.skipped = true;
      continue;
    }
    child = startRun(run, { args: [`--output=${out}`], env: { PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: lastRun } });
    codes.push(await new Promise((resolve) => child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))));
    try {
      for (const id of JSON.parse(readFileSync(lastRun, 'utf8')).failedTests ?? []) failed.add(id);
    } catch {
      /* no last-run file: the part stopped before Playwright wrote one */
    }
  }
  const lastRunFile = process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE || join(REPO, 'test-results', '.last-run.json');
  mkdirSync(dirname(lastRunFile), { recursive: true });
  writeFileSync(lastRunFile, JSON.stringify({ status: failed.size ? 'failed' : 'passed', failedTests: [...failed] }, undefined, 2));
  console.log(`\nGanze Suite in Teilen: ${runs.map(({ project, skipped }, i) => `${project} ${skipped ? 'nicht gestartet (L-75)' : codes[i] === undefined ? 'nicht gelaufen' : codes[i] === 0 ? 'grün' : `Code ${codes[i]}`}`).join(', ')}${failed.size ? `; ${failed.size} rote Fälle (npm run test:web:rot)` : ''}`);
  process.exit(codes.find((c) => c !== 0) ?? (stopped ? 1 : 0));
}

if (!closing) {
  const listed = listCases(pwArgs);
  const total = Number(/Total: (\d+) tests?/.exec(listed.stdout ?? '')?.[1] ?? NaN);
  if (listed.status !== 0 || !Number.isFinite(total)) {
    if (mode === 'rot' && /No tests found/i.test(`${listed.stdout}${listed.stderr}`)) {
      console.log('Keine roten Fälle im letzten Lauf.');
      process.exit(0);
    }
    fail(`Auflisten der Fälle fehlgeschlagen (Code ${listed.status}):\n${(listed.stderr || listed.stdout || '').slice(-3000)}`);
  }
  // r14-pr2 (M2): the runs with the load right before the start (a big run may wait for it first)
  ({ workers, reason } = await workersNow({ cases: total, what: selectionNote }));
  const run = prepareRun(pwArgs, total, selectionNote, process.env.PW_BERICHT || join('.werkstatt', 'pw', `${stamp}-${mode}.json`));
  // R14-ABN-1: the whole suite that would not fit the local limit in one run goes in one part per project, one after another
  const parts = mode === 'alle' ? wholeSuiteSplit({ uncappedMs: run.uncappedLimit, maxMs: MAX_MS, ci: process.env.CI === 'true', args: pwArgs }) : null;
  if (!parts && mode === 'alle' && run.overLimit && !ci) {
    // L-75: one run of the suite (a project named) that would surely exceed the local limit does not start
    fail(`Die Suite startet nicht: ${run.total} Fälle × ${run.perCase} s / ${run.workers} Läufe = ${minutes((run.total * run.perCase * 1000) / run.workers)} min, schon ohne Reserve über ${MAX_MS / 60_000} min (L-75). Läufe: ${run.workers} (${run.reason}).`);
  }
  if (!parts) {
    held.extendBy(run.lockMs);
    const child = startRun(run);
    child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
  } else {
    await runInParts(run, parts);
  }
} else {
  // ---------------------------------------------------------------------------------------------- closing run (E8-A)
  // The stages one after another under the same lock, test build and parallel runs, counted in the plan already. Each stage
  // has its own limits, report and output folder: Playwright empties its output folder at the start of a run, so the trace
  // of a red case in stage 1 stays. Afterwards the red cases of all stages go to the last-run file npm run test:web:rot reads
  // (those of stage 1 under the ids of a run without repetition, R13-H3B-B3). Stage 1 (N135) is two runs: 'specs' ×3 (new
  // and changed cases everywhere, the others on touch devices) and 'pc' ×1 (the other cases in desktop).
  const stages = closing.stages
    .filter((s) => s.runs)
    .flatMap((s) =>
      s.teil1
        ? s.teil1.runs.filter((r) => r.cases > 0).map((r) => ({ ...s, key: r.key, how: r.how, args: closingArgs.get(r.key) ?? r.args, cases: r.cases }))
        : [s],
    );
  const reportOf = (key) => (process.env.PW_BERICHT ? `${process.env.PW_BERICHT.replace(/\.json$/i, '')}-${key}.json` : join('.werkstatt', 'pw', `${closingStamp}-abschluss-${key}.json`));
  const runs = stages.map((s) => prepareRun([...s.args, ...pwArgs], s.cases, `${s.title} ${s.how}${s.grep ? ` (${s.grep})` : ''}`, reportOf(s.key)));
  held.extendBy(runs.reduce((sum, r) => sum + r.lockMs, 0) + loadWaitLeft(loadWaitMs));
  const codes = {};
  const failed = new Set();
  // red cases of stage (a) under the ids a run without --repeat-each knows (R13-H3B-B3): Playwright's JSON listing of one
  // project gives each case its own id (no browser, no server)
  const listJson = (project, files) => {
    const listed = spawnSync(process.execPath, [cli, 'test', ...files, `--project=${project}`, '--list', '--reporter=json'], {
      cwd: REPO,
      env: { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: '', PLAYWRIGHT_JSON_OUTPUT_FILE: '' },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    try {
      return JSON.parse(listed.stdout.slice(listed.stdout.indexOf('{')));
    } catch {
      return {};
    }
  };
  let unmapped = 0;
  let child = null;
  let stopped = false;
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      stopped = true;
      child?.kill(sig);
    });
  }
  for (const [i, planned] of runs.entries()) {
    if (stopped) break;
    const stage = stages[i];
    const out = join('test-results', `abschluss-${stage.key}`);
    const lastRun = join(REPO, out, '.last-run.json');
    console.log(`\n── Teil ${closing.stages.findIndex((s) => s.title === stage.title) + 1} von ${closing.stages.length}: ${stage.title} ${stage.how} ──`);
    // r14-pr2 (M2): each part with the memory and the load right before it (a big part may wait for the load first)
    const decided = await workersNow({ cases: planned.total, free: i === 0 ? freeGB : freeNow(), what: `${stage.title} ${stage.how}` });
    const run = prepareRun(planned.args, planned.total, planned.note, planned.report, decided);
    runs[i] = run;
    held.extendBy(runs.slice(i).reduce((sum, r) => sum + r.lockMs, 0) + (i < runs.length - 1 ? loadWaitLeft(loadWaitMs) : 0));
    child = startRun(run, { args: [`--output=${out}`], env: { PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: lastRun } });
    codes[stage.key] = await new Promise((resolve) => child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0))));
    let ids = [];
    try {
      ids = JSON.parse(readFileSync(lastRun, 'utf8')).failedTests ?? [];
    } catch {
      /* no last-run file: the stage stopped before Playwright wrote one */
    }
    if (stage.key === 'specs' && ids.length) {
      let report = null;
      try {
        report = JSON.parse(readFileSync(join(REPO, run.report), 'utf8'));
      } catch {
        /* no report: keep the run's own ids */
      }
      const base = report ? baseIdsOfRed(report, listJson) : { ids: [], red: 0, missing: 0 };
      // every red case found: its id once; otherwise the run's own ids stay too (a case red only in a repetition then
      // needs the targeted call named at the end)
      const complete = base.red > 0 && base.missing === 0;
      unmapped = complete ? 0 : Math.max(base.missing, 1);
      ids = complete ? base.ids : [...ids, ...base.ids];
    }
    for (const id of ids) failed.add(id);
  }
  const lastRunFile = process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE || join(REPO, 'test-results', '.last-run.json');
  mkdirSync(dirname(lastRunFile), { recursive: true });
  const lastRunText = JSON.stringify({ status: failed.size ? 'failed' : 'passed', failedTests: [...failed] }, undefined, 2);
  writeFileSync(lastRunFile, lastRunText);
  console.log(`\n${describeAbschlussEnd(closing, codes)}`);
  // Anf. 3 (N135): the red cases of all runs from their reports, and one command that runs only them once (its own last-run
  // file: a later Playwright run overwrites test-results/.last-run.json, this one stays)
  const reports = runs.flatMap((run) => {
    try {
      return [JSON.parse(readFileSync(join(REPO, run.report), 'utf8'))];
    } catch {
      return []; // no report: the run stopped before Playwright wrote one
    }
  });
  const red = redCases(reports);
  if (red.length) {
    console.log(`Rote Fälle aller Teile (${red.length}):`);
    for (const c of red) console.log(redCaseLine(c));
  }
  if (failed.size) {
    // forward slashes: the command must work in Git Bash too (a backslash there escapes the next character)
    const rotFile = `.werkstatt/pw/${closingStamp}-abschluss-rot.json`;
    writeFileSync(join(REPO, rotFile), lastRunText);
    console.log(`Nur sie einmal neu: npm run test:web -- --last-failed --last-failed-file ${rotFile} --retries=0`);
    console.log(
      unmapped
        ? `(${failed.size} Kennungen, gleich mit npm run test:web:rot; ${unmapped === 1 ? 'ein roter Fall' : `${unmapped} rote Fälle`} aus Teil 1 ohne Kennung für einen Lauf ohne Wiederholung, gezielt: npm run test:web -- <spec> --grep "<Titel>" --project=<projekt> --repeat-each=3.)`
        : `(gleich mit npm run test:web:rot, solange kein anderer Lauf dazwischen kommt; Fälle aus Teil 1 dort einmal, auch die nur in einer Wiederholung roten.)`,
    );
  }
  process.exit(Object.values(codes).find((c) => c !== 0) ?? (stopped ? 1 : 0));
}
