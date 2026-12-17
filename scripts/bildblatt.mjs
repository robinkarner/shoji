// Picture sheet („Bildblatt“, N187; docs/runde13/n187/SPEZ.md §10, GEMEINSAM „Gestaltung“): whole views of the test build with
// the demo data, in Chrome WITH real scroll bars (Playwright starts Chrome with --hide-scrollbars, which hid R9 from every agent
// picture: L-94), one picture per state, width and scheme, and one contact sheet per view.
//
//   npm run bildblatt -- [--stand <name>] [--schritt <werkstatt>] [--breiten 1440,390] [--zustaende Z1,Z2] [--schemas dark,light]
//                        [--alle] [--vergleich <stand>] [--r9] [--nur-bogen] [--max <min>] [--voll] [--parallel <n>]
//                        [<ansichten> | seiten]
//
// - --voll (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirement 2): the test profile „voll“ (`?seed=voll`,
//   src/core/store/seedVoll.ts) instead of the demo data – the rows VOLL_STATES of the table (every view, every panel, each
//   panel scrolled page by page to its end: `<key>s2`, `<key>s3` …, from its top `<key>s1` first where the app kept an offset; a
//   panel still not at its end after its own page count is a failure „Ende nicht erreicht“, R14-GF12-B1), in every width including
//   the real formats (1366×1024 and 1024×1366 touch, 844×390, 744 touch, 600 with a mouse), dark, at 1440 and 390 also light. The test build is served without
//   the demo marker (scripts/serve-static.mjs --hmr-stub); each browser context loads the profile once. Default views: the five
//   views, the settings and an item's page. Stand default „voll-<time>“, 4 contexts at a time (--parallel).
// - --parallel <n>: so many contexts (width × scheme) at a time (default 1, with --voll 4).
// - Vorbereitung Lauf r27 (Auftrag runde14-1.1-grundlagen „Vor dem Start“ 9; GEMEINSAM „Gestaltung“, „Bildblatt“, and „Gebrauch“):
//   the width 2560 × 1440 is a required width (Z1 and Z2 dark like every width); the state Zv (the board past its load edge, GP-04,
//   and the calendar from there, GP-11) at 1440 and 1180t dark, each row in a fresh browser context of its own (StateRow.ownContext:
//   the calendar shows its default mode, not the „Stunden“ an earlier row left); the rows „R“ (Z1 and Z2 of the data profile: R1
//   rest, R2 an element chosen) with the test profile „robin“ (`?seed=robin`, src/core/store/seedRobin.ts: 4 columns, few elements,
//   an empty week) in the board, calendar, day plan and pinboard at 2560, 1920, 1440 and 1180t dark, at 1440 also light – in a
//   browser context of their own after the demo data's rows (StateRow.widths, StateRow.profile). `--zustaende R` or
//   `--zustaende Zv` takes only them.
//
// - States: the one table tests/web/gestaltungZustaende.ts (the guard spec reads it too); a state a device lacks is listed with
//   its reason in bildblatt.json. Views: wochenboard, kalender, pinnwand, dateien (default), or `seiten` (einstellungen, abgleich,
//   element, dokument) or any of their names.
// - Scope by default (GEMEINSAM „Gestaltung“): Z1 and Z2 (Z2b) in every width dark, at 1440 and 390 also light; Z3 to Z6 at 1440
//   dark. --breiten, --zustaende, --schemas narrow or widen it, --alle takes every state, width and scheme.
// - Pictures: .werkstatt/<schritt>/bildblatt/<stand>/<ansicht>-<zustand>-<breite>-<schema>.png (default schritt „bildblatt“,
//   default stand the time); contact sheets kontaktbogen-<ansicht>.png beside them: per row one state, per column a width and
//   scheme, with --vergleich <stand> each cell as „vorher | nachher“, Robin's pictures and the mock-up of the view in the head.
//   --nur-bogen draws the contact sheets again from the pictures already there. --kopf <ansicht>=<pfad>[,<pfad>] (repeatable,
//   r14-fo R14-FO-G6) puts a step's own mock-up (its SPEZ's Attrappe) beside them in that view's head.
// - Safe area (r14-fo, R14-FO-G6): a real format with a notch (SAFE_AREAS, the iPhone across 844q: 47/47/21) is taken with it.
// - --r9: the close-ups of R9 (SPEZ §8.1 and §9 A15): the board at 1440 and 1920 × device scale 1, 1.25 and 1.5, the title field of
//   „Angebot präsentieren“, „Team-Runde“ and „Kino mit Tim“ open – r9-<breite>-dpr<s>-<titel>.png and r9.json with the field's
//   client and scroll height.
// - How: under the lock of scripts/pruefen.cjs (holdForScript, like test-web.mjs); the test build is brought up to
//   date (scripts/export-test.mjs) and served by scripts/serve-werbung.mjs --hmr-stub --neu on port 8111 (a development export
//   reloads without the HMR stub, R13-AD1-B3; --neu loads the demo data fresh in each new browser context); every context is
//   fresh (own browser data, nothing on 8082/8086). Upper limit --max (default 30 min), then everything stops with exit 124 – the
//   report is written first (r14-pr2). Exit 1 when a step failed (bildblatt.json lists it), 0 otherwise.
// - Runs (r14-pr2, QW-13): a sheet estimated above 15 min (scripts/bildblatt-teile.mjs; `--alle` always) goes in several runs of this
//   script one after another under the same lock, each with some contexts (width × scheme, `--kontexte`), its own upper limit of
//   25 min (--max names it then) and its report part bildblatt-teil-<n>.json; then this run merges them into bildblatt.json and draws
//   the contact sheets once. `--alle` takes 3 contexts at a time unless --parallel says otherwise.
// - The mouse parks on an empty spot of the top bar before each picture (parkPointer, r14-pr2 P20), not on the view's content.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from '@playwright/test';

import { demoMarker, loadFullProfile, loadRobinProfile, missingFor, noDemoMarker, mobileOf, openRow, PAGES, panelSideSwitch, parkPointer, STATES, stepsFor, touchOf, VIEWS, VOLL_STATES, WIDTHS } from '../tests/web/gestaltungZustaende.ts';
import { schaetzeMinuten, TEIL_MAX_MIN, teileBildblatt, vereineBerichte } from './bildblatt-teile.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);
const sperre = require('../scripts/pruefen.cjs');
/**
 * The picture sheet's own port (CLAUDE.md „Ports und Dev-Server“). BILDBLATT_PORT overrides it when a leftover server of an
 * earlier step still holds 8111 (Sammelrunde 1.1-M: R14-KG1-B2, R14-KG2-B2 and R14-ZE-B5 lacked pictures for that reason).
 */
export const PORT = Number(process.env.BILDBLATT_PORT ?? 8111);
const BASE = `http://localhost:${PORT}`;
const SCHEMES = ['dark', 'light'];
const SCHEME_NAME = { dark: 'dunkel', light: 'hell' };

/** Robin's pictures and the mock-up per view (head of the contact sheet). */
const REFERENCES = {
  // r13-gk3: the day plan (SPEZ N187 §5)
  tagesplan: ['docs/runde13/n187/attrappe/tagesseite-1440.png', 'docs/runde13/n187/attrappe/tagesseite-390-dunkel.png'],
  wochenboard: ['docs/runde12/robin-bilder/N187-5.png', 'docs/runde12/robin-bilder/N187-8.png', 'docs/runde13/n187/attrappe/w-1440-dunkel-seitenleiste.png', 'docs/runde13/n187/attrappe/w-1440-hell-seitenleiste.png'],
  kalender: ['docs/runde12/robin-bilder/N187-6.png', 'docs/runde12/robin-bilder/N187-7.webp', 'docs/runde13/n187/attrappe/k-1440-dunkel.png', 'docs/runde13/n187/attrappe/k-1440-dunkel-seitenleiste.png'],
  pinnwand: ['docs/runde13/n187/attrappe/pinnwand-gewaehlt-1440.png', 'docs/runde13/n187/attrappe/pinnwand-820-ipad.png'],
  dateien: ['docs/runde13/n187/attrappe/editor-1440-dunkel.png', 'docs/runde13/n187/attrappe/menue-editor-1440.png'],
};

/**
 * r14-fo (R14-FO-G6): the safe area of a real format – the iPhone across (844 × 390) has its notch on a side (47 px left and right)
 * and the home indicator (21 px below; Ansatz A, N235). Chrome sets it through the DevTools protocol
 * (Emulation.setSafeAreaInsetsOverride; env(safe-area-inset-*) and react-native-safe-area-context read it), so the pictures show
 * what the phone shows (requirement 5 of FO) instead of controls up to the screen's edge.
 */
export const SAFE_AREAS = { '844q': { top: 0, left: 47, right: 47, bottom: 21 } };

/** The R9 cards (demo data set): id and file name part. */
const R9_CARDS = [
  { id: 'el-a+1b', name: 'Angebot_praesentieren', title: 'Angebot präsentieren' },
  { id: 'el-team-runde', name: 'Team-Runde', title: 'Team-Runde' },
  { id: 'el-kino', name: 'Kino_mit_Tim', title: 'Kino mit Tim' },
];

export function parseArgs(argv) {
  const out = { stand: null, schritt: 'bildblatt', breiten: null, zustaende: null, schemas: null, alle: false, vergleich: null, r9: false, nurBogen: false, max: null, views: [], voll: false, parallel: null, kopf: {}, teil: null, kontexte: null };
  const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--stand') out.stand = argv[++i];
    else if (a === '--schritt') out.schritt = argv[++i];
    else if (a === '--breiten') out.breiten = list(argv[++i]);
    else if (a === '--zustaende') out.zustaende = list(argv[++i]);
    else if (a === '--schemas') out.schemas = list(argv[++i]).map((s) => (s === 'dunkel' ? 'dark' : s === 'hell' ? 'light' : s));
    else if (a === '--alle') out.alle = true;
    else if (a === '--vergleich') out.vergleich = argv[++i];
    else if (a === '--r9') out.r9 = true;
    else if (a === '--nur-bogen') out.nurBogen = true;
    else if (a === '--max') out.max = Number(argv[++i]);
    else if (a === '--voll') out.voll = true;
    else if (a === '--parallel') out.parallel = Number(argv[++i]);
    // r14-pr2: one run of a split sheet (set by the run that splits it): its number „n/m“ and its contexts „<breite>-<schema>,…“
    else if (a === '--teil') out.teil = String(argv[++i] ?? '');
    else if (a === '--kontexte') out.kontexte = list(argv[++i]);
    else if (a === '--kopf') {
      // r14-fo (R14-FO-G6): a step's own mock-up in the head of a view's sheet – `<ansicht>=<pfad>[,<pfad>…]`, repeatable
      const [view, paths] = String(argv[++i] ?? '').split('=');
      if (!view || !paths) throw new Error('--kopf braucht <ansicht>=<pfad>[,<pfad>]');
      out.kopf[view] = [...(out.kopf[view] ?? []), ...list(paths)];
    } else if (a === 'seiten') out.views.push(...PAGES);
    else if ([...VIEWS, ...PAGES].includes(a)) out.views.push(a);
    else throw new Error(`Unbekannte Angabe: ${a}`);
  }
  if (!out.stand) out.stand = `${out.voll ? 'voll-' : ''}${new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(/[: ]/g, '-')}`;
  if (out.parallel === null) out.parallel = out.voll ? 4 : out.alle ? 3 : 1;
  if (!(Number.isInteger(out.parallel) && out.parallel >= 1 && out.parallel <= 8)) throw new Error('--parallel braucht 1 bis 8');
  if (out.teil !== null && !/^\d+\/\d+$/.test(out.teil)) throw new Error(`--teil braucht <n>/<m>: ${out.teil}`);
  if (!/^[\w.-]+$/.test(out.stand)) throw new Error(`--stand nur mit Buchstaben, Ziffern, Punkt, Strich: ${out.stand}`);
  if (!/^[\w./-]+$/.test(out.schritt) || out.schritt.includes('..')) throw new Error(`--schritt ist ein Ordner unter .werkstatt: ${out.schritt}`);
  for (const b of out.breiten ?? []) if (!WIDTHS.some((w) => w.key === b)) throw new Error(`Unbekannte Breite ${b} (${WIDTHS.map((w) => w.key).join(', ')})`);
  for (const s of out.schemas ?? []) if (!SCHEMES.includes(s)) throw new Error(`Unbekanntes Schema ${s} (dark, light)`);
  if (out.max !== null && !(out.max > 0)) throw new Error('--max braucht Minuten > 0');
  if (out.views.length === 0 && !out.r9) out.views = out.voll ? [...VIEWS, 'einstellungen', 'element'] : [...VIEWS];
  return out;
}

/**
 * Whether a row (state) is taken at a width and scheme: the default scope of GEMEINSAM „Gestaltung“ or the options. The real
 * formats (Width.extra, r14-gf12) only with --voll, --alle or named in --breiten; with --voll every width dark, at 1440 and 390
 * the rows „V“ also light.
 */
export function inScope(opts, row, width, scheme) {
  if (opts.zustaende && !opts.zustaende.some((z) => row.state === z || row.state.startsWith(z))) return false;
  if (opts.breiten && !opts.breiten.includes(width.key)) return false;
  if (opts.schemas && !opts.schemas.includes(scheme)) return false;
  if (width.extra && !opts.voll && !opts.alle && !opts.breiten) return false;
  if (opts.alle) return true;
  if (opts.voll) return !!opts.schemas || scheme === 'dark' || (row.state === 'V' && (width.key === '1440' || width.key === '390'));
  // the default scope, each part only where the options left it open: Z1 and Z2 in every width dark, at 1440 and 390 also light;
  // the later states at 1440 dark. Vorbereitung r27: a row with its own widths (Zv; the profile „Robin“, light at 1440 like Z1
  // and Z2) only there
  const early = /^Z[12]/.test(row.state) || !!row.profile;
  const widthOk = !!opts.breiten || (row.widths ? row.widths.includes(width.key) : early || width.key === '1440');
  const schemeOk = !!opts.schemas || scheme === 'dark' || (early && (width.key === '1440' || width.key === '390'));
  return widthOk && schemeOk;
}

const outDir = (opts, stand = opts.stand) => join(REPO, '.werkstatt', opts.schritt, 'bildblatt', stand);
const say = (s) => console.log(`[bildblatt ${new Date().toLocaleTimeString('de-AT')}] ${s}`);

/** The folder of the current test build (scripts/export-test.mjs keeps the pointer aktuell.json). */
function testBuild() {
  const run = spawnSync(process.execPath, [join(REPO, 'scripts', 'export-test.mjs')], { cwd: REPO, stdio: 'inherit', env: process.env });
  if (run.status !== 0) throw new Error(`Testfassung nicht gebaut (Ausgang ${run.status})`);
  const pointer = JSON.parse(readFileSync(join(REPO, '.werkstatt', 'export-test', 'aktuell.json'), 'utf8'));
  const dir = join(REPO, '.werkstatt', 'export-test', String(pointer.ordner));
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`Testfassung ohne index.html: ${dir}`);
  return { dir, commit: pointer.commit, geaendert: pointer.geaendert ?? [] };
}

async function startServer(dir, voll) {
  // r14-gf12: the profile „voll“ comes from the address, the demo marker would load the demo data over it – the plain server
  const args = voll ? [join(REPO, 'scripts', 'serve-static.mjs'), '--dir', dir, '--port', String(PORT), '--hmr-stub'] : [join(REPO, 'scripts', 'serve-werbung.mjs'), '--dir', dir, '--port', String(PORT), '--hmr-stub', '--neu'];
  const server = spawn(process.execPath, args, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APP_NO_BROWSER: '1' } });
  let output = '';
  server.stdout.on('data', (d) => (output += d));
  server.stderr.on('data', (d) => (output += d));
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error(`Server auf ${PORT} beendet: ${output.trim()}`);
    try {
      const r = await fetch(`${BASE}/`);
      if (r.ok) return server;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  server.kill();
  throw new Error(`Server auf ${PORT} startet nicht: ${output.trim()}`);
}

function contextOptions(width, scheme, scale = 1) {
  return {
    baseURL: BASE,
    viewport: { width: width.width, height: width.height },
    deviceScaleFactor: scale,
    hasTouch: touchOf(width),
    isMobile: mobileOf(width),
    colorScheme: scheme,
    locale: 'de-AT',
    timezoneId: 'Europe/Vienna',
  };
}

/**
 * A fresh page of the context with the demo marker (not with --voll and not for the rows of the profile „Robin“: `voll` true) and
 * the row's panel side; console errors are collected.
 */
async function newPage(context, row, errors, voll = false, width = undefined) {
  const page = await context.newPage();
  // R14-FO-G6: the format's safe area before the app loads (its insets come with the first frame)
  const safe = width ? SAFE_AREAS[width.key] : undefined;
  if (safe) {
    try {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: safe });
    } catch (e) {
      errors.push(`sichere Ränder nicht gesetzt (${width.key}): ${e.message}`);
    }
  }
  if (!voll) await demoMarker(page);
  if (row?.panelSide) await panelSideSwitch(page, row.panelSide);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return page;
}

/**
 * r14-gf12 (requirement 2 „ganz gescrollt“): the tallest scroll box at or under `area` one page further (85 % of its height). Returns
 * whether it moved, how many pages the box has in all (from scrollHeight and clientHeight before the step, R14-GF12-B1: the loop
 * needs no fixed limit) and whether it stands at its end now. The pictures of a panel follow it page by page.
 */
async function scrollPage(area) {
  return area.evaluate((root) => {
    const boxes = [root, ...root.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
    const box = boxes.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] ?? document.scrollingElement;
    if (!box) return { moved: false, pages: 1, atEnd: true };
    const step = Math.max(1, Math.round(box.clientHeight * 0.85));
    const pages = 1 + Math.ceil(Math.max(0, box.scrollHeight - box.clientHeight) / step);
    const end = () => box.scrollTop + box.clientHeight >= box.scrollHeight - 1;
    if (end()) return { moved: false, pages, atEnd: true };
    const before = box.scrollTop;
    box.scrollTop += step;
    return { moved: box.scrollTop !== before, pages, atEnd: end() };
  });
}

/**
 * r14-gf3: the same box back to its top; true when it was not there. A panel the app reuses keeps its offset (the details of the
 * task after the appointment's open where the appointment's ended) – its pages then start from the top (`<key>s1`).
 */
async function scrollTop(area) {
  return area.evaluate((root) => {
    const boxes = [root, ...root.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
    const box = boxes.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] ?? document.scrollingElement;
    if (!box || box.scrollTop <= 0) return false;
    box.scrollTop = 0;
    return true;
  });
}

/**
 * R14-GF12-B1: at most so many pages of one panel – far above any panel (the details at 844 × 390 need about 12), it only ends a
 * box that grows while it scrolls (a list that loads more); such a run is reported as „Ende nicht erreicht“.
 */
const MAX_PANEL_PAGES = 40;

/** Runs `jobs` with at most `n` at a time (the picture sheet's contexts, --parallel). */
async function pool(jobs, n) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (next < jobs.length) await jobs[next++]();
  }));
}

/**
 * r14-pr2: the contexts of a sheet in order (width × scheme with its rows): `key` „<breite>-<schema>“ (the value of --kontexte) and
 * `pictures`, the number of main pictures (scripts/bildblatt-teile.mjs plans the runs from it).
 */
export function planContexts(opts) {
  const table = opts.voll ? VOLL_STATES : STATES;
  const out = [];
  for (const width of WIDTHS) {
    for (const scheme of SCHEMES) {
      // r14-pr2: a state of a finger (touchOnly) only where the width has touch – 600 is the phone's layout with a mouse
      const rows = table.filter((r) => opts.views.includes(r.view) && r.devices.includes(width.device) && (!r.touchOnly || touchOf(width)) && inScope(opts, r, width, scheme));
      if (rows.length === 0) continue;
      out.push({ key: `${width.key}-${scheme}`, width, scheme, rows, pictures: rows.reduce((n, r) => n + stepsFor(r, width.device).length, 0) });
    }
  }
  return out;
}

async function takeViews(browser, opts, report) {
  const dir = outDir(opts);
  const jobs = planContexts(opts)
    .filter((c) => !opts.kontexte || opts.kontexte.includes(c.key))
    .map((c) => () => takeContext(browser, opts, report, dir, c.width, c.scheme, c.rows));
  await pool(jobs, opts.parallel);
  for (const view of opts.views) for (const device of ['maus', 'touch', 'handy']) for (const m of missingFor(view, device)) report.fehlend.push({ ansicht: view, geraet: device, ...m });
  // r14-pr2: the states of a finger at a width of their device with a mouse (600)
  const table = opts.voll ? VOLL_STATES : STATES;
  for (const width of WIDTHS.filter((w) => !touchOf(w))) {
    for (const r of table.filter((row) => row.touchOnly && opts.views.includes(row.view) && row.devices.includes(width.device))) {
      report.fehlend.push({ ansicht: r.view, geraet: `${width.device} mit Maus (${width.key})`, state: r.state, reason: r.missing ?? 'nur am Touch' });
    }
  }
}

/**
 * One context (width × scheme). Vorbereitung r27: the rows of the profile „Robin“ (row.profile) after the others in a browser
 * context of their own – the profile replaces the context's demo data; a row with ownContext (Zv) each in a fresh context of its
 * own before them, so nothing an earlier row chose (the calendar's mode or span) reaches its picture.
 */
export function contextGroups(opts, rows) {
  if (opts.voll) return [rows];
  // r14-gl5 Sammelrunde (R14-GL5-G3): a row of its own context may carry a profile (Zv with the profile „Robin“) – takeRows loads it
  const own = rows.filter((r) => r.ownContext).map((r) => [r]);
  return [rows.filter((r) => !r.profile && !r.ownContext), ...own, rows.filter((r) => r.profile === 'robin' && !r.ownContext)].filter((g) => g.length);
}

async function takeContext(browser, opts, report, dir, width, scheme, rows) {
  for (const group of contextGroups(opts, rows)) await takeRows(browser, opts, report, dir, width, scheme, group);
}

/** Rows in one browser context: a profile first (--voll: „voll“; rows „R“: „robin“), then each row on a fresh page. */
async function takeRows(browser, opts, report, dir, width, scheme, rows) {
  const context = await browser.newContext(contextOptions(width, scheme));
  try {
    const profile = opts.voll ? 'voll' : rows[0].profile;
    // the profile „Robin“ on the demo server: its marker off for the whole context (else every load brings the demo data back)
    if (profile === 'robin') await noDemoMarker(context);
    if (profile) {
      const page = await context.newPage();
      try {
        if (profile === 'voll') await loadFullProfile(page);
        else await loadRobinProfile(page);
      } catch (e) {
        // the profile „Robin“ not loaded: its rows fail with the reason, the other contexts go on
        if (profile === 'voll') throw e;
        const fehler = `Profil „${profile}“ nicht geladen: ${String(e?.message ?? e).split('\n')[0]}`;
        for (const row of rows) report.fehler.push({ ansicht: row.view, zustand: row.state, breite: width.key, schema: scheme, fehler });
        say(`FEHLER ${width.key} ${scheme}: ${fehler}`);
        await page.screenshot({ path: join(dir, `FEHLER-profil-${profile}-${width.key}-${SCHEME_NAME[scheme]}.png`) }).catch(() => {});
        return;
      } finally {
        await page.close();
      }
    }
    for (const row of rows) {
      const errors = [];
      // a page without the demo marker for a profile's rows (--voll, rows „R“)
      const page = await newPage(context, row, errors, opts.voll || !!row.profile, width);
      const ctx = { page, device: width.device, touch: touchOf(width) };
      try {
        await openRow(page, row);
        for (const step of stepsFor(row, width.device)) {
          const name = `${row.view}-${step.key}-${width.key}-${SCHEME_NAME[scheme]}.png`;
          try {
            await step.run(ctx);
            // r13-gk4: a step that holds a pull (the tool „Pfeil“) keeps the mouse where it is – the draft follows the pointer;
            // r14-pr2 (P20): else it parks on an empty spot of the top bar (at the left edge it lit up the calendar's „Mittags.“)
            if (!step.keepPointer) await parkPointer(page).catch(() => {});
            await page.screenshot({ path: join(dir, name) });
            report.bilder.push({ datei: name, ansicht: row.view, zustand: step.key, titel: step.title, breite: width.key, schema: scheme });
            say(`${name}`);
            // r14-gf12: the panel page by page to its end (R14-GF12-B1: as many pages as the box has, at most MAX_PANEL_PAGES)
            // (a panel that the device does not open – the pinboard's details at the touch – has nothing to scroll)
            const area = step.scroll ? step.scroll(ctx) : null;
            if (area && (await area.count()) > 0) {
              if (await scrollTop(area)) {
                await page.waitForTimeout(250);
                const top = `${row.view}-${step.key}s1-${width.key}-${SCHEME_NAME[scheme]}.png`;
                await page.screenshot({ path: join(dir, top) });
                report.bilder.push({ datei: top, ansicht: row.view, zustand: `${step.key}s1`, titel: `${step.title} (Seite 1, von oben)`, breite: width.key, schema: scheme });
              }
              let limit = MAX_PANEL_PAGES;
              let ended = false;
              for (let n = 2; n <= limit; n++) {
                const r = await scrollPage(area);
                // the box's own count (one page more for rounding and late layout), measured before the first step
                if (n === 2) limit = Math.min(MAX_PANEL_PAGES, r.pages + 1);
                if (!r.moved) {
                  ended = true;
                  break;
                }
                await page.waitForTimeout(250);
                const more = `${row.view}-${step.key}s${n}-${width.key}-${SCHEME_NAME[scheme]}.png`;
                await page.screenshot({ path: join(dir, more) });
                report.bilder.push({ datei: more, ansicht: row.view, zustand: `${step.key}s${n}`, titel: `${step.title} (Seite ${n})`, breite: width.key, schema: scheme });
                if (r.atEnd) {
                  ended = true;
                  break;
                }
              }
              if (!ended) {
                const msg = `Ende nicht erreicht: die Fläche ist nach ${limit} Seiten noch nicht zu Ende (wächst sie beim Blättern?)`;
                report.fehler.push({ datei: name, ansicht: row.view, zustand: step.key, fehler: msg });
                say(`FEHLER ${name}: ${msg}`);
              }
            }
            if (step.after) await step.after(ctx);
          } catch (e) {
            // r14-pr2: the call log too (what Playwright waited for: covered, not stable …), not only the first line
            const lines = String(e?.message ?? e).split('\n');
            report.fehler.push({ datei: name, ansicht: row.view, zustand: step.key, fehler: lines[0], einzelheiten: lines.slice(1, 12).map((l) => l.trim()).filter(Boolean) });
            say(`FEHLER ${name}: ${String(e?.message ?? e).split('\n')[0]}`);
            // what the page showed when the step failed (beside the pictures, never in a contact sheet)
            await page.screenshot({ path: join(dir, `FEHLER-${name}`) }).catch(() => {});
          }
        }
      } catch (e) {
        report.fehler.push({ ansicht: row.view, zustand: row.state, breite: width.key, schema: scheme, fehler: String(e?.message ?? e).split('\n')[0] });
        say(`FEHLER ${row.view} ${row.state} ${width.key} ${scheme}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(dir, `FEHLER-${row.view}-${row.state}-${width.key}-${SCHEME_NAME[scheme]}.png`) }).catch(() => {});
      } finally {
        if (errors.length) report.seitenfehler.push({ ansicht: row.view, zustand: row.state, breite: width.key, schema: scheme, fehler: errors });
        await page.close();
      }
    }
  } finally {
    await context.close();
  }
}

/** R9 close-ups: the board's title field of three appointments at 1440 and 1920 × device scale 1, 1.25 and 1.5. */
async function takeR9(browser, opts, report) {
  const dir = outDir(opts);
  const board = STATES.find((r) => r.view === 'wochenboard' && r.state === 'Z1');
  for (const w of [1440, 1920]) {
    const width = WIDTHS.find((x) => x.key === String(w));
    for (const scale of [1, 1.25, 1.5]) {
      const context = await browser.newContext(contextOptions(width, 'dark', scale));
      try {
        for (const card of R9_CARDS) {
          const errors = [];
          const page = await newPage(context, board, errors);
          const name = `r9-${w}-dpr${scale}-${card.name}.png`;
          try {
            await openRow(page, board);
            const el = page.locator(`[data-tabscene="active"] [data-itemid="${card.id}"][data-inline="1"]`).first();
            await el.scrollIntoViewIfNeeded();
            await el.click({ position: { x: 24, y: 10 } });
            const field = page.locator('[data-tabscene="active"] textarea[aria-label="Titel bearbeiten"]').first();
            await field.waitFor({ state: 'visible', timeout: 15_000 });
            await page.waitForTimeout(700);
            const m = await field.evaluate((t) => ({ client: t.clientHeight, scroll: t.scrollHeight, hoehe: t.getBoundingClientRect().height, overflowY: getComputedStyle(t).overflowY }));
            const box = await el.boundingBox();
            await page.screenshot({ path: join(dir, name), clip: { x: Math.max(0, box.x - 16), y: Math.max(0, box.y - 16), width: box.width + 32, height: box.height + 32 } });
            report.r9.push({ datei: name, breite: w, skalierung: scale, titel: card.title, ...m, gleich: m.client === m.scroll });
            say(`${name} client ${m.client} / scroll ${m.scroll}`);
          } catch (e) {
            report.fehler.push({ datei: name, fehler: String(e?.message ?? e).split('\n')[0] });
            say(`FEHLER ${name}: ${String(e?.message ?? e).split('\n')[0]}`);
          } finally {
            if (errors.length) report.seitenfehler.push({ datei: name, fehler: errors });
            await page.close();
          }
        }
      } finally {
        await context.close();
      }
    }
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** One contact sheet per view: rows = states (steps), columns = width × scheme; with a comparison each cell „vorher | nachher“. */
async function contactSheets(browser, opts) {
  const dir = outDir(opts);
  const other = opts.vergleich ? outDir(opts, opts.vergleich) : null;
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.png') && !f.startsWith('kontaktbogen-')) : [];
  const made = [];
  for (const view of opts.views) {
    const mine = files.filter((f) => f.startsWith(`${view}-`));
    if (mine.length === 0) continue;
    const parse = (f) => {
      // Z… the demo data's states, V… the profile „voll“ (r14-gf12), R… the profile „Robin“ (Vorbereitung r27)
      const m = f.slice(view.length + 1, -4).match(/^([ZVR]\w+)-(\w+)-(dunkel|hell)$/);
      return m ? { step: m[1], width: m[2], scheme: m[3], file: f } : null;
    };
    const items = mine.map(parse).filter(Boolean);
    const steps = [...new Set(items.map((i) => i.step))].sort();
    const order = WIDTHS.flatMap((w) => ['dunkel', 'hell'].map((s) => `${w.key}-${s}`));
    const cols = order.filter((c) => items.some((i) => `${i.width}-${i.scheme}` === c));
    const rel = (p) => relative(dir, p).split('\\').join('/');
    const refs = [...(REFERENCES[view] ?? []), ...(opts.kopf?.[view] ?? [])].map((p) => resolve(REPO, p)).filter((p) => existsSync(p));
    const cell = (step, col) => {
      const f = `${view}-${step}-${col}.png`;
      const now = existsSync(join(dir, f)) ? `<figure><img src="${esc(f)}"><figcaption>${esc(opts.stand)}</figcaption></figure>` : '<div class="leer">–</div>';
      if (!other) return now;
      const before = existsSync(join(other, f)) ? `<figure><img src="${esc(rel(join(other, f)))}"><figcaption>${esc(opts.vergleich)}</figcaption></figure>` : '<div class="leer">–</div>';
      return `<div class="paar">${before}${now}</div>`;
    };
    const html = `<!doctype html><meta charset="utf-8"><title>Kontaktbogen ${esc(view)}</title><style>
body{margin:16px;font:13px/1.4 'Segoe UI',system-ui,sans-serif;background:#f4f3ef;color:#1d1b17}h1{font-size:18px;margin:0 0 8px}
.refs{display:flex;gap:12px;margin:0 0 16px;align-items:flex-start}.refs figure{margin:0;max-width:420px}.refs img{max-width:420px;max-height:320px;border:1px solid #bbb}
table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px;vertical-align:top}th{background:#e8e6e0;font-weight:600;text-align:left}
td img{display:block;width:${other ? 300 : 380}px;height:auto;border:1px solid #999}figure{margin:0}figcaption{font-size:11px;color:#555}.paar{display:flex;gap:6px}.leer{color:#999}
</style><h1>Kontaktbogen ${esc(view)} · Stand ${esc(opts.stand)}${other ? ` neben ${esc(opts.vergleich)}` : ''}</h1>
<div class="refs">${refs.map((p) => `<figure><img src="${esc(pathToFileURL(p).href)}"><figcaption>${esc(basename(p))}</figcaption></figure>`).join('')}</div>
<table><tr><th>Zustand</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>
${steps.map((s) => `<tr><th>${esc(s)}</th>${cols.map((c) => `<td>${cell(s, c)}</td>`).join('')}</tr>`).join('\n')}</table>`;
    const htmlPath = join(dir, `kontaktbogen-${view}.html`);
    writeFileSync(htmlPath, html);
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto(pathToFileURL(htmlPath).href);
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))));
    const png = join(dir, `kontaktbogen-${view}.png`);
    await page.screenshot({ path: png, fullPage: true });
    await page.close();
    made.push(rel(png));
    say(`Kontaktbogen ${png}`);
  }
  return made;
}

/** Upper limit of a run that is not split (minutes, --max overrides). */
const MAX_MIN = 30;

/** r14-pr2: one run of a split sheet as a command line – its contexts, its number, its limit; the options as resolved here. */
export function argsForPart(opts, { teil, kontexte, max, r9 = false }) {
  const a = ['--stand', opts.stand, '--schritt', opts.schritt, '--parallel', String(opts.parallel), '--max', String(max), '--teil', teil, '--kontexte', kontexte.join(',')];
  if (opts.breiten) a.push('--breiten', opts.breiten.join(','));
  if (opts.zustaende) a.push('--zustaende', opts.zustaende.join(','));
  if (opts.schemas) a.push('--schemas', opts.schemas.join(','));
  if (opts.alle) a.push('--alle');
  if (opts.voll) a.push('--voll');
  if (r9) a.push('--r9');
  return [...a, ...opts.views];
}

/** The report file: a run of a split sheet writes its part, every other run bildblatt.json (--nur-bogen only its contact sheets). */
function writeReport(opts, dir, report) {
  report.ende = new Date().toISOString();
  const json = join(dir, opts.teil ? `bildblatt-teil-${opts.teil.split('/')[0]}.json` : 'bildblatt.json');
  const previous = opts.nurBogen && existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : null;
  writeFileSync(json, JSON.stringify(previous ? { ...previous, kontaktboegen: report.kontaktboegen } : report, null, 1));
}

/**
 * r14-pr2: the sheet in runs (`parts` from teileBildblatt), one after another, each a child process of this script under this run's
 * lock (nested, no waiting) with its own limit; `live.child` is the running one (the limit and a signal end it). Merges the parts'
 * reports into `report`.
 */
async function runParts(opts, parts, report, live) {
  const partMax = opts.max ?? TEIL_MAX_MIN;
  const script = fileURLToPath(import.meta.url);
  const dir = outDir(opts);
  const runs = [];
  for (const [i, keys] of parts.entries()) {
    const teil = `${i + 1}/${parts.length}`;
    say(`── Lauf ${teil}: ${keys.length} Kontexte (${keys.join(', ')}), höchstens ${partMax} min ──`);
    const t0 = Date.now();
    live.child = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, ...argsForPart(opts, { teil, kontexte: keys, max: partMax, r9: opts.r9 && i === parts.length - 1 })], { cwd: REPO, stdio: 'inherit', env: process.env });
    const ausgang = await new Promise((done) => live.child.on('exit', (code, signal) => done(code ?? (signal ? 1 : 0))));
    live.child = null;
    const file = join(dir, `bildblatt-teil-${i + 1}.json`);
    let bericht = null;
    try {
      bericht = existsSync(file) && Date.parse(JSON.parse(readFileSync(file, 'utf8')).start) >= t0 - 1000 ? JSON.parse(readFileSync(file, 'utf8')) : null;
    } catch {
      bericht = null;
    }
    const minuten = (Date.now() - t0) / 60_000;
    runs.push({ teil: i + 1, kontexte: keys, ausgang, minuten, bericht });
    say(`Lauf ${teil}: ${bericht?.bilder?.length ?? 0} Bilder, ${bericht?.fehler?.length ?? 0} Fehler, ${Math.round(minuten * 10) / 10} min (Ausgang ${ausgang})`);
    if (live.stopped) break;
  }
  const merged = vereineBerichte(runs);
  report.testfassung = merged.testfassung ?? report.testfassung;
  delete merged.testfassung;
  Object.assign(report, merged);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const held = await sperre.holdForScript({ cmd: ['node scripts/bildblatt.mjs', ...process.argv.slice(2)].join(' '), quelle: 'bildblatt', cwd: REPO });
  if (!held.ok) process.exit(3);
  const dir = outDir(opts);
  mkdirSync(dir, { recursive: true });
  const report = { stand: opts.stand, start: new Date().toISOString(), optionen: opts, bilder: [], r9: [], fehler: [], seitenfehler: [], fehlend: [], kontaktboegen: [] };
  // r14-pr2: a sheet estimated above TEIL_ZIEL_MIN (`--alle` always) goes in runs; a run of such a sheet never splits again
  const contexts = opts.nurBogen || opts.teil || !opts.views.length ? [] : planContexts(opts);
  const parts = contexts.length ? teileBildblatt(contexts, { parallel: opts.parallel }) : [];
  const split = parts.length > 1;
  const maxMin = split ? parts.length * ((opts.max ?? TEIL_MAX_MIN) + 2) + 10 : (opts.max ?? (opts.teil ? TEIL_MAX_MIN : MAX_MIN));
  held.extendBy(maxMin * 60_000);
  const live = { server: null, child: null, stopped: false };
  const limit = setTimeout(() => {
    console.error(`bildblatt: Obergrenze ${maxMin} min erreicht – abgebrochen`);
    report.fehler.push({ fehler: `Obergrenze ${maxMin} min erreicht – abgebrochen` });
    live.child?.kill();
    live.server?.kill();
    try {
      writeReport(opts, dir, report);
    } catch {
      /* the exit code says it */
    }
    process.exit(124);
  }, maxMin * 60_000);
  limit.unref();
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      live.stopped = true;
      live.child?.kill(sig);
      if (!live.child) process.exit(1);
    });
  }
  let browser;
  try {
    if (split) {
      const pictures = contexts.reduce((n, c) => n + c.pictures, 0);
      say(`${contexts.length} Kontexte, ${pictures} Bilder, geschätzt ${Math.round(schaetzeMinuten(contexts, { parallel: opts.parallel }))} min bei ${opts.parallel} zugleich: ${parts.length} Läufe zu je höchstens ${opts.max ?? TEIL_MAX_MIN} min`);
      // the test build once here; each run finds it current
      const build = testBuild();
      report.testfassung = { ordner: relative(REPO, build.dir), commit: build.commit, geaendert: build.geaendert };
      await runParts(opts, parts, report, live);
    } else if (!opts.nurBogen) {
      const build = testBuild();
      report.testfassung = { ordner: relative(REPO, build.dir), commit: build.commit, geaendert: build.geaendert };
      say(`Testfassung ${relative(REPO, build.dir)} (Commit ${String(build.commit).slice(0, 7)}, ${build.geaendert.length} geänderte Dateien)`);
      live.server = await startServer(build.dir, opts.voll);
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] });
    if (!opts.nurBogen && !split) {
      if (opts.views.length) await takeViews(browser, opts, report);
      if (opts.r9) await takeR9(browser, opts, report);
    }
    // a run of a split sheet leaves the contact sheets to the run that split it (it draws them once from all pictures)
    if (!opts.teil) report.kontaktboegen = await contactSheets(browser, opts);
  } catch (e) {
    report.fehler.push({ fehler: String(e?.stack ?? e) });
    console.error(e);
  } finally {
    if (browser) await browser.close();
    if (live.server) live.server.kill();
    writeReport(opts, dir, report);
    say(`${report.bilder.length} Bilder, ${report.r9.length} Nahaufnahmen, ${report.fehler.length} Fehler, ${report.seitenfehler.length} Seiten mit Konsolenfehlern → ${relative(REPO, dir)}`);
  }
  process.exit(report.fehler.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
