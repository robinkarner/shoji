// Renders in scroll and drag windows (r12c/p15a, Auftrag runde12-los-c Paket 15a, early check (d): „kein zusätzlicher Render je
// Scroll- oder Drag-Frame (Messfenster über eine Rad-Folge von 20 Wochen, Drag-Fenster für Gesten 1–3)“). Counts renders per
// useRenderProbe name in the general render window of renderProbe (window.__appRenderWindow, Perf-HUD on) around:
//   quiet     900 ms without input (counter case of the plausibility rule: nothing renders)
//   wheel     a wheel run on the board, 120 px per frame, until 20 further weeks reached the top
//   gesture1  reorder in the cell (a card onto the height of a card two below, PROTOKOLL §2)
//   gesture2  to the next column, same height
//   gesture3  to the lower edge, held there 1.6 s with ±1 px jitter (auto-scroll changes the week), released
//   select    a click on a card right of the future panel (counter case for the screens: the selection changes)
//   einrasten r13-g14 (Auftrag runde13-gestaltung Paket G14 requirement 4): the board 400 px before the boundary after the current
//             week, 3 notches, the run ends, the snap glides the last 40 px (window from the first notch to SETTLE_MS after the
//             landing; on an export without the snap the same notches without a glide). Allowed: only the mounts of rows the
//             windowing brings in (Board, WeekRow); the counter case > 0 is `select` of the same run.
// The snap after the mouse wheel is on in this tool (EINRASTEN=1, the app's default; src/dev/wheelSnapSwitch.ts) – the wheel
// window may end with a glide as well.
// Render counts are effort, not time: they hold on any machine. Compared are two states with the same seed, clock (KW 41) and
// viewport – before and after a change, each as a production export on its own measuring port (scripts/serve-dist.mjs).
// Names the older state does not carry (a probe added later) are missing there, not 0.
//
// Parameters (environment): BASE (http://localhost:8091), RUNS (3), LABEL, PAKET (p15a), OUT (explicit result file).
// Result: tests/perf/web-chrome-<date>-<paket>-renders[-<label>].json with the counts per run and the median per window.
//   set BASE=http://localhost:8092 & set LABEL=vorher & node tests/perf/tools/renders.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '3'));
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p15a');
const OUT = L.env('OUT', '');
/** The perf viewport of the gestures (PROTOKOLL §2): five columns fit. */
const FF = { key: 'desktop-1600x900', viewport: { width: 1600, height: 900 }, touch: false, isMobile: false };
const QUIET_MS = 900;
const SETTLE_MS = 800;
const WINDOWS = ['quiet', 'wheel', 'gesture1', 'gesture2', 'gesture3', 'select', 'einrasten'];
const EINRASTEN = L.env('EINRASTEN', '1') !== '0';
/** einrasten: notches of 120 px, distance of the start from the boundary (px). */
const SNAP_NOTCHES = 3;
const SNAP_LEAD = 400;

/** The board's scroll node (the nearest scrollable ancestor of a card): offset, or a new offset set directly (no wheel). */
async function boardScroll(page, top) {
  return page.evaluate((y) => {
    const card = document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]');
    for (let el = card; el; el = el.parentElement) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 10) {
        if (typeof y === 'number') el.scrollTop = y;
        return el.scrollTop;
      }
    }
    return null;
  }, top ?? null);
}

async function windowed(page, label, run) {
  if (!(await L.renderWindowStart(page, label))) throw new Error('window.__appRenderWindow fehlt – ist das Perf-HUD an?');
  const extra = await run();
  await L.sleep(SETTLE_MS);
  const counts = await L.renderWindowStop(page);
  return { counts, ...(extra || {}) };
}

async function topWeek(page) {
  return page.evaluate(() => {
    let best;
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-boardweek]')) {
      const r = el.getBoundingClientRect();
      if (r.bottom <= 160 || r.height === 0) continue;
      if (!best || r.top < best.top) best = { week: el.dataset.boardweek, top: r.top };
    }
    return best ? best.week : undefined;
  });
}

async function cards(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 140 || r.left < 80 || r.width < 60) continue;
      out.push({ id: el.getAttribute('data-itemid'), x: r.left, y: r.top, w: r.width, h: r.height });
    }
    return out;
  });
}

const mid = (c) => ({ x: c.x + c.w / 2, y: c.y + c.h / 2 });

async function drag(page, from, to, opts = {}) {
  const steps = opts.steps || 40;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await L.sleep(16);
  }
  for (let i = 0; i < (opts.holdFrames || 0); i++) {
    await page.mouse.move(to.x, to.y + (i % 2 ? 1 : -1));
    await L.sleep(16);
  }
  await page.mouse.up();
}

async function oneRun(page) {
  const out = {};
  await L.gotoReady(page, BASE, '/');
  out.quiet = await windowed(page, 'quiet', () => L.sleep(QUIET_MS));

  await page.mouse.move(800, 500);
  out.wheel = await windowed(page, 'wheel', async () => {
    const weeks = new Set();
    let tick = 0;
    for (; weeks.size <= 20 && tick < 400; tick++) {
      await page.mouse.wheel(0, 120);
      await L.sleep(16);
      if (tick % 4 === 0) {
        const w = await topWeek(page);
        if (w) weeks.add(w);
      }
    }
    return { weeks: weeks.size, ticks: tick };
  });

  await L.gotoReady(page, BASE, '/');
  let list = await cards(page);
  const a = list[0];
  const below = list.find((c) => Math.abs(c.x - a.x) < 4 && c.y > a.y + 2 * a.h);
  if (!a || !below) throw new Error('Geste 1: keine zwei Kasterl in derselben Spalte sichtbar');
  out.gesture1 = await windowed(page, 'gesture1', () => drag(page, mid(a), { x: mid(a).x + 6, y: mid(below).y + 4 }));

  list = await cards(page);
  const b = list[0];
  const next = list.find((c) => c.x > b.x + b.w);
  if (!b || !next) throw new Error('Geste 2: keine Nachbarspalte sichtbar');
  out.gesture2 = await windowed(page, 'gesture2', () => drag(page, mid(b), { x: mid(next).x, y: mid(b).y + 10 }));

  list = await cards(page);
  const c = list[0];
  const edge = { x: mid(c).x + 4, y: FF.viewport.height - 12 };
  out.gesture3 = await windowed(page, 'gesture3', () => drag(page, mid(c), edge, { steps: 36, holdFrames: 100 }));

  await L.gotoReady(page, BASE, '/');
  const targets = await L.boardTargets(page);
  if (!targets.length) throw new Error('Auswahl: kein Kasterl rechts der künftigen Leiste');
  out.select = await windowed(page, 'select', () => L.clickAt(page, targets[0]));
  await L.endTitleEditing(page);
  await page.keyboard.press('Escape');

  // r13-g14: the start anchor shows the current week flush under the heads – the boundary after it in scroll offsets
  await L.gotoReady(page, BASE, '/');
  const startTop = await boardScroll(page);
  const rows = await L.boardWeekTops(page);
  const cur = rows.find((r) => r.week === '2026-W41');
  const following = cur ? rows.find((r) => r.top > cur.top + 1) : undefined;
  if (startTop === null || !cur || !following) throw new Error('Einrasten: keine Wochengrenze nach der aktuellen Woche');
  const boundary = Math.round(startTop + (following.top - cur.top));
  await boardScroll(page, boundary - SNAP_LEAD);
  await page.mouse.move(800, 500);
  await L.sleep(600);
  const snap0 = await L.wheelSnapStatus(page);
  const before = snap0?.decided ?? 0;
  out.einrasten = await windowed(page, 'einrasten', async () => {
    for (let i = 0; i < SNAP_NOTCHES; i++) {
      await page.mouse.wheel(0, 120);
      await L.sleep(16);
    }
    const snap = await L.waitWheelSnap(page, before);
    // counted in this window only (the counters run over the session, R13-G14-B2)
    return { grenze: boundary, ziel: snap ? snap.target : null, gelandet: !!snap && !!snap0 && snap.landed > snap0.landed, ende: await boardScroll(page) };
  });
  return out;
}

function medians(runs) {
  const result = {};
  for (const w of WINDOWS) {
    const names = new Set(runs.flatMap((r) => Object.keys(r[w].counts || {})));
    result[w] = {};
    for (const name of [...names].sort()) {
      const values = runs.map((r) => (r[w].counts || {})[name] || 0).sort((x, y) => x - y);
      result[w][name] = values[Math.floor(values.length / 2)];
    }
  }
  return result;
}

async function main() {
  const stand = await L.readStand(BASE);
  L.log(`Renders an ${BASE} (${stand ? `Stand ${stand.kurz}${stand.sauber ? '' : ` + ${stand.geaendert.length} Änderungen`}` : 'Dev-Server'}), ${RUNS} Läufe`);
  const browser = await L.launch();
  const S = await L.newSession(browser, FF, { wheelSnap: EINRASTEN });
  const runs = [];
  try {
    await L.loadSeedProd(S.page, BASE, L.SEED_PERF, { hud: true });
    for (let i = 0; i < RUNS; i++) {
      const run = await oneRun(S.page);
      runs.push(run);
      L.log(`Lauf ${i + 1}: Wochen ${run.wheel.weeks}, ${WINDOWS.map((w) => `${w} ${JSON.stringify(run[w].counts)}`).join(' · ')}`);
    }
  } finally {
    await browser.close();
  }
  const data = {
    tool: 'tests/perf/tools/renders.cjs',
    paket: PAKET,
    base: BASE,
    stand,
    viewport: FF.viewport,
    seed: L.SEED_PERF,
    einrastenAn: EINRASTEN,
    method: 'Render-Fenster von renderProbe (Perf-HUD an) je Fenster; Zähler je useRenderProbe-Name; Median über die Läufe.',
    errors: S.errors,
    runs,
    median: medians(runs),
  };
  const file = OUT || L.resultPath(PAKET, `renders${LABEL ? `-${LABEL}` : ''}`);
  L.writeResult(file, data);
  L.log(`Ergebnis: ${file}`);
  for (const w of WINDOWS) L.log(`${w}: ${JSON.stringify(data.median[w])}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
