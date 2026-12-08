// Free memory and parallel test runs (Auftrag runde12-tempo, Anf. 4; CLAUDE.md "Grenzen und Zeitbudgets"). Computed once
// at the start of a test command and handed to Playwright as PW_WORKERS – playwright.config.ts is loaded again in every
// worker process, so it only reads the environment and never measures or waits itself.
//
// Formula: min(cores / 2, (free − reserve − extra reserve) / demand per run, ⌊cores × (1 − load) / 1.4⌋, MEASURED_MAX), at
// least 1; in the CI all cores, a smaller reserve (CI_RESERVE_GB) and no load bound. The load bound (M2, r14-pr2) only lowers
// the count; a big run waits from 85 % load for at most 5 min (waitForLoad). The extra reserve is half the private memory of every big foreign process
// (more than 3 GB, not node, chrome or claude), on Windows outside the CI only (measureForeignReserve; DAZ Studio,
// 2026-11-06); while such a process runs, Playwright starts at most FOREIGN_MAX_RUNS. „Free“ of the formulas (waitForFloor,
// Jest, Vitest) is the smaller of free physical and free commit memory (freeMemoryBytes, Paket r13-t3 Anf. 8): since
// 2026-11-07 a 16 GB page file lifts the commit limit to 47.8 GB (Robin N137/N139), so free commit alone would count
// memory that only paging provides. freeCommitBytes stays the crash wall: below 2 GB free commit Metro and tsc die with
// code 134 (L-25; scripts/karte/speicher.mjs).

import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { availableParallelism, cpus, freemem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GB = 1024 ** 3;
/** Kept free for Robin's programs and the run's own peak (CLAUDE.md: never below 3 GB, plus 1 GB margin). */
export const RESERVE_GB = 4;
/** Below this, nothing heavy starts (CLAUDE.md "Speicher"). */
export const FLOOR_GB = 3;
/**
 * Commit memory one Playwright run (a Chrome with the seeded test build) adds at its peak. Calibration of r12c2/p15-tempo
 * (Anf. 5, 2026-10-22; 64 cases of board, r12-p08 and round11-kalender, project desktop, sampled every 2 s): peak of the used
 * commit 2.45 / 4.49 / 5.78 GB at 2 / 4 / 6 runs – a line of 0.83 GB per run plus 0.9 GB for Playwright and the server. The
 * whole suite needs more (heavier specs: the 8-column seed, a second Chrome in r12-p11): 7.83 GB at 6 runs (lowest free 3.14 GB
 * from 10.97) and 7.18 GB at 5 runs – (peak − 0.9) / runs = 1.16 and 1.26 GB. With 1.3 GB the formula keeps at least 3.1 GB
 * free at any number of runs (the reserve of 4 GB covers the fixed 0.9 GB and the floor). 8 runs were not measured: too close
 * to the floor at 11 GB free.
 */
export const DEMAND_PER_RUN_GB = 1.3;
/**
 * Against Metro (dev server 8082) one bundler serves every run. Measured in r12c2/p15-tempo (anlauf, 94 cases): 4 runs all
 * green and 21 % faster than 2 (146 s instead of 185 s), but the median case 5.7 s instead of 3.3 s – Metro is the bottleneck,
 * more runs bring little. Before: at most 2 (Leitung, 2026-10-09, never measured).
 */
export const DEV_SERVER_MAX = 4;
/**
 * Highest number of parallel runs measured (r12c2/p15-tempo, Anf. 5: 2, 4, 6; 8 was skipped – at 11 GB free too close to the
 * floor). The formula alone would allow up to 10 from about 17 GB free, unmeasured under load and for wobbling cases; until 8
 * are measured at 15 GB free or more, no run starts more than this (P15-TEMPO-B9).
 */
export const MEASURED_MAX = 6;
/**
 * The CI runner (CI=true): nothing else runs there – no reserve for Robin's programs, only the fixed share of Playwright and the
 * test server (0.9 GB, calibration above) – and all cores serve the runs (P15-TEMPO-B8; the runner has 2–4 vCPUs).
 */
export const CI_RESERVE_GB = 1;

/**
 * Free commit memory in bytes (Windows: Win32_OperatingSystem.FreeVirtualMemory; elsewhere os.freemem) – the crash wall
 * (L-25), not the free memory of the formulas (freeMemoryBytes).
 */
export function freeCommitBytes() {
  if (process.platform === 'win32') {
    try {
      const kb = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'], {
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
      }).trim();
      const n = Number(kb);
      if (Number.isFinite(n) && n > 0) return n * 1024;
    } catch {
      // fall through to os.freemem
    }
  }
  return freemem();
}

/**
 * Pure: the free memory the formulas count – the smaller of free physical and free commit memory, in bytes. A value that is
 * not a positive number is left out; null when both are.
 *
 * @param {{ physicalBytes?: number | null, commitBytes?: number | null }} free
 */
export function formulaFreeBytes({ physicalBytes, commitBytes }) {
  const valid = [physicalBytes, commitBytes].filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  return valid.length ? Math.min(...valid) : null;
}

/** „<FreePhysicalMemory> <FreeVirtualMemory>“ in KB (one line of the query) → { physicalBytes, commitBytes } (null if not a number). */
export function parseFreeMemory(text) {
  const [phys, commit] = String(text).trim().split(/\s+/).map((s) => (/^\d+$/.test(s) ? Number(s) * 1024 : null));
  return { physicalBytes: phys ?? null, commitBytes: commit ?? null };
}

function queryFreeMemory() {
  const cmd = '$o = Get-CimInstance Win32_OperatingSystem; "$($o.FreePhysicalMemory) $($o.FreeVirtualMemory)"';
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
}

/**
 * Free memory of the formulas in bytes: on Windows the smaller of FreePhysicalMemory and FreeVirtualMemory of
 * Win32_OperatingSystem (one PowerShell call); elsewhere, or when the query fails, os.freemem. `query` is for tests.
 *
 * @param {{ platform?: string, query?: () => string }} [options]
 */
export function freeMemoryBytes({ platform = process.platform, query = queryFreeMemory } = {}) {
  if (platform === 'win32') {
    try {
      const n = formulaFreeBytes(parseFreeMemory(query()));
      if (n != null) return n;
    } catch {
      // fall through to os.freemem
    }
  }
  return freemem();
}

export const toGB = (bytes) => Math.round((bytes / GB) * 10) / 10;
const de = (n) => n.toLocaleString('de-AT');

// ------------------------------------------------------------------------------------------------ big foreign processes
// Lesson of 2026-11-06 (docs/nachweise/runde13/los-h/NACHARBEIT-abnahme.md): the whole suite started at 17.6 GB free with 6
// runs; DAZ Studio (a foreign program) then grew from 8.6 to 13 GB, the commit ran full twice and DAZ crashed. The free memory
// at the start does not see what a big foreign program will still take, so on Windows outside the CI half of the private
// memory of every big foreign process is kept free on top of the reserve, and Playwright starts at most FOREIGN_MAX_RUNS.

/** A foreign process counts as big above this private memory (DAZ Studio had 8.6 GB at the start; browsers and editors stay below). */
export const FOREIGN_MIN_GB = 3;
/** Share of a big foreign process's private memory kept free on top of the reserve: DAZ Studio grew by about 50 % (8.6 → 13 GB). */
export const FOREIGN_SHARE = 0.5;
/** Process names that are part of a run or of the session (Playwright, test server, Metro, test browsers, Claude): never foreign. */
export const OWN_PROCESSES = ['node', 'chrome', 'claude'];
/**
 * Most parallel Playwright runs while a big foreign process runs (Leitung, 2026-11-06; 3 → 4 after Robin N234: „performance
 * sinnvoll ausnützen“). On 2026-11-06 6 runs ran beside DAZ Studio (8.6 → 13 GB), the commit ran full twice and DAZ crashed;
 * the extra reserve alone would still start 6 there ((17.6 − 4 − 4.3) / 1.3 = 7, capped at MEASURED_MAX). 4 instead of 3 adds
 * one run (1.3 GB) and still stays two below the 6 of that crash; the reserve, the extra reserve and the memory formula keep
 * applying, so with less free memory fewer runs start (9.5 GB free beside DAZ: 1).
 */
export const FOREIGN_MAX_RUNS = 4;
/** Upper limit of the process query: measured 0.19–0.22 s (2026-11-06); past this the start goes on without the extra reserve. */
export const FOREIGN_QUERY_TIMEOUT_MS = 3000;
/** @typedef {{ name: string, pid: number, bytes: number }} ProcessInfo */
/** @typedef {{ reserveGB: number, big: { name: string, pid: number, privateGB: number }[], note: string | null }} ForeignReserve */

/** No extra reserve (not Windows, CI, query failed, or no big foreign process). @type {ForeignReserve} */
const NO_FOREIGN = Object.freeze({ reserveGB: 0, big: [], note: null });

/**
 * Pure part: the extra reserve for the given processes ({ name, pid, bytes } with the private memory in bytes). Big = more
 * than `minGB` and neither one of `own` (name without „.exe“, any case) nor `ownPid`. Returns { reserveGB (rounded up to
 * 0.1 GB), big: [{ name, pid, privateGB }] (largest first) }.
 *
 * @param {ProcessInfo[]} processes
 * @param {{ minGB?: number, share?: number, own?: string[], ownPid?: number | null }} [options]
 */
export function foreignReserve(processes, { minGB = FOREIGN_MIN_GB, share = FOREIGN_SHARE, own = OWN_PROCESSES, ownPid = null } = {}) {
  const isOwn = (p) => own.includes(String(p.name).toLowerCase().replace(/\.exe$/, '')) || (ownPid != null && p.pid === ownPid);
  const big = processes.filter((p) => Number.isFinite(p.bytes) && p.bytes > minGB * GB && !isOwn(p)).sort((a, b) => b.bytes - a.bytes);
  // rounded up to 0.1 GB; the small epsilon keeps float noise (8.6 GB × 0.5 = 4.3000000001) from adding 0.1
  const reserveGB = Math.max(0, Math.ceil(((big.reduce((sum, p) => sum + p.bytes, 0) * share) / GB) * 10 - 1e-9)) / 10;
  return { reserveGB, big: big.map((p) => ({ name: String(p.name), pid: p.pid, privateGB: toGB(p.bytes) })) };
}

/**
 * Lines „<name>\t<pid>\t<private bytes>“ of the process query → [{ name, pid, bytes }]; other lines are skipped.
 *
 * @param {string} text
 * @returns {ProcessInfo[]}
 */
export function parseProcessLines(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => /^(.+)\t(\d+)\t(\d+)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => ({ name: m[1], pid: Number(m[2]), bytes: Number(m[3]) }));
}

function queryProcesses(minGB) {
  const cmd = `Get-Process | Where-Object { $_.PrivateMemorySize64 -gt ${Math.round(minGB * GB)} } | ForEach-Object { $_.ProcessName + [char]9 + $_.Id + [char]9 + $_.PrivateMemorySize64 }`;
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: FOREIGN_QUERY_TIMEOUT_MS, windowsHide: true });
}

/**
 * The extra reserve for big foreign processes, measured now: { reserveGB, big, note } – `note` names reserve and processes for
 * the start line, or says the query failed (then no extra reserve). Only on Windows and outside the CI; `query` is for tests.
 *
 * @param {{ platform?: string, ci?: boolean, query?: (minGB: number) => string }} [options]
 * @returns {ForeignReserve}
 */
export function measureForeignReserve({ platform = process.platform, ci = process.env.CI === 'true', query = queryProcesses } = {}) {
  if (platform !== 'win32' || ci) return NO_FOREIGN;
  let processes;
  try {
    processes = parseProcessLines(query(FOREIGN_MIN_GB));
  } catch (err) {
    const why = err && err.code === 'ETIMEDOUT' ? `über ${FOREIGN_QUERY_TIMEOUT_MS / 1000} s` : String((err && err.message) || err).split(/\r?\n/)[0].slice(0, 120);
    return { reserveGB: 0, big: [], note: `keine Zusatzreserve für fremde Programme: Abfrage der Prozesse gescheitert (${why})` };
  }
  const { reserveGB, big } = foreignReserve(processes, { ownPid: process.pid });
  if (!big.length) return NO_FOREIGN;
  return { reserveGB, big, note: `Zusatzreserve ${de(reserveGB)} GB für ${big.map((p) => `${p.name} (${de(p.privateGB)} GB privat)`).join(', ')}` };
}

// ------------------------------------------------------------------------------------------------ CPU load (M2, r14-pr2)
// Robin N225 (2026-11-18): „Generell erwarte ich ja schon, dass du einfach die Ressourcen, die gerade zur Verfügung stehen,
// nutzt“; N227: „abhängig ist es von system und deinem plan“. Plan M2 (.werkstatt/r16/ressourcen/VORSCHLAG.md; Auftrag
// runde14-1.1-marke-1 Paket PR2 Anf. 1): one more bound ⌊cores × (1 − load) / 1.4⌋ with the cores measured – it can only lower
// the count (at load 0 it is ⌊cores / 1.4⌋ ≥ ⌊cores / 2⌋); a big run waits from 85 % load, at most 5 min, then goes on with fewer
// runs; a targeted run never waits; the CI and a fixed PW_WORKERS are untouched.

/** Cores one Playwright run keeps busy in the load bound (plan M2: at 6 runs the CPU stood at 53 % of 20 cores, about 1.8 – 1.4 keeps room). */
export const CORES_PER_RUN = 1.4;
/** From this load (% of the whole PC) a big run waits (the same limit as the check's wait, scripts/ruhig.mjs GRENZE_PROZENT). */
export const LOAD_WAIT_PERCENT = 85;
/** From this load a probe of 1 s is taken twice more and the three are averaged (a single burst does not decide alone). */
export const LOAD_MORE_PROBES_PERCENT = 70;
/** Length of one probe of the whole PC over os.cpus(). */
export const LOAD_PROBE_MS = 1000;
/** While a big run waits, a probe every 30 s, each with a line (sign of life). */
export const LOAD_WAIT_STEP_MS = 30_000;
/** Most waiting per call: below the hang limit of 15 min (CLAUDE.md „Überwachung“) with the run's own time. */
export const LOAD_WAIT_MAX_MS = 5 * 60_000;

/**
 * Pure (R14-PR2-B1): what is left of one call's wait for the load after `waitedMs` – the 5 min hold per call of scripts/test-web.mjs,
 * not per part (a closing run of three parts waited 298 + 99 s before). 0: no more waiting, only fewer runs.
 */
export function loadWaitLeft(waitedMs, maxMs = LOAD_WAIT_MAX_MS) {
  return Math.max(0, maxMs - Math.max(0, waitedMs));
}
/** The load writer (scripts/messung/last.mjs) counts when its last line is this fresh … */
export const WRITER_FRESH_MS = 30_000;
/** … and then its foreign CPU over this window counts (plan M2: the mean of the last 3–5 min). */
export const WRITER_WINDOW_MS = 3 * 60_000;
/** Where the load writer writes during a Los (scripts/messung/lastfaktor.cjs leseLast reads the same folder). */
export const WRITER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '.werkstatt', 'last');
/** The modes of scripts/test-web.mjs whose big runs wait for the load (a targeted run never waits). */
export const LOAD_WAIT_MODES = Object.freeze(['alle', 'abschluss', 'betroffen']);

/** Pure: the load bound ⌊cores × (1 − load) / CORES_PER_RUN⌋, at least 0 (the formula keeps at least one run). */
export function loadBound(cores, percent) {
  const share = 1 - Math.min(100, Math.max(0, percent)) / 100;
  // the small epsilon keeps float noise (20 × 0.15 / 1.4) from losing a whole run
  return Math.max(0, Math.floor((cores * share) / CORES_PER_RUN + 1e-9));
}

/**
 * Pure: whether a run waits for the load before it starts – only a big run (more cases than twice its runs) of a waiting mode
 * (LOAD_WAIT_MODES), from LOAD_WAIT_PERCENT on, never in the CI.
 *
 * @param {{ mode: string, cases: number, workers: number, percent: number | null | undefined, ci?: boolean }} s
 */
export function mustWaitForLoad({ mode, cases, workers, percent, ci = false }) {
  return !ci && LOAD_WAIT_MODES.includes(mode) && cases > 2 * workers && percent != null && percent >= LOAD_WAIT_PERCENT;
}

/**
 * Pure: the load from the writer's lines ({ t, cpuFremd }) – the mean foreign CPU of the last WRITER_WINDOW_MS when the last line
 * is at most WRITER_FRESH_MS old at `nowMs`; else null (then a probe counts). Foreign: the writer leaves out this repo's own
 * processes, so an own run of a minute ago does not lower the next one.
 *
 * @param {{ t?: string, cpuFremd?: number }[]} lines
 */
export function loadFromWriter(lines, nowMs) {
  const rows = lines.map((l) => ({ tMs: Date.parse(l?.t ?? ''), cpu: l?.cpuFremd })).filter((r) => Number.isFinite(r.tMs) && Number.isFinite(r.cpu));
  if (!rows.length) return null;
  const last = Math.max(...rows.map((r) => r.tMs));
  if (nowMs - last > WRITER_FRESH_MS || last - nowMs > WRITER_FRESH_MS) return null;
  const window = rows.filter((r) => r.tMs >= last - WRITER_WINDOW_MS);
  const percent = window.reduce((s, r) => s + r.cpu, 0) / window.length;
  return { percent: Math.round(percent), source: `Lastschreiber, Mittel ${Math.round(WRITER_WINDOW_MS / 60_000)} min` };
}

/** The writer's newest file under `dir` (not the reference runs) when it changed within WRITER_FRESH_MS; its last lines. */
function writerLines(dir, nowMs) {
  let newest = null;
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl') || f === 'referenz.jsonl') continue;
      const st = statSync(join(dir, f));
      if (!newest || st.mtimeMs > newest.mtimeMs) newest = { file: join(dir, f), mtimeMs: st.mtimeMs, size: st.size };
    }
  } catch {
    return [];
  }
  if (!newest || nowMs - newest.mtimeMs > WRITER_FRESH_MS) return [];
  // the tail is enough: a line is about 1 KB, the window about 6 lines (30 s beat)
  const bytes = Math.min(newest.size, 64 * 1024);
  const buf = Buffer.alloc(bytes);
  const fd = openSync(newest.file, 'r');
  try {
    readSync(fd, buf, 0, bytes, newest.size - bytes);
  } finally {
    closeSync(fd);
  }
  return buf
    .toString('utf8')
    .split(/\r?\n/)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return []; // the first line of the tail is cut
      }
    });
}

/** CPU of the whole PC in % over `ms` (scripts/messung/last.mjs gesamtCpu; loaded late: last.mjs imports this file). */
async function probeCpu(ms) {
  const { gesamtCpu } = await import('./messung/last.mjs');
  const before = cpus();
  await new Promise((r) => setTimeout(r, ms));
  return gesamtCpu(before, cpus());
}

/**
 * The load of the PC now: the writer's mean when it runs (`writer`, default on), else a probe of 1 s, from 70 % two more and their
 * mean. → { percent, source }. `probe` and `lines` are for tests.
 *
 * @param {{ writer?: boolean, nowMs?: number, probe?: (ms: number) => Promise<number>, lines?: (nowMs: number) => object[] }} [options]
 */
export async function measureLoad({ writer = true, nowMs = Date.now(), probe = probeCpu, lines = (now) => writerLines(WRITER_DIR, now) } = {}) {
  if (writer) {
    const w = loadFromWriter(lines(nowMs), nowMs);
    if (w) return w;
  }
  const first = await probe(LOAD_PROBE_MS);
  if (first < LOAD_MORE_PROBES_PERCENT) return { percent: Math.round(first), source: 'Probe 1 s' };
  const more = [first, await probe(LOAD_PROBE_MS), await probe(LOAD_PROBE_MS)];
  return { percent: Math.round(more.reduce((s, x) => s + x, 0) / more.length), source: 'Probe 3 × 1 s' };
}

/**
 * Waits while the load stands at LOAD_WAIT_PERCENT or above: a probe every LOAD_WAIT_STEP_MS (the writer's mean lags minutes
 * behind the end of a load, so only probes here), a line per probe, at most LOAD_WAIT_MAX_MS; then it goes on whatever the load.
 * `load` is the reading that made the caller wait. → { load (the last reading), waitedMs, ended: 'ruhig' | 'Grenze' }
 *
 * @param {{ load: { percent: number, source: string }, measure?: () => Promise<{ percent: number, source: string }>,
 *   sleep?: (ms: number) => Promise<unknown>, now?: () => number, log?: (line: string) => unknown, maxMs?: number, stepMs?: number,
 *   what?: string }} s
 */
export async function waitForLoad({ load, measure = () => measureLoad({ writer: false }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = console.log, maxMs = LOAD_WAIT_MAX_MS, stepMs = LOAD_WAIT_STEP_MS, what = 'großer Lauf' }) {
  const start = now();
  let current = load;
  for (;;) {
    const waited = now() - start;
    if (current.percent < LOAD_WAIT_PERCENT) {
      if (waited > 0) log(`Last ${current.percent} % (${current.source}) – unter ${LOAD_WAIT_PERCENT} %, weiter nach ${Math.round(waited / 1000)} s`);
      return { load: current, waitedMs: waited, ended: 'ruhig' };
    }
    // R14-PR2-B1: a call's rest of its budget may be less than a minute
    const most = maxMs % 60_000 === 0 ? `${maxMs / 60_000} min` : `${Math.round(maxMs / 1000)} s`;
    if (waited >= maxMs) {
      log(`Last ${current.percent} % (${current.source}) – Wartegrenze ${most} erreicht, weiter mit weniger Läufen`);
      return { load: current, waitedMs: waited, ended: 'Grenze' };
    }
    const nap = Math.min(stepMs, maxMs - waited);
    log(`Last ${current.percent} % (${current.source}) ab ${LOAD_WAIT_PERCENT} % – ${what}: warte ${Math.round(nap / 1000)} s (gewartet ${Math.round(waited / 1000)} s, höchstens ${most})`);
    await sleep(nap);
    current = await measure();
  }
}

/**
 * Pure (L-75, plan M2): whether `cases` with `workers` runs surely exceed `limitMs` – already without the reserve of the overall
 * limit (cases × seconds per case ÷ runs). A suite part like that does not start (scripts/test-web.mjs).
 */
export function surelyOverLimit({ cases, workers, caseSeconds, limitMs }) {
  return workers > 0 && (cases * caseSeconds * 1000) / workers > limitMs;
}

/** The two bounds of every worker count: half the cores (all in the CI) and what the free memory above the reserve holds. */
function bounds({ freeGB, cores, demandGB, ci, extraGB = 0 }) {
  const byCores = Math.max(1, ci ? cores : Math.floor(cores / 2));
  const reserve = ci ? CI_RESERVE_GB : RESERVE_GB;
  const byMemory = Math.max(0, Math.floor((freeGB - reserve - extraGB) / demandGB));
  return { byCores, reserve, byMemory };
}

/** „(frei − reserve[ − extra]) / demand = n“ and the note of the extra reserve, for the start line. */
function memoryTerm({ free, reserve, foreign, demandGB, byMemory }) {
  return `(${de(free)} − ${reserve}${foreign.reserveGB ? ` − ${de(foreign.reserveGB)}` : ''}) / ${de(demandGB)} = ${byMemory}`;
}
const foreignNote = (foreign) => (foreign.note ? `; ${foreign.note}` : '');

/**
 * Number of parallel runs for the given free memory. Returns { workers, reason } – the reason is printed at the start.
 * `target` is 'test' (static test build) or 'dev' (Metro). `foreign` is the extra reserve of measureForeignReserve (the start
 * script measures it; without it none); while it names a big foreign process, at most FOREIGN_MAX_RUNS. `load` (measureLoad;
 * r14-pr2, M2) adds the bound ⌊cores × (1 − load) / 1.4⌋ – never in the CI, without it the count is as before.
 *
 * @param {{ freeGB: number, cores?: number, demandGB?: number, target?: string, ci?: boolean, foreign?: ForeignReserve,
 *   load?: { percent: number, source: string } | null }} options
 */
export function workersFor({ freeGB, cores = availableParallelism(), demandGB = DEMAND_PER_RUN_GB, target = 'test', ci = process.env.CI === 'true', foreign = NO_FOREIGN, load = null }) {
  const { byCores, reserve, byMemory } = bounds({ freeGB, cores, demandGB, ci, extraGB: foreign.reserveGB });
  const foreignCap = foreign.big.length ? FOREIGN_MAX_RUNS : Infinity;
  const withLoad = load && !ci && Number.isFinite(load.percent);
  const byLoad = withLoad ? loadBound(cores, load.percent) : Infinity;
  let workers = Math.max(1, Math.min(byCores, byMemory, byLoad, MEASURED_MAX, foreignCap));
  const capTerm = foreign.big.length ? `, neben großen fremden Programmen höchstens ${FOREIGN_MAX_RUNS}` : '';
  const loadTerm = withLoad ? `, Last ${load.percent} % (${load.source}): ${cores} × ${de(Math.round((1 - Math.min(100, Math.max(0, load.percent)) / 100) * 100) / 100)} / ${de(CORES_PER_RUN)} = ${byLoad}` : '';
  let reason = `frei ${de(freeGB)} GB, ${cores} Kerne${ci ? ' (CI: alle Kerne, Reserve ' + reserve + ' GB)' : ''}: min(${byCores}, ${memoryTerm({ free: freeGB, reserve, foreign, demandGB, byMemory })}${loadTerm}, gemessen höchstens ${MEASURED_MAX}${capTerm})${foreignNote(foreign)}`;
  if (target === 'dev' && workers > DEV_SERVER_MAX) {
    workers = DEV_SERVER_MAX;
    reason += `, gegen den Dev-Server höchstens ${DEV_SERVER_MAX}`;
  }
  return { workers, reason };
}

/**
 * Commit memory one Jest worker (jest-expo, tests/components) counts for in the formula (BLD-6, L-64). Measured 2026-10-24
 * (`.werkstatt/leitung/nachtraege-fs/jest-speicher.cjs`, whole Jest suite, 210 cases, used commit sampled every 0.4 s, 14 GB
 * free): peak above the start 1.98 / 2.61 / 3.18 / 3.68 / 4.22 / 6.21 GB at 2 / 4 / 6 / 8 / 10 / 19 workers – about 1.4 GB for
 * the parent and 0.27 GB per worker. Jest's default (cores − 1 = 19 here) takes 6.2 GB: at about 5 GB free its workers died
 * (L-64). 0.5 GB per worker against the reserve of 4 GB keeps the floor of 3 GB free from 5 GB free on (2 workers: 2.0 GB) and
 * covers the fixed share. Time: 6–10 workers 9.7–11.1 s, 19 workers 18.5 s, 2 workers 17.9 s – more than half the cores
 * brings nothing.
 */
export const JEST_DEMAND_PER_WORKER_GB = 0.5;
/**
 * Commit memory one Vitest worker (tests/unit, node pool) counts for in the formula. Assumption of the Leitung (2026-10-30,
 * not measured yet): without a limit Vitest started a worker per core and the free commit fell by about 3 GB within a minute
 * (lowest 0.4 GB free during `npm run check` on 2026-10-30) – 0.15 to 0.3 GB per worker; 0.3 GB keeps the margin. To be
 * measured like JEST_DEMAND_PER_WORKER_GB.
 */
export const VITEST_DEMAND_PER_WORKER_GB = 0.3;

/**
 * Workers of a unit-test runner (Jest, Vitest) for the free memory: the bounds with `demandGB` per worker. Without `freeGB`
 * it measures the free memory (`free`, default freeMemoryBytes) and the extra reserve for big foreign processes itself;
 * with `freeGB` (tests) only `foreign` counts, none by default. A number ≥ 1 in `override` (JEST_WORKERS, VITEST_WORKERS)
 * wins. Returns { workers, reason }.
 */
function unitWorkers({ freeGB, cores, ci, override, overrideName, demandGB, foreign, free: measure = freeMemoryBytes }) {
  const fixed = Number(override);
  if (override !== undefined && override !== '' && Number.isInteger(fixed) && fixed >= 1) return { workers: fixed, reason: `${overrideName}=${fixed}` };
  const free = freeGB ?? toGB(measure());
  const extra = foreign ?? (freeGB == null ? measureForeignReserve({ ci }) : NO_FOREIGN);
  const { byCores, reserve, byMemory } = bounds({ freeGB: free, cores, demandGB, ci, extraGB: extra.reserveGB });
  const workers = Math.max(1, Math.min(byCores, byMemory));
  return {
    workers,
    reason: `frei ${de(free)} GB, ${cores} Kerne${ci ? ' (CI: alle Kerne, Reserve ' + reserve + ' GB)' : ''}: min(${byCores}, ${memoryTerm({ free, reserve, foreign: extra, demandGB, byMemory })})${foreignNote(extra)}`,
  };
}

/**
 * Jest workers for `npm run check` / `npm run test:components` (jest.config.js): min(cores / 2, (free − 4 GB − extra reserve
 * for big foreign processes) / 0.5 GB), at least 1; in the CI all cores and the CI reserve. JEST_WORKERS (a number ≥ 1)
 * overrides – as PW_WORKERS for Playwright. Returns { workers, reason }.
 *
 * @param {{ freeGB?: number, cores?: number, ci?: boolean, override?: string, foreign?: ForeignReserve, free?: () => number }} [options]
 */
export function jestWorkers({ freeGB, cores = availableParallelism(), ci = process.env.CI === 'true', override = process.env.JEST_WORKERS, foreign, free } = {}) {
  return unitWorkers({ freeGB, cores, ci, override, overrideName: 'JEST_WORKERS', demandGB: JEST_DEMAND_PER_WORKER_GB, foreign, free });
}

/**
 * Vitest workers for the free memory: the same bounds as Jest with VITEST_DEMAND_PER_WORKER_GB; VITEST_WORKERS overrides it.
 *
 * @param {{ freeGB?: number, cores?: number, ci?: boolean, override?: string, foreign?: ForeignReserve, free?: () => number }} [options]
 */
export function vitestWorkers({ freeGB, cores = availableParallelism(), ci = process.env.CI === 'true', override = process.env.VITEST_WORKERS, foreign, free } = {}) {
  return unitWorkers({ freeGB, cores, ci, override, overrideName: 'VITEST_WORKERS', demandGB: VITEST_DEMAND_PER_WORKER_GB, foreign, free });
}

/**
 * Waits up to `maxMinutes` while less than FLOOR_GB is free (the smaller of physical and commit, `free`; re-checking every
 * 30 s), then returns the last reading in GB – scripts/test-web.mjs computes the parallel runs from it; the caller continues
 * with one run below the floor.
 */
export function waitForFloor({ maxMinutes = 10, log = console.log, free: measure = freeMemoryBytes } = {}) {
  let free = toGB(measure());
  const started = Date.now();
  while (free < FLOOR_GB && Date.now() - started < maxMinutes * 60_000) {
    log(`Nur ${free.toLocaleString('de-AT')} GB Speicher frei (das Kleinere aus physisch und Commit, unter ${FLOOR_GB} GB) – warte (höchstens ${maxMinutes} min, seit ${Math.round((Date.now() - started) / 60_000)} min) …`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30_000);
    free = toGB(measure());
  }
  return free;
}
