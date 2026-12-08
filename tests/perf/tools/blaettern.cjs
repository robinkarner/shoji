// Paging in the calendar at a production export (r13-w5, Auftrag runde13-wiederholungen Paket W5 Anf. 8 „Ziehen und Blättern im
// Kalender höchstens 10 % bzw. ein Frame schlechter als ohne Routinen“). 1440×900, the calendar's week view (WOCHENANSICHT
// `stunden`: the hour grid, else the time ranges), rAF logger as in tests/perf/PROTOKOLL.md §6c (lib.cjs measure): one run =
// the key → four times (one week each, 450 ms apart), then ← four times back to the current week, 1 s landing; missed frames
// in the window, the longest gap, long tasks and long animation frames. One warm-up run, then RUNS measured runs per CPU step.
// Compare a seed with routines (`SEED=…&routines=20`) against the same seed without them, at the same build.
// Parameters (environment): BASE (an export :8091–:8099; the dev server only for orientation), RUNS (5), CPUS (1 | 1,4), SEED
// (address query; default lib.cjs SEED_STANDARD), ANSICHT (zeitbereiche | stunden), LABEL, PAKET (r13-w5), OUT (explicit result
// file; must not exist).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   BASE=http://localhost:8091 SEED="seed=42&weeks=26&cols=4&perCell=10&routines=20" LABEL=blaettern-routinen node tests/perf/tools/blaettern.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const SEED = L.env('SEED', L.SEED_STANDARD);
const VIEW = L.env('ANSICHT', 'zeitbereiche');
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r13-w5');
const STEPS = 4;
const STEP_MS = 450;

/** The week the calendar shows (its head, „KW 41“). */
async function shownWeek(page) {
  return page.evaluate(() => (document.querySelector('[data-tabscene="active"]')?.textContent?.match(/KW \d+/) ?? [''])[0]);
}

/** Four weeks forward and four back with the arrow keys (the calendar's keys, KAL-07). */
async function pageOnce(page) {
  const out = {};
  for (const key of ['ArrowRight', 'ArrowLeft']) {
    for (let i = 0; i < STEPS; i++) {
      await page.keyboard.press(key);
      await L.sleep(STEP_MS);
    }
    out[key === 'ArrowRight' ? 'vor' : 'woche'] = await shownWeek(page);
  }
  return out;
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'blaettern.cjs', base: BASE, stand, seed: SEED, ansicht: VIEW, runs: RUNS, schritte: STEPS, schrittMs: STEP_MS, ergebnisse: {} };
  const browser = await L.launch();
  try {
    const S = await L.newSession(browser, L.FFS.desktop);
    await L.loadSeedProd(S.page, BASE, SEED);
    await L.gotoReady(S.page, BASE, '/calendar');
    if (VIEW === 'stunden') await L.showHours(S.page);
    // the keys belong to the calendar (nothing focused)
    await S.page.mouse.click(5, 450);
    const start = await shownWeek(S.page);
    await pageOnce(S.page);
    for (const cpu of CPUS) {
      const runs = [];
      for (let r = 0; r < RUNS; r++) {
        const m = await L.measure(S, () => pageOnce(S.page), { cpu, landMs: 1000 });
        runs.push({ missedPct: m.missedPct, frames: m.frames, max: m.max, windowMs: m.windowMs, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), extra: m.extra, triggerError: m.triggerError, zurueck: m.extra?.woche === start, geblaettert: !!m.extra?.vor && m.extra.vor !== start });
      }
      const summary = {
        verpasstProzent: L.stat(runs.map((x) => x.missedPct)),
        maxMs: L.stat(runs.map((x) => x.max)),
        longTasks: runs.reduce((a, x) => a + x.longTasks.length, 0),
        longAnimationFrames: runs.reduce((a, x) => a + x.loaf.zahl, 0),
        zurueck: runs.every((x) => x.zurueck),
        geblaettert: runs.every((x) => x.geblaettert),
        start,
        vor: runs[0]?.extra?.vor,
      };
      result.ergebnisse[`blaettern x${cpu}`] = { ...summary, laeufe: runs };
      L.log(`blaettern x${cpu}`, JSON.stringify(summary));
    }
    result.fehler = S.errors;
    await S.context.close();
  } finally {
    await browser.close();
  }
  L.writeResult(file, result);
  L.log(`Ergebnis: ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
