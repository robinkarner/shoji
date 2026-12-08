// Week step of the chosen card on the board at a production export (r14-ws, Robin N266, E36; Auftrag runde14-1.0.2-teil-c Paket WS
// Anf. 4 „Gate A an der Messfassung für fünf schnelle Schritte mit Bildlauf (höchstens 5 % ausgelassene Frames)“). 1440×900, the
// standard seed (its weeks are taller than the view: every step scrolls the board so that the card stands at the foot), rAF logger as
// in tests/perf/PROTOKOLL.md §6c (lib.cjs measure): one run = five presses on „Woche vor“ in the details, 60 ms apart (CDP mouse
// events stamped with their moment, as tests/web/fixtures.ts timedMouse), then 800 ms landing; missed frames in the window, the
// longest gap, long tasks and long animation frames; besides, the card's week after the run and whether it stands at the foot
// (REVEAL_BOTTOM 80 above the scroll area's foot, ± 3). Between runs five times Strg+Z (outside the window). One warm-up run, then
// RUNS measured runs per CPU step.
// Parameters (environment): BASE (an export :8091–:8099; the dev server only for orientation), RUNS (5), CPUS (1 | 1,4), SEED
// (address query; default lib.cjs SEED_STANDARD), STEPS (5), GAP_MS (60), LABEL, PAKET (r14-ws), OUT (explicit result file; must not
// exist).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   BASE=http://localhost:8091 LABEL=wochenwechsel node tests/perf/tools/wochenwechsel.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const SEED = L.env('SEED', L.SEED_STANDARD);
const STEPS = Number(L.env('STEPS', '5'));
const GAP_MS = Number(L.env('GAP_MS', '60'));
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'r14-ws');
const HOLD_MS = 40;
const REVEAL_BOTTOM = 80;

/** The chosen card's week and its foot against the board's foot (scroll area client box). */
async function cardState(page, id) {
  return page.evaluate((itemId) => {
    const scene = document.querySelector('[data-tabscene="active"]');
    const el = scene?.querySelector(`[data-itemid="${itemId}"][data-inline="1"]`);
    const scroll = [...(scene?.querySelectorAll('div') ?? [])].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'));
    if (!el || !scroll) return null;
    const r = el.getBoundingClientRect();
    const a = scroll.getBoundingClientRect();
    return { week: el.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? null, footGap: Math.round((a.top + scroll.clientHeight - r.bottom) * 10) / 10, scroll: Math.round(scroll.scrollTop) };
  }, id);
}

/** STEPS presses on the point, GAP_MS apart, each held HOLD_MS – stamped with their moment (no drift from the page's work). */
async function pressRapidly(S, p) {
  const start = Date.now();
  const send = async (type, at) => {
    const ahead = start + at - Date.now();
    if (ahead > 0) await L.sleep(ahead);
    await S.cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, timestamp: (start + at) / 1000 });
  };
  for (let i = 0; i < STEPS; i++) {
    await send('mousePressed', i * GAP_MS);
    await send('mouseReleased', i * GAP_MS + HOLD_MS);
  }
}

async function undoAll(page) {
  for (let i = 0; i < STEPS; i++) {
    await page.keyboard.press('Control+z');
    await L.sleep(250);
  }
  await L.sleep(500);
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'wochenwechsel.cjs', base: BASE, stand, seed: SEED, runs: RUNS, schritte: STEPS, abstandMs: GAP_MS, ergebnisse: {} };
  const browser = await L.launch();
  try {
    const S = await L.newSession(browser, L.FFS.desktop);
    await L.loadSeedProd(S.page, BASE, SEED);
    await L.gotoReady(S.page, BASE, '/');
    // a card of the current week on screen: chosen, its title left (the details stand beside the board)
    const target = (await L.boardTargets(S.page))[0];
    if (!target) throw new Error('no card on screen');
    await L.clickAt(S.page, target);
    await L.sleep(600);
    await L.endTitleEditing(S.page);
    await L.sleep(400);
    const button = S.page.locator('[data-panel="details"]').getByRole('button', { name: 'Woche vor', exact: true }).first();
    const b = await button.boundingBox();
    if (!b) throw new Error('no „Woche vor“ in the details');
    const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const home = await cardState(S.page, target.id);
    // warm-up
    await pressRapidly(S, p);
    await L.sleep(800);
    await undoAll(S.page);
    for (const cpu of CPUS) {
      const runs = [];
      for (let r = 0; r < RUNS; r++) {
        const m = await L.measure(S, () => pressRapidly(S, p), { cpu, landMs: 800 });
        const end = await cardState(S.page, target.id);
        runs.push({ missedPct: m.missedPct, frames: m.frames, max: m.max, p95: m.p95, windowMs: m.windowMs, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), triggerError: m.triggerError, ende: end, amFuss: !!end && Math.abs(end.footGap - REVEAL_BOTTOM) <= 3 });
        await undoAll(S.page);
      }
      const summary = {
        verpasstProzent: L.stat(runs.map((x) => x.missedPct)),
        maxMs: L.stat(runs.map((x) => x.max)),
        longTasks: runs.reduce((a, x) => a + x.longTasks.length, 0),
        longAnimationFrames: runs.reduce((a, x) => a + x.loaf.zahl, 0),
        amFuss: runs.every((x) => x.amFuss),
        start: home,
        ende: runs[0]?.ende,
      };
      result.ergebnisse[`wochenwechsel x${cpu}`] = { ...summary, laeufe: runs };
      L.log(`wochenwechsel x${cpu}`, JSON.stringify(summary));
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
