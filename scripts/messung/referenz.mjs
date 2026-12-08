// Reference run (Paket r13-wk3, Auftrag runde13-werkzeug „Paket W3 · Last am PC nach N157“, Anf. 2): a fixed small workload of
// both tool classes, so `npm run messung` knows how much slower the PC was at a time than when it was quiet.
//
//   node scripts/messung/referenz.mjs [--bezug]
//
// - Through the lock (scripts/pruefen.cjs, upper limit MAX_MIN) one after the other: a fixed Vitest selection
//   (REFERENZ_VITEST, pure core tests, one worker, about 12 s) and one fixed Playwright case (REFERENZ_PW, project desktop,
//   PW_WORKERS=1) through scripts/test-web.mjs against the test build of the main working tree on PORT; its report goes to
//   .werkstatt/last/pw/ (not .werkstatt/pw/, so the review does not count it as a normal run) and its duration is the report's
//   (a rebuild of the test build never counts). A stale test build is built before, outside the measured call.
// - One line per run in .werkstatt/last/referenz.jsonl: t, baum, vitestMs, pwMs, warteMs (lock and memory wait), gesamtMs,
//   bericht, ok, last (a fresh load line over the Vitest part, scripts/messung/last.mjs) and schreiber (a load writer running
//   then, or null).
// - --bezug: the quiet PC – three runs without foreign CPU over BEZUG_FREMD_MAX %, their median to .werkstatt/last/bezug.json.
//   Without it scripts/messung/lastfaktor.cjs takes the median of the fastest quarter of all reference runs (from four).
// Exit: 0, 1 (a part failed or no quiet reference), else the code of pruefen.cjs (3 lock wait, 4 memory, 124 upper limit).

import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { lastFenster } from './last.mjs';

export const REPO = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
/** Pure core tests (src/core, no files, no network, seeded properties): about 12 s with one worker (measured 2026-11-12). */
export const REFERENZ_VITEST = [
  'tests/unit/deleteZone.test.ts',
  'tests/unit/calendarHit.test.ts',
  'tests/unit/slotLayout.test.ts',
  'tests/unit/recurrenceEdit.test.ts',
  'tests/unit/slotLiftPlace.test.ts',
  'tests/unit/listHitTest.test.ts',
  'tests/unit/slotRules.test.ts',
  'tests/unit/recurrenceExceptions.test.ts',
  'tests/unit/trayReflow.test.ts',
  'tests/unit/canvasRules.test.ts',
  'tests/unit/canvasCore.test.ts',
  'tests/unit/relayoutDelta.test.ts',
  'tests/unit/moveRules.property.test.ts',
  'tests/unit/validateAndMove.test.ts',
  'tests/unit/dateQuery.test.ts',
  'tests/unit/layout.test.ts',
  'tests/unit/physics.test.ts',
  'tests/unit/geometry.test.ts',
];
/** One rendering-heavy case of about 8 s (typing and pasting into a calendar block; spread of its duration 4 % over 54 runs). */
export const REFERENZ_PW = Object.freeze({ spec: 'tests/web/r13-k1.spec.ts', grep: 'a block keeps its time height; its field grows as an overlay downward', projekt: 'desktop' });
/** Port of the reference's test server (W3-E3; free after CLAUDE.md „Ports“). */
export const PORT = 8103;
/** Upper limit of the measured call through the lock (Anf. 2). */
export const MAX_MIN = 3;
/** Upper limit of building a stale test build before it. */
export const BAU_MAX_MIN = 15;
/** The quiet reference: this many runs, each with at most this much foreign CPU (%), from at most this many attempts. */
export const BEZUG_LAEUFE = 3;
export const BEZUG_FREMD_MAX = 5;
export const BEZUG_VERSUCHE = 6;
/** A load writer counts as running when its file changed within this time. */
const SCHREIBER_FRISCH_MS = 90000;

// ------------------------------------------------------------------------------------------------ pure parts
const median = (a) => {
  const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** Duration and result of a Playwright JSON report: { pwMs, ok } (ok = one expected case, none unexpected). */
export function berichtDauer(r) {
  const st = (r && r.stats) || {};
  return { pwMs: Number.isFinite(st.duration) ? Math.round(st.duration) : null, ok: st.expected >= 1 && !st.unexpected && !st.flaky };
}
/** The lock protocol line of the measured call (its pruefen.cjs process id, else its command) → wait in ms, or null. */
export function sperrWarten(zeilen, { pid, merkmal }) {
  const l = [...zeilen].reverse().find((z) => z && !z.verschachtelt && (z.pid === pid || String(z.befehl || '').includes(merkmal)));
  return l ? (Number(l.warteMs) || 0) + (Number(l.speicherMs) || 0) : null;
}
/** The quiet reference from reference lines (Anf. 2 --bezug): BEZUG_LAEUFE good runs under BEZUG_FREMD_MAX % foreign CPU → median, or null. */
export function bezugAusLaeufen(zeilen, { laeufe = BEZUG_LAEUFE, fremdMax = BEZUG_FREMD_MAX } = {}) {
  const ruhig = zeilen.filter((z) => z.ok && z.vitestMs > 0 && z.pwMs > 0 && z.last && z.last.cpuFremd <= fremdMax);
  if (ruhig.length < laeufe) return null;
  const n = ruhig.slice(0, laeufe);
  return { t: new Date().toISOString(), vitestMs: median(n.map((z) => z.vitestMs)), pwMs: median(n.map((z) => z.pwMs)), laeufe: n.map((z) => ({ t: z.t, vitestMs: z.vitestMs, pwMs: z.pwMs, cpuFremd: z.last.cpuFremd })) };
}
/** One line for referenz.jsonl from the inner result and the lock wait. */
export function referenzZeile({ innen, warteMs, baum, gesamtMs, schreiber }) {
  return {
    t: innen.t,
    baum,
    vitestMs: innen.vitestOk ? innen.vitestMs : null,
    pwMs: innen.pwOk ? innen.pwMs : null,
    warteMs,
    gesamtMs,
    bericht: innen.bericht,
    ok: !!(innen.vitestOk && innen.pwOk),
    last: innen.last,
    schreiber,
  };
}

// ------------------------------------------------------------------------------------------------ IO
/** The main working tree (git's common directory), so a call from a work tree measures the same test build. */
function hauptbaum() {
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: REPO, encoding: 'utf8' }).trim();
    return path.resolve(REPO, common, '..');
  } catch {
    return REPO;
  }
}
const jsonl = (file) =>
  fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      })
    : [];
/** A load writer running now: a .jsonl under .werkstatt/last/ (not referenz.jsonl) changed within 90 s and not ended. */
function laufenderSchreiber(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl') && x !== 'referenz.jsonl')) {
    const p = path.join(dir, f);
    if (Date.now() - fs.statSync(p).mtimeMs > SCHREIBER_FRISCH_MS) continue;
    const last = jsonl(p).pop();
    if (last && !last.ende) return path.relative(path.dirname(path.dirname(dir)), p).replace(/\\/g, '/');
  }
  return null;
}
const lauf = (cmd, args, opts) =>
  new Promise((resolve) => {
    const c = spawn(cmd, args, { stdio: 'inherit', windowsHide: true, ...opts });
    c.on('exit', (code) => resolve({ code: code ?? 1, pid: c.pid }));
    c.on('error', () => resolve({ code: 1, pid: c.pid }));
  });

/** Inside the lock: Vitest (timed, with the load window), then Playwright (duration from its report). Writes `ergebnis`. */
async function innen(ergebnis) {
  const baum = hauptbaum();
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(/[: ]/g, '-');
  const bericht = path.join('.werkstatt', 'last', 'pw', `${stamp}-referenz.json`);
  fs.mkdirSync(path.join(baum, '.werkstatt', 'last', 'pw'), { recursive: true });
  const fenster = lastFenster({ repo: baum });
  await fenster.start();
  const t = new Date().toISOString();
  const t0 = performance.now();
  const v = await lauf(process.execPath, [path.join(baum, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...REFERENZ_VITEST], { cwd: baum, env: { ...process.env, VITEST_WORKERS: '1' } });
  const vitestMs = Math.round(performance.now() - t0);
  const last = await fenster.ende();
  const p = await lauf(process.execPath, [path.join(baum, 'scripts', 'test-web.mjs'), REFERENZ_PW.spec, '--grep', REFERENZ_PW.grep, `--project=${REFERENZ_PW.projekt}`], {
    cwd: baum,
    env: { ...process.env, PW_WORKERS: '1', APP_TEST_PORT: String(PORT), PW_BERICHT: bericht },
  });
  let pw = { pwMs: null, ok: false };
  try {
    pw = berichtDauer(JSON.parse(fs.readFileSync(path.join(baum, bericht), 'utf8')));
  } catch {
    // no report: the Playwright part failed before it wrote one
  }
  const out = { t, vitestMs, vitestOk: v.code === 0, pwMs: pw.pwMs, pwOk: p.code === 0 && pw.ok, bericht: bericht.replace(/\\/g, '/'), last };
  fs.writeFileSync(ergebnis, JSON.stringify(out));
  return out.vitestOk && out.pwOk ? 0 : 1;
}

/** One reference run end to end (test build, measured call through the lock, line). → { code, zeile } */
async function einLauf() {
  const baum = hauptbaum();
  const dir = path.join(baum, '.werkstatt', 'last');
  fs.mkdirSync(dir, { recursive: true });
  // the test build of the main tree, built before and outside the measured call when its stamp changed
  const ex = await import(pathToFileURL(path.join(baum, 'scripts', 'export-test.mjs')).href);
  let aktuell = null;
  try {
    aktuell = JSON.parse(fs.readFileSync(path.join(ex.BASE_DIR, 'aktuell.json'), 'utf8'));
  } catch {
    // no test build yet
  }
  if (!aktuell || aktuell.stempel !== ex.computeStamp().stempel) {
    console.log('Referenz: Testfassung veraltet – baue sie vor der Messung');
    const b = spawnSync(process.execPath, [path.join(baum, 'docs', 'runde12', 'qualitaet', 'pruefen.cjs'), `--max=${BAU_MAX_MIN}`, 'node scripts/export-test.mjs'], { cwd: baum, stdio: 'inherit', windowsHide: true });
    if (b.status !== 0) return { code: b.status ?? 1, zeile: null };
  }
  const merkmal = `referenz-${process.pid}-${Date.now()}`;
  const ergebnis = path.join(dir, `${merkmal}.json`);
  const t0 = performance.now();
  const r = await lauf(process.execPath, [path.join(baum, 'docs', 'runde12', 'qualitaet', 'pruefen.cjs'), `--max=${MAX_MIN}`, `node scripts/messung/referenz.mjs --innen .werkstatt/last/${merkmal}.json`], { cwd: baum });
  const dauer = Math.round(performance.now() - t0);
  let innenErg = null;
  try {
    innenErg = JSON.parse(fs.readFileSync(ergebnis, 'utf8'));
  } catch {
    // the inner run did not finish (lock, memory, upper limit)
  }
  fs.rmSync(ergebnis, { force: true });
  if (!innenErg) {
    console.error(`Referenz: kein Ergebnis (pruefen.cjs Ausgang ${r.code})`);
    return { code: r.code || 1, zeile: null };
  }
  const warteMs = sperrWarten(jsonl(path.join(baum, '.werkstatt', 'sperren', 'protokoll.jsonl')), { pid: r.pid, merkmal });
  const zeile = referenzZeile({ innen: innenErg, warteMs, baum: baum.replace(/\\/g, '/'), gesamtMs: warteMs != null ? dauer - warteMs : dauer, schreiber: laufenderSchreiber(dir) });
  fs.appendFileSync(path.join(dir, 'referenz.jsonl'), JSON.stringify(zeile) + '\n');
  const s = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);
  console.log(`Referenz: Vitest ${s(zeile.vitestMs)} · Playwright ${s(zeile.pwMs)} · Sperre und Speicher ${s(warteMs)} · CPU ${zeile.last ? `${zeile.last.cpu} % (fremd ${zeile.last.cpuFremd} %)` : '–'}${zeile.ok ? '' : ' · NICHT OK'}`);
  return { code: zeile.ok ? 0 : 1, zeile };
}

async function main(argv) {
  const i = argv.indexOf('--innen');
  if (i >= 0) return innen(path.resolve(hauptbaum(), argv[i + 1]));
  const unbekannt = argv.filter((a) => a !== '--bezug');
  if (unbekannt.length) {
    console.error(`unbekannte Option ${unbekannt[0]}; Aufruf: node scripts/messung/referenz.mjs [--bezug]`);
    return 2;
  }
  if (!argv.includes('--bezug')) return (await einLauf()).code;
  const zeilen = [];
  for (let k = 0; k < BEZUG_VERSUCHE; k++) {
    const { code, zeile } = await einLauf();
    if (zeile) zeilen.push(zeile);
    if (code >= 2 && !zeile) return code;
    const bezug = bezugAusLaeufen(zeilen);
    if (bezug) {
      fs.writeFileSync(path.join(hauptbaum(), '.werkstatt', 'last', 'bezug.json'), JSON.stringify(bezug, null, 1) + '\n');
      console.log(`Bezug ruhiger PC: Vitest ${bezug.vitestMs} ms, Playwright ${bezug.pwMs} ms → .werkstatt/last/bezug.json`);
      return 0;
    }
  }
  console.error(`Referenz: keine ${BEZUG_LAEUFE} ruhigen Läufe (fremde CPU höchstens ${BEZUG_FREMD_MAX} %) in ${BEZUG_VERSUCHE} Versuchen`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`Referenz: Fehler: ${e.message}`);
      process.exit(1);
    },
  );
}
