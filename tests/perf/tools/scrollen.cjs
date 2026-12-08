// Scrolling the week board with the mouse wheel (r12c/p16b1, Auftrag runde12-los-c Paket 16b Anf. 6 „Messfassung: Board-Scroll
// ×1 unverändert“): a production export at 1440×900 with the standard seed, the pointer over the middle of the board, then
// STEPS wheel notches of 120 px down (one per frame budget, like a fast hand) and the same back up. rAF logger as in
// tests/perf/PROTOKOLL.md §6c (lib.cjs measure): missed frames, p95, longest gap, long tasks and long animation frames in the
// window from the first notch to LAND_MS after the last. One warm-up run, then RUNS measured runs per CPU step.
//
// r13-g14 (Auftrag runde13-gestaltung Paket G14 requirement 4): the snap after the mouse wheel is on in this tool (EINRASTEN=1, the
// app's default; src/dev/wheelSnapSwitch.ts) – the scenario „rasten“ (the 40 notches above) runs with it, and the new scenario
// „einrasten“ measures the glide itself: the board stands 400 px before a week boundary (resp. after it, upwards), 3 notches
// bring it to 40 px before it, the run ends, the board glides there; window from the first notch to 1 s after the landing (the
// snap's state window.__appWheelSnap says when it landed – read every 50 ms, never per frame). Ziel ×1: höchstens 5 %
// ausgelassen, keine Long Task ab 50 ms; Endlage ± 1 px an der Grenze. On an export without the snap (vorher) the same 3 notches
// are measured without a glide.
//
// Parameters (environment): BASE (an export :8091–:8099; the dev server only for orientation), RUNS (5), CPUS (1 | 1,4),
// STEPS (40 notches ≈ 20 weeks of the standard seed), SEED (address query; default lib.cjs SEED_STANDARD), LABEL, PAKET (p16b1),
// SZENARIEN (rasten,einrasten), EINRASTEN (1 | 0), OUT (explicit result file; must not exist).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21); an aborted run goes to .werkstatt/perf-tools/.
//   BASE=http://localhost:8091 LABEL=board-scroll node tests/perf/tools/scrollen.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const STEPS = Number(L.env('STEPS', '40'));
const SEED = L.env('SEED', L.SEED_STANDARD);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p16b1');
const SZENARIEN = L.envList('SZENARIEN', 'rasten,einrasten');
const EINRASTEN = L.env('EINRASTEN', '1') !== '0';
const NOTCH = 120;
/** einrasten: notches per run, distance of the start from the boundary (px), landing window after the glide (ms). */
const SNAP_NOTCHES = 3;
const SNAP_LEAD = 400;
const SNAP_LAND_MS = 1000;

/** The board's scroll node: the nearest scrollable ancestor of a card; its rectangle and offset. */
async function boardBox(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]');
    for (let el = card; el; el = el.parentElement) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
      }
    }
    return null;
  });
}

/** Sets the board's scroll offset directly (no wheel: the snap ignores it). */
async function scrollBoardTo(page, top) {
  await page.evaluate((y) => {
    const card = document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]');
    for (let el = card; el; el = el.parentElement) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        el.scrollTop = y;
        return;
      }
    }
  }, top);
}

async function wheelRun(page, dir, steps = STEPS) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dir * NOTCH);
    await L.sleep(16);
  }
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'scrollen.cjs', base: BASE, stand, seed: SEED, steps: STEPS, notchPx: NOTCH, runs: RUNS, einrastenAn: EINRASTEN, szenarien: SZENARIEN, ergebnisse: {} };
  const browser = await L.launch();
  try {
    const S = await L.newSession(browser, L.FFS.desktop, { wheelSnap: EINRASTEN });
    await L.loadSeedProd(S.page, BASE, SEED);
    await L.gotoReady(S.page, BASE, '/');
    const box = await boardBox(S.page);
    if (!box) throw new Error('Board-Scrollbereich nicht gefunden');
    // the boundary after the current week (start anchor: the current week flush under the heads at offset box.top)
    const rows = await L.boardWeekTops(S.page);
    const cur = rows.find((r) => r.week === '2026-W41');
    const next = cur ? rows.find((r) => r.top > cur.top + 1) : undefined;
    const after = next ? rows.find((r) => r.top > next.top + 1) : undefined;
    const boundary = cur && next ? Math.round(box.top + (next.top - cur.top)) : null;
    result.grenze = { startOffset: box.top, aktuelleWoche: cur?.week ?? null, naechste: next?.week ?? null, offset: boundary, hoeheAktuell: cur && next ? Math.round(next.top - cur.top) : null, hoeheNaechste: next && after ? Math.round(after.top - next.top) : null };
    await S.page.mouse.move(box.x + box.w / 2, box.y + box.h / 2);
    // warm-up: once down and up (rows mount, fonts and the measured title heights settle)
    await wheelRun(S.page, 1);
    await L.sleep(400);
    await wheelRun(S.page, -1);
    await L.sleep(600);
    for (const cpu of CPUS) {
      if (SZENARIEN.includes('rasten')) {
        const runs = [];
        for (let r = 0; r < RUNS; r++) {
          for (const dir of [1, -1]) {
            const before = (await boardBox(S.page))?.top ?? 0;
            const snap0 = await L.wheelSnapStatus(S.page);
            const m = await L.measure(S, () => wheelRun(S.page, dir), { cpu, landMs: 500, startOn: 'first' });
            // R13-G14-B1: the 40 notches are one run – the snap decides once, after the last notch (read when it has)
            const snap = await L.waitWheelSnapSettled(S.page);
            const afterTop = (await boardBox(S.page))?.top ?? 0;
            const einrasten = snap && snap0 ? { folgen: snap.runs - snap0.runs, entscheidungen: snap.decided - snap0.decided, fahrten: snap.glides - snap0.glides, gelandet: snap.landed - snap0.landed, abgebrochen: snap.aborted - snap0.aborted, start: snap.start, ruhe: snap.rest, ziel: snap.target } : null;
            runs.push({ dir: dir > 0 ? 'runter' : 'rauf', gescrolltPx: Math.round(afterTop - before), einrasten, missedPct: m.missedPct, frames: m.frames, p95: m.p95, max: m.max, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf) });
          }
        }
        const pct = runs.map((x) => x.missedPct);
        const snaps = runs.map((x) => x.einrasten).filter(Boolean);
        const folgen = snaps.length ? { folgenJeLauf: L.stat(snaps.map((x) => x.folgen)), entscheidungenJeLauf: L.stat(snaps.map((x) => x.entscheidungen)), fahrtenJeLauf: L.stat(snaps.map((x) => x.fahrten)), eineFolgeJeLauf: snaps.every((x) => x.folgen === 1 && x.entscheidungen === 1) } : null;
        result.ergebnisse[`x${cpu}`] = { verpasstProzent: L.stat(pct), p95: L.stat(runs.map((x) => x.p95)), max: L.stat(runs.map((x) => x.max)), longTasks: runs.reduce((a, x) => a + x.longTasks.length, 0), einrasten: folgen, laeufe: runs };
        L.log(`board-scroll x${cpu}`, JSON.stringify({ verpasst: L.stat(pct), longTasks: result.ergebnisse[`x${cpu}`].longTasks, px: runs.map((x) => x.gescrolltPx), folgen: snaps.map((x) => `${x.folgen}/${x.entscheidungen}/${x.fahrten}`) }));
      }
      if (SZENARIEN.includes('einrasten')) {
        if (boundary === null) throw new Error('einrasten: keine Wochengrenze nach der aktuellen Woche gefunden');
        const runs = [];
        for (let r = 0; r < RUNS; r++) {
          for (const dir of [1, -1]) {
            // 400 px before the boundary (down) resp. after it (up): 3 notches end 40 px before it
            const from = boundary - dir * SNAP_LEAD;
            await scrollBoardTo(S.page, from);
            await L.sleep(600);
            const start = (await boardBox(S.page))?.top ?? 0;
            const snap0 = await L.wheelSnapStatus(S.page);
            const before = snap0?.decided ?? 0;
            let snap = null;
            const m = await L.measure(
              S,
              async () => {
                await wheelRun(S.page, dir, SNAP_NOTCHES);
                snap = await L.waitWheelSnap(S.page, before);
              },
              { cpu, landMs: SNAP_LAND_MS, startOn: 'first' },
            );
            const end = (await boardBox(S.page))?.top ?? 0;
            const glided = !!snap && snap.target !== null && snap.landed > 0;
            runs.push({
              dir: dir > 0 ? 'runter' : 'rauf',
              start,
              ruhe: snap ? snap.rest : null,
              ziel: snap ? snap.target : null,
              ende: end,
              abweichungPx: snap && snap.target !== null ? Math.round((end - snap.target) * 10) / 10 : null,
              fahrtMs: snap ? snap.glideMs : null,
              gelandet: glided,
              // R13-G14-B2: only an abort of this run (the field keeps the last one of the session)
              abgebrochen: snap && snap0 && snap.aborted > snap0.aborted ? snap.abortedBy : null,
              folgen: snap && snap0 ? snap.runs - snap0.runs : null,
              missedPct: m.missedPct,
              frames: m.frames,
              longestRun: m.longestRun,
              p95: m.p95,
              max: m.max,
              windowMs: m.windowMs,
              longTasks: m.longTasks,
              loaf: L.loafSummary(m.loaf),
            });
          }
        }
        const pct = runs.map((x) => x.missedPct);
        const lt = runs.reduce((a, x) => a + x.longTasks.filter((t) => t.durMs >= 50).length, 0);
        const exact = runs.filter((x) => x.abweichungPx !== null && Math.abs(x.abweichungPx) <= 1).length;
        result.einrasten = result.einrasten || {};
        result.einrasten[`x${cpu}`] = {
          verpasstProzent: L.stat(pct),
          p95: L.stat(runs.map((x) => x.p95)),
          max: L.stat(runs.map((x) => x.max)),
          longTasks: lt,
          gelandet: runs.filter((x) => x.gelandet).length,
          bündigPlusMinus1: exact,
          abnahme: cpu === 1 ? { hoechstens5ProzentAusgelassen: Math.max(...pct) <= 5, keineLongTaskAb50: lt === 0, alleBuendig: exact === runs.length } : undefined,
          laeufe: runs,
        };
        L.log(`einrasten x${cpu}`, JSON.stringify({ verpasst: L.stat(pct), longTasks: lt, gelandet: result.einrasten[`x${cpu}`].gelandet, buendig: exact, ab: runs.map((x) => x.abweichungPx) }));
      }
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
