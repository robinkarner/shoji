// The delivered web version (Los 1.1-W Paket W3; W3-1, W3-2): after `expo export -p web`, the build stamps the export with its stand.
// Called by build-stable.mjs (the checked version of start-web.bat, later the Pi) and by serve-dist.mjs only with --mit-sw; the specs of W3 stamp a copy of the test
// build the same way. Node built-ins only.
// - stand.json: the stand plus `datenstufe` (the Dexie version of src/core/store/db.ts) – the app compares it with its own (no
//   „Neue Version“ for an earlier data stage) and W4 sees whether a way back would cross a lift.
// - index.html: the same stand as the global DELIVERY_MARKER, set before any bundle runs (src/core/domain/delivery.ts). The page
//   keeps the commit it was loaded with – a tab opened before a new version knows it is the older one. Written into the page and
//   not as EXPO_PUBLIC_COMMIT into the bundle: Metro's transform cache does not key on the value of an environment variable (only
//   the file's content), so a production export could keep an old commit inlined – the same trap as app.json (R13-RV0-B1).
//   index.html and its bundle always come together: without a worker index.html is never cached and the bundle's name carries a
//   hash, with the worker both come from the same version's cache.
// - sw.js: BUILD_LINE becomes the version's commit, data stage, database name and every file of the export (deliveryFiles), so
//   each version has its own worker and the browser installs a new one by itself (public/sw.js).

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** The line of public/sw.js that the build fills. */
export const BUILD_LINE = 'const BUILD = null;';
/** Global the page sets (src/core/domain/delivery.ts DELIVERY_MARKER). */
export const MARKER = '__APP_AUSLIEFERUNG__';
const MARKER_RE = /<script data-auslieferung>[\s\S]*?<\/script>/;

/**
 * Whether a file of the export belongs to the version's files in the worker's cache (path relative, with `/`): not the stand and the
 * worker themselves (always from the network), no source maps, not the Werbe-Version's data (8086 never registers the worker), not
 * the test build's stamp.
 */
export function inDelivery(rel) {
  if (rel === 'stand.json' || rel === 'sw.js' || rel === 'stempel.json') return false;
  if (rel.endsWith('.map')) return false;
  return !rel.startsWith('werbung/');
}

/** The URL path the browser asks for a file of the export (as its URL parser writes it; `%`, `#` and `?` in a name escaped). */
export function urlPathOf(rel) {
  const escaped = rel
    .split('/')
    .map((part) => part.replace(/[%#?]/g, (c) => encodeURIComponent(c)))
    .join('/');
  return new URL(`/${escaped}`, 'http://auslieferung.invalid').pathname;
}

/** Every file of the export that the worker keeps, as URL paths, sorted. */
export function deliveryFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const rel = relative(root, full).split(sep).join('/');
        if (inDelivery(rel)) out.push(urlPathOf(rel));
      }
    }
  };
  walk(root);
  return out.sort();
}

/** The data stage (highest `version:` of DB_SCHEMAS) and the database name from the text of src/core/store/db.ts. */
export function dataFactsFromSource(text) {
  const versions = [...text.matchAll(/^\s*version:\s*(\d+),\s*$/gm)].map((m) => Number(m[1]));
  const name = /export const DB_NAME = '([^']+)';/.exec(text)?.[1];
  if (!versions.length || !name) throw new Error('src/core/store/db.ts: Datenstufe oder Datenbankname nicht gefunden.');
  return { datenstufe: Math.max(...versions), datenbank: name };
}

/** The data facts of the repository at `repo`. */
export function dataFacts(repo) {
  return dataFactsFromSource(readFileSync(join(repo, 'src', 'core', 'store', 'db.ts'), 'utf8'));
}

/** The marker script for index.html; `<` written as \u003c so nothing in the stand can close the script element. */
export function markerScript(stand) {
  return `<script data-auslieferung>globalThis.${MARKER} = ${JSON.stringify(stand).replace(/</g, '\\u003c')};</script>`;
}

/**
 * Stamps the export in `dir`: stand.json (with `datenstufe`), the marker in index.html (replacing an earlier one) and BUILD in sw.js.
 * `stand` needs `commit`; `facts` = dataFacts(repo). Throws (German) when index.html or the worker's line is missing. Returns the
 * stand as written and the number of files.
 */
export function stampDelivery(dir, stand, facts) {
  if (typeof stand.commit !== 'string' || !stand.commit) throw new Error('Auslieferung: Stand ohne Commit.');
  const full = { ...stand, datenstufe: facts.datenstufe };
  writeFileSync(join(dir, 'stand.json'), JSON.stringify(full, null, 2) + '\n');

  const indexFile = join(dir, 'index.html');
  const html = readFileSync(indexFile, 'utf8').replace(MARKER_RE, '');
  const at = html.indexOf('</head>');
  if (at < 0) throw new Error('Auslieferung: index.html ohne </head>.');
  writeFileSync(indexFile, html.slice(0, at) + markerScript(full) + html.slice(at));

  const swFile = join(dir, 'sw.js');
  let sw;
  try {
    sw = readFileSync(swFile, 'utf8');
  } catch {
    throw new Error('Auslieferung: sw.js fehlt im Export (public/sw.js).');
  }
  if (sw.split(BUILD_LINE).length !== 2) throw new Error(`Auslieferung: sw.js enthält „${BUILD_LINE}“ nicht genau einmal.`);
  const dateien = deliveryFiles(dir);
  const build = { commit: full.commit, datenstufe: facts.datenstufe, datenbank: facts.datenbank, dateien };
  writeFileSync(swFile, sw.replace(BUILD_LINE, () => `const BUILD = ${JSON.stringify(build)};`));
  return { stand: full, dateien: dateien.length };
}
