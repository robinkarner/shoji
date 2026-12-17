// Measuring port for a production export of the working tree (r12c/p15-mess, Auftrag runde12-los-c Paket 15-mess Anf. 3;
// "Messwege" in its Gemeinsame Regeln): `expo export -p web` of the current working tree – committed or not, the point is
// to measure intermediate states – then a static server with SPA fallback on a measuring port. Node built-ins only.
//
//   npm run perf:dist                      export, then serve on 8091
//   node scripts/serve-dist.mjs --port 8092   a second state for comparison
//   node scripts/serve-dist.mjs --no-export   serve the last export of that port again (no Metro run)
//   node scripts/serve-dist.mjs --mit-sw      export as a delivered version with service worker (Los 1.1-W W3; default without)
//
// Never touches Robin's checked version: no `.stable/`, no `dist/`, never port 8082 (start-web.bat, N368) – only the measuring
// ports 8091–8099 are accepted (the tools in tests/perf/tools/ treat :809x as a production export). The port is checked
// before the export, so an occupied port costs no Metro run.
// Where the export goes: `.werkstatt/perf-dist/<port>/` inside the repo – 20.10. (CLAUDE.md):
// working folders and intermediate states never outside the repo folder. `.werkstatt/` is in .gitignore and excluded from
// Metro (blockList), tsc and ESLint. The folder `.werkstatt/perf-dist/` belongs to this script alone: it replaces its own
// export of the same port and nothing else.
// Next to the files, `stand.json` names the measured state: commit, whether the working tree was clean, the changed paths
// (git status --porcelain) and when it was built; the server sends it uncached at /stand.json. r13-k4: also the version and
// the build number of app.json (`version`, `bau`), as build-stable.mjs writes them – the account menu shows them.
// Each port has its own browser data (IndexedDB per origin): a measurement on 8091 never sees Robin's data on 8082.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataFacts, stampDelivery } from './auslieferung.mjs';
import { metroCacheFor } from './metro-manifest.mjs';
import { appFacts } from './release-check.mjs';
import { assertPortFree as portFree, createStaticServer } from './serve-static.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BASE_DIR = join(REPO, '.werkstatt', 'perf-dist');
const PORT_MIN = 8091;
const PORT_MAX = 8099;
const TOOL = 'serve-dist';

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Command line: `--port N` (default 8091), `--no-export` and `--mit-sw`. */
function parseArgs(argv) {
  const out = { port: PORT_MIN, export: true, sw: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = Number(argv[++i]);
    else if (a.startsWith('--port=')) out.port = Number(a.slice('--port='.length));
    else if (a === '--no-export') out.export = false;
    else if (a === '--mit-sw') out.sw = true;
    else fail(`Unbekannte Angabe: ${a} (erlaubt: --port 8091 … 8099, --no-export, --mit-sw)`);
  }
  if (out.sw && !out.export) fail('--mit-sw gilt nur zusammen mit einem neuen Export (ohne --no-export).');
  if (!Number.isInteger(out.port) || out.port < PORT_MIN || out.port > PORT_MAX) {
    fail(`Port ${out.port} abgelehnt: nur Messports ${PORT_MIN}–${PORT_MAX} (nie 8082 = geprüfte Version, nie 8088 = Dev-Server).`);
  }
  return out;
}

/** Resolves when nothing listens on `port` (localhost), rejects with a readable message otherwise. */
function assertPortFree(port) {
  return portFree(port).catch((err) => {
    throw new Error(/belegt/.test(err.message) ? `Port ${port} ist belegt – läuft dort schon ein Mess-Server? Anderen Port wählen: --port ${port + 1}` : err.message);
  });
}

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

/** Commit and cleanliness of the working tree (untracked files count: a new source file is part of the state). */
function workingTreeState() {
  const commit = git('rev-parse', 'HEAD');
  // not trimmed at the start: the first column of a porcelain line is the index state and may be a space
  const porcelain = execFileSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }).trimEnd();
  const changed = porcelain ? porcelain.split('\n').map((l) => l.trimEnd()) : [];
  return { commit, kurz: commit.slice(0, 7), titel: git('log', '-1', '--format=%s'), zweig: git('rev-parse', '--abbrev-ref', 'HEAD'), sauber: changed.length === 0, geaendert: changed };
}

/** Rename with retries: Windows (virus scanner, indexer) briefly holds freshly written files → EPERM/EBUSY. */
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}

/** The target must lie inside .werkstatt/perf-dist – a guard against ever writing into .stable/ or dist/. */
function assertOwnFolder(dir) {
  const rel = relative(BASE_DIR, dir);
  if (!rel || rel.startsWith('..') || resolve(BASE_DIR, rel) !== dir) fail(`Interner Fehler: ${dir} liegt nicht in ${BASE_DIR}`);
}

function exportWorkingTree(port, withWorker = false) {
  const target = join(BASE_DIR, String(port));
  const building = join(BASE_DIR, `${port}-bau`);
  assertOwnFolder(target);
  assertOwnFolder(building);
  mkdirSync(BASE_DIR, { recursive: true });
  const state = workingTreeState();
  rmSync(building, { recursive: true, force: true }); // our own unfinished export of this port
  console.log(`Exportiere den Arbeitsbaum (${state.kurz}, ${state.sauber ? 'sauber' : `${state.geaendert.length} Änderungen`}) für Port ${port} …`);
  const started = Date.now();
  const metro = metroCacheFor(REPO); // --clear once after a change to app.json (metro-manifest.mjs)
  const res = spawnSync(`npx expo export -p web${metro.flag} --output-dir "${building}"`, { cwd: REPO, stdio: 'inherit', shell: true });
  if (res.status !== 0 || !existsSync(join(building, 'index.html'))) fail('Export fehlgeschlagen – nichts ausgeliefert.');
  metro.remember();
  const datum = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 19);
  const app = appFacts(readFileSync(join(REPO, 'app.json'), 'utf8'));
  const stand = { werkzeug: TOOL, port, ...state, version: app.version, ...(app.iosBuild ? { bau: app.iosBuild } : {}), datum, exportSekunden: Math.round((Date.now() - started) / 1000) };
  writeFileSync(join(building, 'stand.json'), JSON.stringify(stand, null, 2) + '\n');
  // Los 1.1-W W3: only on request a delivered version with service worker – the measurements are of the app, a worker changes the
  // loading path (every file from its cache) and the cold start; for a measurement of exactly that (scripts/auslieferung.mjs)
  if (withWorker) stampDelivery(building, stand, dataFacts(REPO));
  rmSync(target, { recursive: true, force: true }); // the previous export of this port (its server is not running: port free)
  renameRetry(building, target);
  return target;
}

/** Folder of the last export of `port`, if this script made it. */
function existingExport(port) {
  const dir = join(BASE_DIR, String(port));
  try {
    const s = JSON.parse(readFileSync(join(dir, 'stand.json'), 'utf8'));
    if (s.werkzeug === TOOL && existsSync(join(dir, 'index.html'))) return dir;
  } catch {
    // no export yet
  }
  return null;
}

function serve(root, port) {
  const stand = JSON.parse(readFileSync(join(root, 'stand.json'), 'utf8'));
  // MIME types, path guard, SPA fallback and cache headers: the shared static server (Auftrag runde12-tempo, Anf. 2)
  const server = createStaticServer({ rootFor: () => root });
  server.on('error', (err) => fail(err.code === 'EADDRINUSE' ? `Port ${port} wurde während des Exports belegt.` : String(err)));
  server.listen(port, () => {
    console.log(`Mess-Export auf http://localhost:${port} – Stand ${stand.kurz} (${stand.sauber ? 'Arbeitsbaum sauber' : `Arbeitsbaum mit ${stand.geaendert.length} Änderungen`}, gebaut ${stand.datum}); Prozess ${process.pid}. Beenden: Strg+C.`);
  });
}

const args = parseArgs(process.argv.slice(2));
try {
  await assertPortFree(args.port);
} catch (err) {
  fail(err.message);
}
const root = args.export ? exportWorkingTree(args.port, args.sw) : existingExport(args.port);
if (!root) fail(`Kein Export für Port ${args.port} vorhanden – ohne --no-export starten.`);
serve(root, args.port);
