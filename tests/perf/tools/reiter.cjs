// Tab switch (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 9: „Messfassung: Reiterwechsel ×1 ≤ 2 % ausgelassene Frames
// (PROTOKOLL §6c)“): a click on a view in the topbar – Wochenboard → Kalender → Pinnwand → Editor & Dateien → Wochenboard – with
// the rAF logger of lib.cjs from pointerdown to 1 s after the new address. The views stay mounted as tabs (D2): after one
// warm-up round every switch shows an already mounted view, which is the case the user meets all day. Missed frames in % of the
// window (frameStats), long tasks and long animation frames that overlap it.
// LEISTE=offen (r12fs/fs1-hell Anf. 0, Auftrag runde12-feinschliff; the before state for fs5 „Zustand je Ansicht“): before every
// measured switch an element of the current view is chosen and its details are open (click on a card or block right of the
// future panel, outside the measurement; the title editing that the click starts is ended with one Esc). The switch is measured
// the same way whether the panel stays open or closes on the way; each run notes whether the details were open in the new view
// after the landing (`leisteNachher`). Only for the views with targets: VIEWS=board,calendar (the default with LEISTE=offen).
//
// Parameters (environment): BASE (export port 8091–8099; the dev server only for orientation), RUNS (5), CPUS (1; `1,4`),
// SEED (standard seed, 1074 elements), VIEWS (order of the round, first = start: board,calendar,pinnwand,dateien; with
// LEISTE=offen board,calendar), LEISTE (zu | offen), LABEL, PAKET (p15a), OUT.
// Result: tests/perf/web-chrome-<date>-<paket>-reiter[-<label>].json – per target view every run and the median.
//   set BASE=http://localhost:8091 & node tests/perf/tools/reiter.cjs
//   set BASE=http://localhost:8091 & set LEISTE=offen & node tests/perf/tools/reiter.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const SEED = L.env('SEED', L.SEED_STANDARD);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p15a');
const LEISTE = L.env('LEISTE', 'zu');
if (LEISTE !== 'zu' && LEISTE !== 'offen') throw new Error(`LEISTE ${LEISTE} unbekannt (zu, offen)`);
const PANEL_OPEN = LEISTE === 'offen';
/** The views by key: name of the topbar button and the address. */
const VIEW_TABS = {
  board: ['Wochenboard', '/'],
  calendar: ['Kalender', '/calendar'],
  pinnwand: ['Pinnwand', '/pinnwand'],
  dateien: ['Editor & Dateien', '/dateien'],
};
const VIEWS = L.envList('VIEWS', PANEL_OPEN ? 'board,calendar' : 'board,calendar,pinnwand,dateien');
for (const v of VIEWS) {
  if (!VIEW_TABS[v]) throw new Error(`VIEWS: unbekannte Ansicht ${v} (board, calendar, pinnwand, dateien)`);
  if (PANEL_OPEN && v !== 'board' && v !== 'calendar') throw new Error(`LEISTE=offen: nur board und calendar haben Ziele (nicht ${v})`);
}
if (VIEWS.length < 2) throw new Error('VIEWS: mindestens zwei Ansichten');
/** The switches of one round in topbar order, each to a mounted view: from the first view round to it again. */
const ROUTE = [...VIEWS.slice(1), VIEWS[0]].map((key) => ({ key, name: VIEW_TABS[key][0], path: VIEW_TABS[key][1] }));
const START = VIEW_TABS[VIEWS[0]][1];
const LAND_MS = 1000;
const DETAILS = '[data-tabscene="active"] [data-panel="details"]';

async function switchTo(page, name, pathname) {
  await page.locator('[data-tabscene="active"]').getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name, exact: true }).click();
  await page.waitForFunction((p) => location.pathname === p, pathname, { timeout: 15000 });
}

const detailsOpen = (page) => page.evaluate((s) => !!document.querySelector(s), DETAILS);

/** LEISTE=offen: choose an element of `view` and open its details unless they are open already (outside the measurement). */
async function openDetails(page, view) {
  if (await detailsOpen(page)) return { schonOffen: true, ziel: null };
  const list = await L.targetsOf(page, view);
  if (list.length < 1) throw new Error(`LEISTE=offen: ${view} – kein Ziel im Bild`);
  await L.clickAt(page, list[0]);
  await page.waitForSelector(DETAILS, { timeout: 5000 });
  await L.sleep(500); // the glide (≈ 300 ms) is over
  await L.endTitleEditing(page);
  if (!(await detailsOpen(page))) throw new Error(`LEISTE=offen: ${view} – Details nach dem Klick nicht offen`);
  return { schonOffen: false, ziel: list[0].id };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
}

async function main() {
  const browser = await L.launch();
  const result = {
    werkzeug: 'tests/perf/tools/reiter.cjs',
    paket: PAKET,
    base: BASE,
    stand: await L.readStand(BASE),
    viewport: L.FFS.desktop.viewport,
    seed: SEED,
    runs: RUNS,
    ansichten: VIEWS,
    leiste: LEISTE,
    ziel: '×1: höchstens 2 % ausgelassene Frames je Wechsel (Auftrag 15a Anf. 9, PROTOKOLL §6c)',
    methode: PANEL_OPEN
      ? 'LEISTE=offen: vor jedem gemessenen Wechsel ein Element der aktuellen Ansicht gewählt und seine Details offen (Klick auf ein Kasterl bzw. einen Block rechts der künftigen Leiste, außerhalb der Messung; die Titelbearbeitung beendet ein Esc). Gemessen wie ohne Leiste; leisteNachher = Details in der neuen Ansicht nach der Landung offen.'
      : 'Klick auf den Reiter in der Kopfzeile, rAF-Logger ab pointerdown bis 1 s nach der neuen Adresse.',
    ergebnisse: [],
  };
  let failed = false;
  try {
    for (const cpu of CPUS) {
      const S = await L.newSession(browser, L.FFS.desktop);
      const { page } = S;
      if (L.isExport(BASE) || SEED !== L.SEED_STANDARD) await L.loadSeedProd(page, BASE, SEED);
      await L.gotoReady(page, BASE, START);
      await page.mouse.move(700, 500);
      // warm-up: every view mounted once
      for (const { name, path } of ROUTE) {
        await switchTo(page, name, path);
        await L.sleep(800);
      }
      const runs = {};
      let current = VIEWS[0];
      for (let run = 0; run < RUNS; run++)
        for (const { key, name, path } of ROUTE) {
          const before = PANEL_OPEN ? await openDetails(page, current) : null;
          const m = await L.measure(S, () => switchTo(page, name, path), { cpu, landMs: LAND_MS });
          const entry = { missedPct: m.missedPct, missed: m.missed, frames: m.frames, maxFrameMs: m.max, longTasks: m.longTasks, loaf: m.loaf.map((e) => ({ atMs: e.atMs, durMs: e.durMs })), triggerError: m.triggerError };
          if (PANEL_OPEN) Object.assign(entry, { von: current, leisteVorher: true, vorherSchonOffen: before.schonOffen, ziel: before.ziel, leisteNachher: await detailsOpen(page) });
          (runs[name] ??= []).push(entry);
          current = key;
          await L.sleep(300);
        }
      const summary = Object.fromEntries(
        Object.entries(runs).map(([name, list]) => [
          name,
          {
            missedPctMedian: median(list.map((r) => r.missedPct)),
            missedPctMax: Math.max(...list.map((r) => r.missedPct)),
            longTasks: list.map((r) => r.longTasks.length),
            maxFrameMs: Math.max(...list.map((r) => r.maxFrameMs)),
            ...(PANEL_OPEN ? { leisteNachherOffen: list.filter((r) => r.leisteNachher).length, laeufe: list.length } : {}),
          },
        ]),
      );
      result.ergebnisse.push({ cpu, items: await L.countItems(page), errors: S.errors, summary, runs });
      L.log(`×${cpu}`, JSON.stringify(summary));
      await S.context.close();
    }
  } catch (e) {
    failed = true;
    result.fehler = String(e).slice(0, 1000);
    L.log('Abbruch:', result.fehler);
  }
  await browser.close();
  const file = L.writeResult(L.env('OUT', '') || (failed ? L.abortPath(`${PAKET}-reiter`, LABEL) : L.resultPath(`${PAKET}-reiter`, LABEL)), result);
  L.log('Ergebnis:', file);
  if (failed) process.exit(1);
}

main();
