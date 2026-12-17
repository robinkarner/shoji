// Builds the checked web version for start-web.bat (port 8082 since N368): a static export of the current commit into its own folder
// .stable/web-<commit> plus a pointer file .stable/aktuell.json that names the folder. Run only once the state is accepted
// and committed:
//
//   npm run stable
//
// A working tree with uncommitted changes is refused – the checked version must match exactly one commit.
// Nothing is ever renamed or overwritten: Windows locks folders a running start-web.bat reads from (EPERM, 2026-10-19).
// The server reads the pointer on every page request, so a running start-web.bat shows the new version on reload.
// Old version folders are removed best-effort; a locked one simply stays until the next run.
// r13-k4 (Auftrag runde13-kleinpaket Paket K4, N098: the checked web version is a delivery like iOS): stand.json also
// names the version and the build number of app.json (`version`, `bau`; the account menu shows them), and the release check for
// the web way runs first – red only warns, it never blocks (docs/anleitungen/RELEASE.md).
// Los 1.1-W W3: the export is stamped as a delivered version (scripts/auslieferung.mjs) – with a service worker, so an open tab
// shows „Neue Version da · Jetzt laden“ instead of switching on F5; a new tab or a start after closing all of them loads it.
// Los 1.1-W W4: `buildStable({ pointer: false })` is the same build for `npm run pi:ausliefern` (scripts/pi-ausliefern.mjs): it
// never touches the pointer (Robin's version on 8082 stays as it is) nor the folder the pointer names, and it reuses a finished
// folder of the same commit (stand.json with that commit, clean, with data stage) instead of building again.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { dataFacts, stampDelivery } from './auslieferung.mjs';
import { metroCacheFor } from './metro-manifest.mjs';
import { appFacts, reportText, runReleaseCheck } from './release-check.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const STABLE_DIR = join(REPO, '.stable');

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

/** Uncommitted changes of tracked files (empty when clean). */
export function dirtyState() {
  return git('status', '--porcelain', '--untracked-files=no');
}

/** The folder the pointer names (the version start-web.bat serves), or null. `stableDir` only for tests. */
export function pointerFolder(stableDir = STABLE_DIR) {
  try {
    const name = JSON.parse(readFileSync(join(stableDir, 'aktuell.json'), 'utf8')).ordner;
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}

/** A finished build of `commit` in `dir`: index.html, sw.js and a stand.json naming that commit, clean, with a data stage. */
export function finishedBuild(dir, commit) {
  try {
    const stand = JSON.parse(readFileSync(join(dir, 'stand.json'), 'utf8'));
    const ok = stand.commit === commit && stand.sauber === true && Number.isInteger(stand.datenstufe) && existsSync(join(dir, 'index.html')) && existsSync(join(dir, 'sw.js'));
    return ok ? stand : null;
  } catch {
    return null;
  }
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

/** The export of the web app into `dir` (minutes); its exit status. */
function exportWeb(dir, flag) {
  return spawnSync(`npx expo export -p web${flag} --output-dir "${dir}"`, { cwd: REPO, stdio: 'inherit', shell: true }).status;
}

/**
 * Builds the checked version of HEAD into .stable/web-<short>. `pointer: true` (npm run stable) switches .stable/aktuell.json to it
 * and removes the other version folders (best effort); `pointer: false` (the Pi) leaves the pointer and its folder alone and
 * reuses a finished folder of HEAD. `allowDirty` builds a tree with uncommitted changes (npm run stable -- --trotzdem only).
 * `stableDir` and `exportWeb` only for tests. Throws an Error with a German message (nothing changed then); returns { folder, dir,
 * commit, short, titel, stand, reused }.
 */
export function buildStable({ pointer = true, allowDirty = false, log = console.log, warn = console.warn, stableDir = STABLE_DIR, exportWeb: run = exportWeb } = {}) {
  const dirty = dirtyState();
  if (dirty && !allowDirty) throw new Error('Der Arbeitsbaum hat nicht committete Änderungen – erst committen (oder bewusst: npm run stable -- --trotzdem).');
  const commit = git('rev-parse', 'HEAD');
  const short = commit.slice(0, 7);
  const folder = `web-${short}`;
  const target = join(stableDir, folder);
  if (!pointer && !dirty) {
    const stand = finishedBuild(target, commit);
    if (stand) {
      log(`Geprüfte Version ${short} ist schon gebaut (.stable/${folder}) – wird wiederverwendet.`);
      return { folder, dir: target, commit, short, titel: stand.titel, stand, reused: true };
    }
  }
  // Without the pointer switch the folder the pointer names is never replaced: refused before the export, not after its minutes
  // (R14-W4-B6); checked once more before the rename below.
  const unclean = () => !pointer && pointerFolder(stableDir) === folder && existsSync(target);
  const uncleanText = `.stable/${folder} ist die Version von start-web.bat, aber nicht sauber gebaut – bitte zuerst npm run stable.`;
  if (unclean()) throw new Error(uncleanText);
  // Release check for the web way (RELEASE.md): a warning, the build goes on
  try {
    const check = runReleaseCheck({ release: true, way: 'Web' });
    if (!check.ok) warn(`Warnung: ${reportText(check, { release: true, way: 'Web' }).replace(/\n/g, '\n  ')}\n  (npm run stable baut trotzdem; Ablauf: docs/anleitungen/RELEASE.md)`);
  } catch (err) {
    warn(`Warnung: release:check lief nicht (${err.message}).`);
  }
  const app = appFacts(readFileSync(join(REPO, 'app.json'), 'utf8'));
  const titel = git('log', '-1', '--format=%s');
  const datum = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 16);
  const building = join(stableDir, `${folder}-bau`);

  rmSync(building, { recursive: true, force: true });
  log(`Baue geprüfte Version aus ${short} …`);
  const metro = metroCacheFor(REPO); // --clear once after a change to app.json (metro-manifest.mjs)
  if (run(building, metro.flag) !== 0 || !existsSync(join(building, 'index.html'))) throw new Error('Export fehlgeschlagen – die bisherige geprüfte Version bleibt.');
  metro.remember();
  const base = { commit, titel, datum, sauber: !dirty, version: app.version, ...(app.iosBuild ? { bau: app.iosBuild } : {}) };
  // Los 1.1-W W3: stand.json with `datenstufe`, the stand in index.html and the service worker's file list (scripts/auslieferung.mjs)
  let stamped;
  try {
    stamped = stampDelivery(building, base, dataFacts(REPO));
    log(`Auslieferung: Datenstufe ${stamped.stand.datenstufe}, ${stamped.dateien} Dateien für den Service Worker.`);
  } catch (err) {
    rmSync(building, { recursive: true, force: true });
    throw new Error(`${err.message} – die bisherige geprüfte Version bleibt.`);
  }

  // The fresh folder is not read by anyone yet, so this rename does not hit the lock of a running server. Without the pointer
  // switch the folder the pointer names is never replaced (it may be HEAD's own, then it was reused above).
  const served = pointerFolder(stableDir);
  if (unclean()) {
    rmSync(building, { recursive: true, force: true });
    throw new Error(uncleanText);
  }
  rmSync(target, { recursive: true, force: true });
  renameRetry(building, target);
  if (pointer) writeFileSync(join(stableDir, 'aktuell.json'), JSON.stringify({ ordner: folder, commit, titel, datum }, null, 2) + '\n');

  // Best-effort cleanup of older version folders (and the folders of the old scheme); locked ones stay. The folder the pointer
  // names stays (without the switch it is still Robin's version).
  const keep = pointer ? folder : served;
  for (const name of readdirSync(stableDir)) {
    if (name === folder || name === keep || name === 'aktuell.json') continue;
    if (!/^web(-.*)?$/.test(name)) continue;
    try {
      rmSync(join(stableDir, name), { recursive: true, force: true });
    } catch {
      // in use by a running server – removed on a later run
    }
  }
  return { folder, dir: target, commit, short, titel, stand: stamped.stand, reused: false };
}

function main() {
  let built;
  try {
    built = buildStable({ pointer: true, allowDirty: process.argv.includes('--trotzdem') });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(`Fertig: geprüfte Version ${built.short} („${built.titel}“) in .stable/${built.folder}. Ein offener Tab meldet „Neue Version da · Jetzt laden“ (oder lädt sie beim nächsten Start); sonst start-web.bat starten (http://localhost:8082).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
