// GitHub Pages build of Shoji under a sub path (https://robinkarner.github.io/shoji/). Called by .github/workflows/pages.yml.
// Comes from the template of the skill shoji-oeffentlich (shoji-dev); a change belongs there, not here. Node built-ins only.
//
//   node .github/pages/nachbau.mjs vorbereiten /shoji        sets expo.experiments.baseUrl in app.json (in the runner only;
//                                                           app.json in the repository stays as it is)
//   node .github/pages/nachbau.mjs nachbau dist /shoji       after `npx expo export -p web --output-dir dist`: stamp, paths of
//                                                           index.html and manifest.json under the base, 404.html, checks
//
// Why: Expo puts the base before its own bundles and assets, not before the hand-written links of public/index.html and
// public/manifest.json. Pages has no fallback for a single-page app, so 404.html (= index.html) answers deep links such as
// /shoji/calendar; the router takes the base off again. A version with a service worker (public/sw.js) must carry the delivery
// marker: without it the page would unregister every worker of the origin, also those of other project pages.

import { copyFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, ...rest] = process.argv.slice(2);
const fail = (message) => {
  console.error(`nachbau: ${message}`);
  process.exit(1);
};
const cleanBase = (b) => {
  if (!/^\/[A-Za-z0-9._-]+$/.test(b ?? '')) fail(`Basis „${b}“ ungültig (erwartet etwa /shoji)`);
  return b;
};

if (mode === 'vorbereiten') {
  const base = cleanBase(rest[0]);
  const app = JSON.parse(readFileSync('app.json', 'utf8'));
  app.expo.experiments = { ...(app.expo.experiments ?? {}), baseUrl: base };
  writeFileSync('app.json', JSON.stringify(app, null, 2) + '\n');
  console.log(`nachbau: app.json experiments.baseUrl = ${base} (nur im Runner)`);
} else if (mode === 'nachbau') {
  await nachbau(resolve(rest[0] ?? 'dist'), cleanBase(rest[1]));
} else fail('Aufruf: nachbau.mjs vorbereiten <basis> | nachbau <dist> <basis>');

async function nachbau(dist, base) {
  const indexFile = join(dist, 'index.html');
  if (!existsSync(indexFile)) fail(`${indexFile} fehlt`);
  if (!readFileSync(indexFile, 'utf8').includes(`${base}/_expo/static/js/web/entry-`)) fail(`index.html lädt das Bundle nicht unter ${base}/ (baseUrl nicht gesetzt?)`);

  // the stand: with scripts/auslieferung.mjs (versions with the delivery of 1.1) the same stamp as the delivered version,
  // otherwise only stand.json for the probe (the app of such a version asks /stand.json at the root and shows no stand there)
  const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
  const commit = process.env.STAND_COMMIT || gitOr(['rev-parse', 'HEAD'], 'unbekannt');
  const stand = {
    commit,
    titel: gitOr(['log', '-1', '--format=%s'], ''),
    datum: new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 16),
    sauber: true,
    version: app.version,
    ...(app.ios?.buildNumber ? { bau: app.ios.buildNumber } : {}),
  };
  const delivery = resolve('scripts', 'auslieferung.mjs');
  if (existsSync(delivery)) {
    const { stampDelivery, dataFacts } = await import(pathToFileURL(delivery).href);
    const r = stampDelivery(dist, stand, dataFacts('.'));
    console.log(`nachbau: gestempelt (${r.dateien} Dateien im Worker)`);
  } else writeFileSync(join(dist, 'stand.json'), JSON.stringify(stand, null, 2) + '\n');

  // hand-written links of public/index.html: href="/…" and src="/…" under the base
  let html = readFileSync(indexFile, 'utf8');
  let links = 0;
  html = html.replace(/\b(href|src)="\/(?!\/)([^"]*)"/g, (all, attr, path) => {
    if (`/${path}`.startsWith(`${base}/`)) return all;
    links++;
    return `${attr}="${base}/${path}"`;
  });
  writeFileSync(indexFile, html);

  // manifest: start and scope are the base, every other path under it
  const manifestFile = join(dist, 'manifest.json');
  if (existsSync(manifestFile)) {
    const m = JSON.parse(readFileSync(manifestFile, 'utf8'));
    const fix = (v) => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith(`${base}/`) ? `${base}${v}` : v);
    const walk = (o) => {
      if (Array.isArray(o)) return o.map(walk);
      if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v)]));
      return fix(o);
    };
    const out = walk(m);
    out.start_url = `${base}/`;
    out.scope = `${base}/`;
    writeFileSync(manifestFile, JSON.stringify(out, null, 2) + '\n');
  }

  // a version with a service worker must be stamped (marker in index.html, BUILD in sw.js)
  const sw = join(dist, 'sw.js');
  if (existsSync(sw)) {
    const page = readFileSync(indexFile, 'utf8');
    if (!page.includes('data-auslieferung') || !page.includes('__APP_AUSLIEFERUNG__')) fail('sw.js ohne Marker in index.html: die Seite würde alle Service Worker des Origins abmelden');
    if (readFileSync(sw, 'utf8').includes('const BUILD = null;')) fail('sw.js ist nicht gestempelt (BUILD fehlt)');
  }

  copyFileSync(indexFile, join(dist, '404.html'));

  // checks: every link of index.html, 404.html and manifest.json under the base and present; no source maps, no secrets
  const files = [];
  const walkDir = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walkDir(p);
      else files.push(relative(dist, p).replace(/\\/g, '/'));
    }
  };
  walkDir(dist);
  const present = new Set(files);
  const problems = [];
  const check = (where, url) => {
    if (/^(https?:|data:|mailto:|#)/.test(url)) return;
    if (!url.startsWith(`${base}/`)) return problems.push(`${where}: ${url} liegt nicht unter ${base}/`);
    const p = url.slice(base.length + 1).replace(/[?#].*$/, '');
    if (p && !present.has(p)) problems.push(`${where}: ${url} fehlt im Export`);
  };
  for (const name of ['index.html', '404.html']) {
    const text = readFileSync(join(dist, name), 'utf8');
    for (const m of text.matchAll(/\b(?:href|src)="([^"]+)"/g)) check(name, m[1]);
  }
  if (readFileSync(join(dist, '404.html'), 'utf8') !== readFileSync(indexFile, 'utf8')) problems.push('404.html ≠ index.html');
  if (existsSync(manifestFile)) {
    const m = JSON.parse(readFileSync(manifestFile, 'utf8'));
    for (const i of m.icons ?? []) check('manifest.json', i.src);
    if (m.start_url !== `${base}/` || m.scope !== `${base}/`) problems.push('manifest.json: start_url oder scope nicht unter der Basis');
  }
  for (const f of files) if (f.endsWith('.map')) problems.push(`Quellkarte im Export: ${f}`);
  const SECRET = /\b(ghp|gho|ghs)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bsk-[A-Za-z0-9_-]{32,}/;
  for (const f of files) {
    if (!/\.(html|js|json|css|txt)$/.test(f)) continue;
    if (SECRET.test(readFileSync(join(dist, f), 'utf8'))) problems.push(`Geheimnis-Muster in ${f}`);
  }
  if (problems.length) fail(`${problems.length} Befunde:\n  ${problems.join('\n  ')}`);
  const bytes = files.reduce((s, f) => s + statSync(join(dist, f)).size, 0);
  console.log(`nachbau: ${files.length} Dateien, ${(bytes / 1048576).toFixed(1)} MB, ${links} Links unter ${base}/ gesetzt, 404.html angelegt, Stand ${commit.slice(0, 7)}`);
}

function gitOr(args, fallback) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return fallback;
  }
}
