// Serves the latest checked web version (built with `npm run stable`) on its own port – separate from the dev server that is
// being worked on (8088). Node built-ins only, no Metro, no build at start.
//
//   node scripts/serve-stable.mjs [port]      default port 8082
//   node scripts/serve-stable.mjs [port] --ohne-sw   without service worker, a present one signs off (r14-wn3, scripts/ohne-sw.mjs)
//
// The active version folder is named in .stable/aktuell.json (written by build-stable.mjs); it is read on every request, so
// a newly built version appears on the next page load without restarting.
// The app is a single-page app (Expo Router, web.output 'single'): every path without a file (/calendar, /item/…) gets
// index.html. Data lives in the browser per origin – localhost:8082 has its own data, independent of localhost:8088.
// MIME types, path guard, SPA fallback and cache headers come from the shared static server (scripts/serve-static.mjs,
// Auftrag runde12-tempo Anf. 2).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from './serve-static.mjs';
import { retireWorkerAlways, takeWithoutWorkerFlag } from './ohne-sw.mjs';

const STABLE = resolve(fileURLToPath(new URL('..', import.meta.url)), '.stable');
const POINTER = join(STABLE, 'aktuell.json');
const WITHOUT_WORKER = takeWithoutWorkerFlag(process.argv);
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8082);

/** Folder of the active checked version as named by the pointer file; null without one. */
function currentRoot() {
  try {
    const p = JSON.parse(readFileSync(POINTER, 'utf8'));
    const dir = join(STABLE, String(p.ordner));
    if (existsSync(join(dir, 'index.html'))) return dir;
  } catch {
    // no pointer yet
  }
  return null;
}

function standOf(root) {
  try {
    const s = JSON.parse(readFileSync(join(root, 'stand.json'), 'utf8'));
    return ` – geprüfter Stand ${s.commit.slice(0, 7)} vom ${s.datum}${s.titel ? ` („${s.titel}“)` : ''}`;
  } catch {
    return '';
  }
}

if (!currentRoot()) {
  console.error('Keine geprüfte Version gefunden (.stable fehlt). Bauen mit: npm run stable');
  process.exit(1);
}

let lastRoot = null;
/** The pointer on every request; a switch to a newly built version is logged once. */
function rootFor() {
  const root = currentRoot();
  if (root && root !== lastRoot) {
    if (lastRoot) console.log(`Neue geprüfte Version${standOf(root)}`);
    lastRoot = root;
  }
  return root;
}

const server = createStaticServer({ rootFor, missingText: 'Keine geprüfte Version gefunden.' });
if (WITHOUT_WORKER) retireWorkerAlways(server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} ist schon belegt – läuft Shoji dort bereits? Dann einfach im Browser neu laden. Sonst anderen Port angeben: start-web.bat 8090`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  lastRoot = currentRoot();
  console.log(`Shoji läuft auf ${url}${standOf(lastRoot)}`);
  console.log('Neue geprüfte Versionen erscheinen nach dem Neuladen im Browser. Beenden: Strg+C in diesem Fenster.');
  if (WITHOUT_WORKER) console.log('Ohne Service Worker (--ohne-sw): ein vorhandener meldet sich beim nächsten Laden ab, die Daten bleiben.');
  if (process.platform === 'win32' && !process.env.APP_NO_BROWSER) exec(`start "" ${url}`);
});
