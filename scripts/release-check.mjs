// Release check (r13-k4, Auftrag runde13-kleinpaket Paket K4 requirement 5; K-E4; N080, N098): is the version in app.json
// ready to ship? The rules are pure functions (tests/unit/releaseCheck.test.ts); the command reads the files and git, then prints
// the findings and the checklist of docs/anleitungen/RELEASE.md (section „Prüfliste“, the one source of the list).
//
//   npm run release:check                         hints only for what a release would refuse
//   npm run release:check -- --release            a release: everything must hold (exit code 1 otherwise)
//   npm run release:check -- --weg web|ios        the entry must name this way of delivery (Web: npm run stable, iOS: the IPA)
//   npm run release:check -- --app-json <datei>   another app.json (e.g. one with the patch for the build 0.2.0 applied)
//
// Rules (an error makes the exit code 1; a hint does not):
//   1. app.json `version` is SemVer and VERSIONEN.md has an entry for it whose head has the fixed form
//      `## <x.y.z> · Bau <n> · <Datum> · <Commit> · Datenstufe Dexie v<n> / Drizzle <nnnn> · Sync-Schema <n>` (draft: ` · Entwurf`)
//      and a line „Wege: …“ naming Web and/or iOS; the entries stand newest first (version and build number falling).
//      Date and commit are those of the build; they are known only after it, so „offen“ stands there until then (a hint).
//   2. The build number (`ios.buildNumber`, and `android.versionCode` when set: the same number) is a whole number, equals the
//      entry's „Bau“ and is greater than the build number of the entry below; missing: a hint, with --release an error.
//   3. The entry's data stage equals the code's (highest Dexie version in src/core/store/db.ts, last Drizzle migration in
//      drizzle/meta/_journal.json, SYNC_SCHEMA_VERSION in src/core/sync/schema.ts): a hint, with --release an error.
//   4. With --release: working tree clean (untracked files count, as in serve-dist.mjs) and no „Entwurf“ in the head; with
//      --weg the entry names that way (without --release a hint).
//   5. The native bundle (r14-gf1, N215-13: what only runs in the web must not be delivered to iOS by chance): when
//      `npm run export:native` has left one under dist-native/_expo/static/js/<ios|android>/ (.hbc or .js), it must not contain
//      a mark of a web-only library (WEB_ONLY_MARKS: CodeMirror, Dexie, IndexedDB) – an error; no bundle there: a hint. Not
//      looked at with --weg web (that delivery has no app).
//   6. Robin's data path (r14-wn2, Auftrag runde14-1.1-web-nacharbeit Paket WN2 requirement 3; N394): with --weg web or ios
//      the command runs tests/datenweg/ (the last shipped version → today → back: database, backup and sync, checksum per table) –
//      red makes the exit code 1. Without --weg only a hint (the check of the rules stays quick).
// npm run stable (build-stable.mjs) runs the check for the web way with --release and only warns; it calls runReleaseCheck and
// not the data path (that is the command's step, before the build).
// Node built-ins only.

import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Ways of delivery a VERSIONEN.md entry can name. */
export const WAYS = ['Web', 'iOS'];

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;
const HEAD_RE = /^## (\S+) · Bau (\S+) · (\S+) · (\S+) · Datenstufe Dexie v(\d+) \/ Drizzle (\d{4}) · Sync-Schema (\S+)( · Entwurf)?\s*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;
const OPEN = 'offen';
const NONE = '–';

/** SemVer parts, or null. */
export function parseSemver(text) {
  const m = SEMVER_RE.exec(String(text ?? '').trim());
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? '' } : null;
}

/** Order of two SemVer values (a pre-release before its release; pre-releases among themselves by text). */
export function compareSemver(a, b) {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) return 0;
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** A whole build number > 0 from a number or digits, else null. */
export function buildNumber(value) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return /^[1-9]\d*$/.test(text) ? Number(text) : null;
}

/** Version and build numbers from the text of app.json. */
export function appFacts(appJsonText) {
  const expo = JSON.parse(appJsonText).expo ?? {};
  return { version: expo.version, iosBuild: expo.ios?.buildNumber, androidBuild: expo.android?.versionCode };
}

/**
 * The entries of VERSIONEN.md, newest first: every line „## <digit>…“ starts one. Each entry: its head fields (or `bad` when the
 * head is not in the fixed form), whether it is a draft, and the ways named in its line „Wege: …“.
 */
export function parseVersionen(text) {
  const entries = [];
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (/^## \d/.test(raw)) {
      const m = HEAD_RE.exec(raw);
      current = m
        ? { head: raw, version: m[1], build: m[2], date: m[3], commit: m[4], dexie: Number(m[5]), drizzle: m[6], sync: m[7], draft: Boolean(m[8]), ways: null }
        : { head: raw, bad: true, version: raw.slice(3).split(' ')[0], draft: / · Entwurf\s*$/.test(raw), ways: null };
      entries.push(current);
      continue;
    }
    if (/^## /.test(raw)) current = null;
    const w = current && current.ways === null ? /^Wege:\s*(.*)$/.exec(raw) : null;
    if (w) current.ways = w[1].split(',').map((p) => p.trim().split(/\s/)[0]).filter((p) => WAYS.includes(p));
  }
  return entries;
}

/** The checklist from RELEASE.md: the lines of the section „## Prüfliste“ (without empty lines at its ends). */
export function checklistFrom(releaseMd) {
  const lines = String(releaseMd).split(/\r?\n/);
  const start = lines.findIndex((l) => /^## Prüfliste\b/.test(l));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  const body = lines.slice(start + 1, end < 0 ? undefined : end);
  while (body.length && !body[0].trim()) body.shift();
  while (body.length && !body[body.length - 1].trim()) body.pop();
  return body;
}

/**
 * The code's data stage: highest Dexie version of DB_SCHEMAS, last Drizzle migration, SYNC_SCHEMA_VERSION; null where unreadable.
 * @param {{ dbTs?: string | null, journalJson?: string | null, syncSchemaTs?: string | null }} sources
 */
export function dataStageFrom({ dbTs, journalJson, syncSchemaTs }) {
  const block = /export const DB_SCHEMAS[\s\S]*?\n\];/.exec(dbTs ?? '')?.[0] ?? '';
  const versions = [...block.matchAll(/^\s*version:\s*(\d+),/gm)].map((m) => Number(m[1]));
  let drizzle = null;
  try {
    const tags = JSON.parse(journalJson).entries.map((e) => e.tag);
    drizzle = /^(\d{4})_/.exec(tags[tags.length - 1] ?? '')?.[1] ?? null;
  } catch {
    drizzle = null;
  }
  const sync = /export const SYNC_SCHEMA_VERSION = (\d+);/.exec(syncSchemaTs ?? '')?.[1];
  return { dexie: versions.length ? Math.max(...versions) : null, drizzle, sync: sync ?? null };
}

function stageText(e) {
  return `Dexie v${e.dexie} / Drizzle ${e.drizzle} · Sync-Schema ${e.sync}`;
}

/**
 * Marks of the web-only libraries that never belong in a native bundle (r14-gf1; diagnosis web-only: 0 hits in the 1.0.0
 * bundle): CodeMirror (package path, its editor class and view), Dexie and IndexedDB (the web store).
 */
export const WEB_ONLY_MARKS = ['@codemirror', 'cm-editor', 'EditorView', 'Dexie', 'indexedDB'];

/** Where `npm run export:native` puts the bundles (package.json: --output-dir dist-native). */
export const NATIVE_BUNDLE_DIR = 'dist-native/_expo/static/js';

/**
 * Findings of the native bundles: a mark of WEB_ONLY_MARKS in one is an error. Hermes keeps ASCII strings as single bytes and a
 * string with other characters as UTF-16, so both encodings are searched. `bundles`: null = none there (a hint).
 * @param {{ path: string, bytes: Uint8Array }[] | null} bundles
 * @returns {{ level: 'fehler' | 'hinweis', text: string }[]}
 */
export function nativeBundleFindings(bundles) {
  if (bundles === null || bundles.length === 0) {
    return [{ level: 'hinweis', text: `Kein natives Bündel unter ${NATIVE_BUNDLE_DIR}/ (npm run export:native) – der Riegel gegen Web-Bibliotheken ist nicht geprüft.` }];
  }
  const findings = [];
  for (const b of bundles) {
    const bytes = Buffer.from(b.bytes.buffer, b.bytes.byteOffset, b.bytes.byteLength);
    for (const mark of WEB_ONLY_MARKS) {
      if (bytes.includes(Buffer.from(mark, 'utf8')) || bytes.includes(Buffer.from(mark, 'utf16le'))) {
        findings.push({ level: 'fehler', text: `Natives Bündel ${b.path} enthält „${mark}“: eine Web-Bibliothek gehört nicht in die App (N215-13) – Import hinter eine .web-Datei legen.` });
      }
    }
  }
  return findings;
}

/**
 * The native bundles under `root` (NATIVE_BUNDLE_DIR/<ios|android>/*.hbc|*.js) with their time, or null when there is none.
 * @returns {{ path: string, bytes: Buffer, mtime: Date }[] | null}
 */
export function readNativeBundles(root) {
  const out = [];
  for (const platform of ['ios', 'android']) {
    const dir = join(root, NATIVE_BUNDLE_DIR, platform);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!/\.(hbc|js)$/.test(f)) continue;
      const file = join(dir, f);
      out.push({ path: `${NATIVE_BUNDLE_DIR}/${platform}/${f}`, bytes: readFileSync(file), mtime: statSync(file).mtime });
    }
  }
  return out.length ? out : null;
}

/**
 * The findings for app.json and VERSIONEN.md. `release`: a release (everything must hold); `way`: 'Web' or 'iOS' to be named;
 * `clean`: the working tree has no changes (only looked at with `release`); `stage`: the code's data stage (dataStageFrom);
 * `bundles`: the native bundles (readNativeBundles; null = none there, undefined = not looked at).
 * Returns { findings: [{ level: 'fehler' | 'hinweis', text }], entry, previous, shipped, bundles, ok }.
 * @param {{ app: { version?: string, iosBuild?: unknown, androidBuild?: unknown }, versionen: string,
 *   stage?: { dexie: number | null, drizzle: string | null, sync: string | null } | null, clean?: boolean, release?: boolean, way?: string,
 *   bundles?: { path: string, bytes: Uint8Array, mtime?: Date }[] | null }} options
 */
export function checkRelease({ app, versionen, stage, clean = true, release = false, way, bundles }) {
  const findings = [];
  const fail = (text) => findings.push({ level: 'fehler', text });
  const hint = (text) => findings.push({ level: 'hinweis', text });
  const strict = (text) => (release ? fail(text) : hint(text));

  const entries = parseVersionen(versionen);
  for (const e of entries) {
    if (e.bad) {
      fail(`Kopf nicht in der festen Form: „${e.head}“ (erwartet „## <x.y.z> · Bau <n> · <JJJJ-MM-TT> · <Commit> · Datenstufe Dexie v<n> / Drizzle <nnnn> · Sync-Schema <n>“, beim Entwurf zusätzlich „ · Entwurf“).`);
      continue;
    }
    if (!parseSemver(e.version)) fail(`${e.version}: keine SemVer-Version.`);
    if (buildNumber(e.build) === null) fail(`${e.version}: „Bau ${e.build}“ ist keine ganze Zahl über 0.`);
    if (!(DATE_RE.test(e.date) || e.date === OPEN)) fail(`${e.version}: Datum „${e.date}“ ist nicht JJJJ-MM-TT und nicht „offen“.`);
    if (!(COMMIT_RE.test(e.commit) || e.commit === OPEN)) fail(`${e.version}: Commit „${e.commit}“ ist kein Commit-Hash und nicht „offen“.`);
    if (!e.draft && (e.date === OPEN || e.commit === OPEN)) hint(`${e.version}: Datum und Commit des Baus noch „offen“ – nach dem Bau eintragen.`);
    if (!(/^\d+$/.test(e.sync) || e.sync === NONE)) fail(`${e.version}: „Sync-Schema ${e.sync}“ ist keine Zahl und nicht „–“.`);
    if (!e.ways?.length) fail(`${e.version}: keine Zeile „Wege: …“ mit Web oder iOS.`);
  }
  const good = entries.filter((e) => !e.bad);
  for (let i = 0; i + 1 < good.length; i++) {
    const [a, b] = [good[i], good[i + 1]];
    if (compareSemver(a.version, b.version) <= 0) fail(`Reihenfolge: ${a.version} steht über ${b.version}, ist aber nicht neuer (neueste oben).`);
    const [ba, bb] = [buildNumber(a.build), buildNumber(b.build)];
    if (ba !== null && bb !== null && ba <= bb) fail(`Baunummer: ${a.version} hat Bau ${ba}, das ist nicht größer als Bau ${bb} von ${b.version}.`);
  }

  const version = app.version;
  if (!parseSemver(version)) fail(`app.json: Version „${version ?? ''}“ ist keine SemVer-Version (x.y.z).`);
  const index = good.findIndex((e) => e.version === version);
  const entry = index >= 0 ? good[index] : null;
  const previous = index >= 0 ? (good[index + 1] ?? null) : null;
  // the newest entry below this version that is no draft: where the data of the devices stand today
  const shipped = (index >= 0 ? good.slice(index + 1) : good).find((e) => !e.draft) ?? null;
  if (parseSemver(version) && !entry) fail(`VERSIONEN.md hat keinen Eintrag für ${version}.`);

  const ios = app.iosBuild;
  const android = app.androidBuild;
  const build = buildNumber(ios);
  if (ios === undefined || ios === null || ios === '') strict(`app.json: keine Baunummer (ios.buildNumber) – eine ausgelieferte Version braucht eine.`);
  else if (build === null) fail(`app.json: ios.buildNumber „${ios}“ ist keine ganze Zahl über 0.`);
  if (android !== undefined && android !== null) {
    if (buildNumber(android) === null) fail(`app.json: android.versionCode „${android}“ ist keine ganze Zahl über 0.`);
    else if (build !== null && buildNumber(android) !== build) fail(`app.json: android.versionCode ${android} und ios.buildNumber ${ios} sind verschieden.`);
  }
  if (entry && build !== null) {
    if (buildNumber(entry.build) !== null && buildNumber(entry.build) !== build) fail(`${version}: app.json hat Bau ${build}, VERSIONEN.md „Bau ${entry.build}“.`);
    const prev = previous ? buildNumber(previous.build) : null;
    if (prev !== null && build <= prev) fail(`${version}: Bau ${build} ist nicht größer als Bau ${prev} von ${previous.version}.`);
  }

  if (entry) {
    if (entry.draft) strict(`${version}: der Eintrag ist noch ein Entwurf („ · Entwurf“ im Kopf).`);
    if (stage) {
      const unread = ['dexie', 'drizzle', 'sync'].filter((k) => stage[k] === null || stage[k] === undefined);
      if (unread.length) hint(`Datenstufe im Code nicht lesbar (${unread.join(', ')}) – Kopf von Hand prüfen.`);
      else if (entry.dexie !== stage.dexie || entry.drizzle !== stage.drizzle || entry.sync !== String(stage.sync)) {
        strict(`${version}: Kopf nennt ${stageText(entry)}, der Code hat ${stageText(stage)}.`);
      }
    }
    if (way && !entry.ways?.includes(way)) strict(`${version}: die Zeile „Wege: …“ nennt ${way} nicht.`);
  }
  if (release && !clean) fail('Arbeitsbaum nicht sauber (git status) – eine Version kommt nur aus einem Commit.');
  if (bundles !== undefined) findings.push(...nativeBundleFindings(bundles));
  const bundleInfo = bundles ? { count: bundles.length, newest: bundles.reduce((t, b) => (b.mtime && (!t || b.mtime > t) ? b.mtime : t), null) } : null;

  return { findings, entry, previous, shipped, bundles: bundleInfo, ok: !findings.some((f) => f.level === 'fehler') };
}

/**
 * Text of a result for the console.
 * @param {ReturnType<typeof checkRelease>} result
 * @param {{ release?: boolean, way?: string }} [opts]
 */
export function reportText(result, { release = false, way } = {}) {
  const lines = [];
  const what = `${release ? 'Auslieferung' : 'Vorprüfung'}${way ? ` (Weg ${way})` : ''}`;
  for (const f of result.findings) lines.push(`${f.level === 'fehler' ? 'Fehler' : 'Hinweis'}: ${f.text}`);
  const shipped = result.shipped;
  if (shipped) lines.push(`Zuletzt ausgeliefert: ${shipped.version} (Bau ${shipped.build}, ${stageText(shipped)}) – der kumulative Hebungstest beginnt bei Dexie v${shipped.dexie} und Drizzle ${shipped.drizzle}.`);
  const b = result.bundles;
  // local time of the newest bundle (as the file list shows it)
  const built = b?.newest ? new Date(b.newest.getTime() - b.newest.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ') : null;
  if (b) lines.push(`Natives Bündel: ${b.count} Datei(en) auf Web-Bibliotheken geprüft${built ? ` (gebaut ${built} – nach Code-Änderungen npm run export:native neu)` : ''}.`);
  lines.push(result.ok ? `release:check ${what}: grün${result.findings.length ? ' (mit Hinweisen)' : ''}.` : `release:check ${what}: rot.`);
  return lines.join('\n');
}

/**
 * Reads app.json (or `appJsonPath`), VERSIONEN.md, the code's data stage and git, and checks.
 * @param {{ release?: boolean, way?: string, appJsonPath?: string }} [opts]
 */
export function runReleaseCheck({ release = false, way, appJsonPath } = {}) {
  const read = (rel) => readFileSync(resolve(REPO, rel), 'utf8');
  const tryRead = (rel) => {
    try {
      return read(rel);
    } catch {
      return null;
    }
  };
  const app = appFacts(readFileSync(resolve(REPO, appJsonPath ?? 'app.json'), 'utf8'));
  const stage = dataStageFrom({ dbTs: tryRead('src/core/store/db.ts'), journalJson: tryRead('drizzle/meta/_journal.json'), syncSchemaTs: tryRead('src/core/sync/schema.ts') });
  let clean = true;
  if (release) clean = execFileSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }).trim() === '';
  // the native bundle concerns the app; a delivery only on the web way (npm run stable) does not look at it
  const bundles = way === 'Web' ? undefined : readNativeBundles(REPO);
  return checkRelease({ app, versionen: tryRead('VERSIONEN.md') ?? '', stage, clean, release, way, bundles });
}

/** r14-wn2: the data path test (tests/datenweg/) as Node runs it – Vitest with its own config, without npx (Windows and CI alike). */
export const DATENWEG_COMMAND = ['node_modules/vitest/vitest.mjs', 'run', '--config', 'tests/datenweg/vitest.config.mts', '--reporter=verbose'];

/** Runs the data path test, its output on the console; true when green. */
export function runDatenweg() {
  const run = spawnSync(process.execPath, DATENWEG_COMMAND, { cwd: REPO, stdio: 'inherit' });
  return run.status === 0;
}

function main(argv) {
  const opts = { release: false, way: undefined, appJsonPath: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--release') opts.release = true;
    else if (a === '--weg') opts.way = argv[++i];
    else if (a === '--app-json') opts.appJsonPath = argv[++i];
    else {
      console.error(`Unbekannte Angabe: ${a} (erlaubt: --release, --weg web|ios, --app-json <datei>)`);
      process.exit(2);
    }
  }
  if (opts.way !== undefined) {
    const way = WAYS.find((w) => w.toLowerCase() === String(opts.way).toLowerCase());
    if (!way) {
      console.error(`--weg ${opts.way}: erlaubt sind web und ios.`);
      process.exit(2);
    }
    opts.way = way;
  }
  if (opts.appJsonPath) opts.appJsonPath = resolve(process.cwd(), opts.appJsonPath);
  const result = runReleaseCheck(opts);
  console.log(reportText(result, opts));
  // rule 6: a delivery (web or iOS) carries Robin's data – the last shipped version → today → back must hold
  let datenweg = true;
  if (opts.way) {
    console.log(`\nDatenweg (zuletzt ausgeliefert → heute → zurück, tests/datenweg/):`);
    datenweg = runDatenweg();
    console.log(datenweg ? 'Datenweg: grün.' : `Datenweg: rot – release:check ${opts.release ? 'Auslieferung' : 'Vorprüfung'} (Weg ${opts.way}): rot.`);
  } else {
    console.log('Hinweis: Der Datenweg (zuletzt ausgelieferte Version → heute → zurück) läuft mit --weg web oder --weg ios, allein mit npm run test:datenweg.');
  }
  const list = checklistFrom(readFileSync(join(REPO, 'docs', 'anleitungen', 'RELEASE.md'), 'utf8'));
  if (list.length) console.log(`\nPrüfliste (docs/anleitungen/RELEASE.md):\n${list.join('\n')}`);
  process.exit(result.ok && datenweg ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
