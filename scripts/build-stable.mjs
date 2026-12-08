// Builds the checked web version for start-web.bat (port 8085): a static export of the current commit into its own folder
// .stable/web-<commit> plus a pointer file .stable/aktuell.json that names the folder. Run only once the state is accepted
// and committed:
//
//   npm run stable
//
// A working tree with uncommitted changes is refused – the checked version must match exactly one commit.
// Nothing is ever renamed or overwritten: Windows locks folders a running start-web.bat reads from (EPERM, 2026-10-19).
// The server reads the pointer on every page request, so a running start-web.bat shows the new version on reload.
// Old version folders are removed best-effort; a locked one simply stays until the next run.
// r13-k4 (Auftrag runde13-kleinpaket Paket K4, Robin N098: the checked web version is a delivery like iOS): stand.json also
// names the version and the build number of app.json (`version`, `bau`; the account menu shows them), and the release check for
// the web way runs first – red only warns, it never blocks (docs/anleitungen/RELEASE.md).

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { appFacts, reportText, runReleaseCheck } from './release-check.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(REPO, '.stable');
const POINTER = join(OUT, 'aktuell.json');

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

const dirty = git('status', '--porcelain', '--untracked-files=no');
if (dirty && !process.argv.includes('--trotzdem')) {
  console.error('Der Arbeitsbaum hat nicht committete Änderungen – erst committen (oder bewusst: npm run stable -- --trotzdem).');
  process.exit(1);
}
// Release check for the web way (RELEASE.md): a warning, the build goes on
try {
  const check = runReleaseCheck({ release: true, way: 'Web' });
  if (!check.ok) console.warn(`Warnung: ${reportText(check, { release: true, way: 'Web' }).replace(/\n/g, '\n  ')}\n  (npm run stable baut trotzdem; Ablauf: docs/anleitungen/RELEASE.md)`);
} catch (err) {
  console.warn(`Warnung: release:check lief nicht (${err.message}).`);
}
const app = appFacts(readFileSync(join(REPO, 'app.json'), 'utf8'));
const commit = git('rev-parse', 'HEAD');
const short = commit.slice(0, 7);
const titel = git('log', '-1', '--format=%s');
const datum = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 16);
const folder = `web-${short}`;
const target = join(OUT, folder);
const building = join(OUT, `${folder}-bau`);

rmSync(building, { recursive: true, force: true });
console.log(`Baue geprüfte Version aus ${short} …`);
const res = spawnSync(`npx expo export -p web --output-dir "${building}"`, { cwd: REPO, stdio: 'inherit', shell: true });
if (res.status !== 0 || !existsSync(join(building, 'index.html'))) {
  console.error('Export fehlgeschlagen – die bisherige geprüfte Version bleibt.');
  process.exit(1);
}
const stand = { commit, titel, datum, sauber: !dirty, version: app.version, ...(app.iosBuild ? { bau: app.iosBuild } : {}) };
writeFileSync(join(building, 'stand.json'), JSON.stringify(stand, null, 2) + '\n');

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

// The fresh folder is not read by anyone yet, so this rename does not hit the lock of a running server.
rmSync(target, { recursive: true, force: true });
renameRetry(building, target);
writeFileSync(POINTER, JSON.stringify({ ordner: folder, commit, titel, datum }, null, 2) + '\n');

// Best-effort cleanup of older version folders (and the folders of the old scheme); locked ones stay.
for (const name of readdirSync(OUT)) {
  if (name === folder || name === 'aktuell.json') continue;
  if (!/^web(-.*)?$/.test(name)) continue;
  try {
    rmSync(join(OUT, name), { recursive: true, force: true });
  } catch {
    // in use by a running server – removed on a later run
  }
}
console.log(`Fertig: geprüfte Version ${short} („${titel}“) in .stable/${folder}. Ein laufendes start-web.bat zeigt sie nach dem Neuladen im Browser; sonst start-web.bat starten (http://localhost:8085).`);
