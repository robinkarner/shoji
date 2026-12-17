// Test build (Auftrag runde12-tempo, Anf. 1 and 3): a static development export of the working tree for Playwright,
// `expo export -p web --dev --no-minify`. With --dev, __DEV__ stays true (seed on first start, ?seed=, React's dev
// warnings); without minifying, component names stay readable for the render counters of the specs. Metro is out of the
// test path: no bundling per request, no file watcher, no hot reload.
//
//   npm run export:test                    build if the inputs changed, else report "Testfassung aktuell"
//   node scripts/export-test.mjs --force   build anyway
//   node scripts/export-test.mjs --serve [port]   then serve it (default 8087; Playwright's webServer uses this)
//
// Where it goes: `.werkstatt/export-test/<stamp>/` (20.10.: working folders inside the repo; .werkstatt/ is ignored
// by git, Metro, tsc and ESLint), `aktuell.json` names the active folder. The server reads that pointer on every request,
// so a rebuild shows on the next page load without restarting it; older folders are removed after the switch (the shared
// server answers a file removed meanwhile with 404 instead of crashing, P15-TEMPO-B3).
// The stamp hashes exactly the inputs of the web bundle (sources, assets, configuration, installed packages) at HEAD, the
// diff against HEAD and the untracked files among them – a commit that only touches docs costs no rebuild, an untracked
// new source file does.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { metroCacheFor } from './metro-manifest.mjs';
import { assertPortFree, createStaticServer } from './serve-static.mjs';

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const BASE_DIR = join(REPO, '.werkstatt', 'export-test');
const POINTER = join(BASE_DIR, 'aktuell.json');
const LOCK = join(BASE_DIR, '.sperre');
export const TEST_PORT = 8087;
const TOOL = 'export-test';
/** Raise when the export command or the stamp rules change: every older build is then stale. */
const STAMP_VERSION = 2; // 2: --clear after a change to app.json (metro-manifest.mjs); builds of 1 may carry an old manifest
const EXPORT_ARGS = ['expo', 'export', '-p', 'web', '--dev', '--no-minify'];
/** Inputs of the web bundle, relative to the repo (scripts/patches: copies of package files metro.config.js bundles instead). */
const INPUTS = ['src', 'assets', 'public', 'drizzle', 'scripts/patches', 'app.json', 'babel.config.js', 'metro.config.js', 'tsconfig.json', 'package.json', 'package-lock.json'];
// Ports that belong to someone else (N368): Robin's checked version (8082), the dev server (8088), measuring builds.
const FOREIGN_PORT = (p) => p === 8082 || p === 8088 || (p >= 8091 && p <= 8099);

const MAX_BUFFER = 512 * 1024 * 1024;
// stderr ignored: line-ending notices ("LF will be replaced by CRLF") are no errors; a failing git still throws
const git = (args) => execFileSync('git', args, { cwd: REPO, maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'ignore'] });
const gitText = (args) => git(args).toString('utf8').trim();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Stamp of the current inputs plus the facts for stempel.json. */
export function computeStamp() {
  const h = createHash('sha256');
  h.update(`v${STAMP_VERSION}|${EXPORT_ARGS.join(' ')}\n`);
  h.update(git(['ls-tree', 'HEAD', '--', ...INPUTS])); // tree hashes cover every committed file below each input
  h.update(git(['diff', 'HEAD', '--binary', '--', ...INPUTS])); // staged and unstaged changes
  const untracked = gitText(['ls-files', '--others', '--exclude-standard', '-z', '--', ...INPUTS])
    .split('\0')
    .filter((p) => p && !p.startsWith('.werkstatt/') && !p.startsWith('.worktrees/'))
    .sort();
  for (const p of untracked) {
    h.update(`\n?${p}\n`);
    h.update(readFileSync(join(REPO, p)));
  }
  // .env files are read by Expo while bundling (EXPO_PUBLIC_*); the installed packages may differ from the lock file
  const extra = [...readdirSync(REPO).filter((n) => n.startsWith('.env')).sort(), join('node_modules', '.package-lock.json')];
  for (const f of extra) {
    if (!existsSync(join(REPO, f))) continue;
    h.update(`\n+${f}\n`);
    h.update(readFileSync(join(REPO, f)));
  }
  const stempel = h.digest('hex');
  const changed = gitText(['diff', 'HEAD', '--name-only', '--', ...INPUTS]).split('\n').filter(Boolean);
  const commit = gitText(['rev-parse', 'HEAD']);
  return {
    stempel,
    kurz: stempel.slice(0, 12),
    commit,
    zweig: gitText(['rev-parse', '--abbrev-ref', 'HEAD']),
    // which working tree built it: the global setup of Playwright refuses a server of another tree (P15-TEMPO-B2)
    baum: REPO,
    geaendert: [...changed, ...untracked.map((p) => `?? ${p}`)],
  };
}

function readPointer() {
  try {
    const p = JSON.parse(readFileSync(POINTER, 'utf8'));
    if (p.werkzeug === TOOL && existsSync(join(BASE_DIR, p.ordner, 'index.html'))) return p;
  } catch {
    // no build yet
  }
  return null;
}

/** Folder of the active test build, or null. */
export function activeDir() {
  const p = readPointer();
  return p ? join(BASE_DIR, p.ordner) : null;
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** One builder at a time (test-web.mjs and Playwright's webServer may both ask); a lock of a dead process is taken over. */
function withLock(fn) {
  mkdirSync(BASE_DIR, { recursive: true });
  const started = Date.now();
  let told = 0;
  for (;;) {
    try {
      mkdirSync(LOCK);
      writeFileSync(join(LOCK, 'pid'), String(process.pid));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let pid = NaN;
      try {
        pid = Number(readFileSync(join(LOCK, 'pid'), 'utf8'));
      } catch {
        // being written right now
      }
      if (Number.isInteger(pid) && !processAlive(pid)) {
        rmSync(LOCK, { recursive: true, force: true });
        continue;
      }
      const waited = Math.round((Date.now() - started) / 1000);
      if (waited > 15 * 60) throw new Error(`Testfassung: Sperre ${LOCK} seit 15 min belegt (Prozess ${pid}).`);
      if (waited >= told) {
        console.log(`Testfassung: warte auf einen anderen Bau (Prozess ${pid}), seit ${waited} s …`);
        told += 30;
      }
      sleep(2000);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(LOCK, { recursive: true, force: true });
  }
}

function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      sleep(250); // Windows: virus scanner or indexer briefly holds fresh files
    }
  }
}

/**
 * Builds the test build when its stamp differs from the active one. Returns { dir, built, seconds, stand }.
 * Throws when the export fails (nothing half-built becomes active).
 */
export function ensureTestExport({ force = false, log = console.log } = {}) {
  return withLock(() => {
    const stamp = computeStamp();
    const current = readPointer();
    if (!force && current && current.stempel === stamp.stempel) {
      return { dir: join(BASE_DIR, current.ordner), built: false, seconds: 0, stand: current };
    }
    const target = join(BASE_DIR, stamp.kurz);
    const building = join(BASE_DIR, `${stamp.kurz}-bau`);
    rmSync(building, { recursive: true, force: true });
    log(`Testfassung: baue ${stamp.kurz} (${stamp.commit.slice(0, 7)}, ${stamp.geaendert.length ? `${stamp.geaendert.length} geänderte Eingaben` : 'Eingaben wie HEAD'}) …`);
    const t0 = Date.now();
    const metro = metroCacheFor(REPO); // --clear once after a change to app.json (metro-manifest.mjs)
    const res = spawnSync(`npx ${EXPORT_ARGS.join(' ')}${metro.flag} --output-dir "${building}"`, { cwd: REPO, stdio: 'inherit', shell: true });
    if (res.status !== 0 || !existsSync(join(building, 'index.html'))) {
      rmSync(building, { recursive: true, force: true });
      throw new Error(`Testfassung: Export fehlgeschlagen (Code ${res.status}) – die bisherige Fassung bleibt aktiv.`);
    }
    metro.remember();
    const seconds = Math.round((Date.now() - t0) / 100) / 10;
    const datum = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 19);
    const stand = { werkzeug: TOOL, ordner: stamp.kurz, ...stamp, datum, exportSekunden: seconds, befehl: `npx ${EXPORT_ARGS.join(' ')}` };
    writeFileSync(join(building, 'stempel.json'), JSON.stringify(stand, null, 2) + '\n');
    rmSync(target, { recursive: true, force: true });
    renameRetry(building, target);
    writeFileSync(`${POINTER}.neu`, JSON.stringify(stand, null, 2) + '\n');
    renameRetry(`${POINTER}.neu`, POINTER);
    for (const name of readdirSync(BASE_DIR)) {
      if (name === stamp.kurz || name === 'aktuell.json' || name === '.sperre') continue;
      try {
        rmSync(join(BASE_DIR, name), { recursive: true, force: true });
      } catch {
        // still open somewhere; removed by the next build
      }
    }
    return { dir: target, built: true, seconds, stand };
  });
}

export function describeResult(r) {
  return r.built
    ? `Testfassung neu gebaut in ${r.seconds} s (${r.stand.ordner}, Commit ${r.stand.commit.slice(0, 7)})`
    : `Testfassung aktuell (${r.stand.ordner}, Commit ${r.stand.commit.slice(0, 7)}, gebaut ${r.stand.datum})`;
}

async function main(argv) {
  let force = false;
  let serve = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') force = true;
    else if (a === '--serve') serve = /^\d+$/.test(argv[i + 1] ?? '') ? Number(argv[++i]) : TEST_PORT;
    else {
      console.error(`Unbekannte Angabe: ${a} (erlaubt: --force, --serve [port])`);
      process.exit(1);
    }
  }
  if (serve !== null && FOREIGN_PORT(serve)) {
    console.error(`Port ${serve} abgelehnt: 8082 geprüfte Version, 8088 Dev-Server, 8091–8099 Messfassungen.`);
    process.exit(1);
  }
  if (serve !== null) {
    try {
      await assertPortFree(serve); // checked before the export: an occupied port costs no Metro run
    } catch (err) {
      console.error(`${err.message} Läuft dort schon eine Testfassung? Sie liest den neuesten Bau selbst.`);
      process.exit(1);
    }
  }
  let result;
  try {
    result = ensureTestExport({ force });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(describeResult(result));
  if (serve === null) return;
  // hmrStub: the dev export's HMR client would otherwise reload the page in a loop after a lazily loaded bundle (md4c).
  const server = createStaticServer({ rootFor: activeDir, missingText: 'Keine Testfassung gebaut (npm run export:test).', hmrStub: true });
  server.on('error', (err) => {
    console.error(String(err));
    process.exit(1);
  });
  server.listen(serve, () => console.log(`Testfassung auf http://localhost:${serve} (Prozess ${process.pid}; liest bei jedem Abruf .werkstatt/export-test/aktuell.json)`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));
