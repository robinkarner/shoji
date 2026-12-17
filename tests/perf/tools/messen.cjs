// Glide of the details from outside (r12c/p15-mess, Auftrag runde12-los-c Paket 15-mess Anf. 4): opening and closing the
// details side panel on the board and in the calendar, frame by frame. Taken over from the scratch script r12s/p08/messen.cjs
// of Los B (Paket 8+9 Anf. 6) and from the export measurement of r12c/p15-test (export-first-step.cjs, P15-TEST-B1: the first
// step and the cold document belong at the production export, the dev specs only check "same frame").
//
// SCENARIO=gleiten (default): click on a card (board) or a block (calendar) right of the future panel, then Esc. rAF logger
// and missed frames as in tests/perf/PROTOKOLL.md §6c (lib.cjs measure); per frame in addition: width of the details hull,
// left edge of the first column head (board) or width of the first day column (calendar), details mounted, width of the
// tray bar ([data-calside], calendar). Per direction:
//   - first step = the first frame whose hull width differs, as a share of the whole way (§6e; at 60 fps one frame of the
//     260 ms curve is ≈ 5 %); threshold at ×1 ≤ 15 % (Los B P8+9 Anf. 6, r12-p08 checkFirstFrame), ×4 noted;
//   - glide window = one frame before the first step up to 300 ms after the last change: missed frames there (§6e);
//   - lag of the heads / first day column behind the hull in frames (0 = same frame; r12c/p15-test made 0 the rule);
//   - content mounted in the frame before the first step (L-28);
//   - calendar: the tray bar glides shut while the details open and open again while they close – its first step and its lag
//     behind the hull; the bar's 1-px edge line comes with the first glide frame, so steps up to 1.5 px are no move
//     (r12-p08 trayStartsWithHull).
// Since Los B P10 a click also puts the caret into the title of the card: the first Esc ends that editing outside the
// measurement, the measured Esc closes.
// r13-u2 (U-E7; R13-HALT-B2): in the calendar a click opens the detail card, the panel comes on the key I (as latenz.cjs) – the
// click on the block goes first, outside the measurement; the glide is measured from the key I, the close from the Esc that
// closes panel and card.
// SCENARIO=dokument: the cold document (r12-p08 case "Element mit Dokument", r12c/p15-test Anf. 4): a fresh browser context
// per run, click on a card that carries a document; per frame: is "Lesen" chosen, how many text blocks the read card shows,
// is the skeleton still pending, the top of the hint line below the document. Thresholds: no empty read frame, the hint line
// moves at most once. Since r12fs/fs9 also the time from the pointerdown to the first text, and the library (V292b): per run a
// fresh context, „Jahresziele“ opened in reading with the parser cold, then „Packliste Wandern“ warm – frames with a visible
// read card without text (an empty card) and the time to the first text.
// SCENARIO=kaltstart (r12fs/fs1-hell Anf. 0, Auftrag runde12-feinschliff): the cold start – per run a fresh browser context;
// the data come via the address (a fresh context has an empty database, without them no card would be drawn), then the HTTP
// cache is cleared (CDP Network.clearBrowserCache) and a new page navigates to the board. Measured from the start of the
// navigation (performance.timeOrigin) up to the first frame (rAF) in which a card stands in the viewport with a size – headline
// „kasterlGezeichnetMs“: that frame painted (end of its long animation frame, else the begin of the next frame), plus
// response end, DOMContentLoaded, load, first contentful paint and long tasks up to that frame. No card within 30 s: the run
// counts as „nicht messbar“ (reason in the run). No throttling, no HUD (as a user opens the app).
// RENDERS=fenster: Perf-HUD on and the render window of renderProbe around each direction (readable names on the export);
// the HUD has its own per-frame callback – glide numbers of such a run are not compared with runs without HUD (P15M-H3).
// Default RENDERS=hook: the React DevTools hook (names on the dev server only).
//
// Parameters (environment): BASE (http://localhost:8088 | :8091 export via npm run perf:dist), RUNS (5, plus one warm-up
// per session in SCENARIO=gleiten), CPUS (1 | 1,4), VIEWS (board,calendar; also calendar-hours), SEED (address query;
// default the standard seed), LABEL, PAKET (p15-mess), OUT (explicit result file; must not exist), RENDERS (hook | fenster).
// r13-g5: BREITE (window width of SCENARIO=gleiten, default 1440; below 1328 the overlay's glide, series `ov`), and per frame the
// right edge of the last column head (`kopfRechtsVerzugFrames`: with the details on the right the first head stands still).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21); an aborted run goes to
// .werkstatt/perf-tools/ instead.
//   BASE=http://localhost:8091 CPUS=1,4 LABEL=gleiten-export node tests/perf/tools/messen.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const PROD = L.isExport(BASE);
const SCENARIO = L.env('SCENARIO', 'gleiten');
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const VIEWS = L.envList('VIEWS', 'board,calendar');
const SEED = L.env('SEED', L.SEED_STANDARD);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p15-mess');
const WINDOW_RENDERS = L.env('RENDERS', 'hook') === 'fenster';
const BUDGET = L.BUDGET;
/** First step at ×1 at most this share of the way (Los B P8+9 Anf. 6; r12-p08 checkFirstFrame). */
const FIRST_STEP_MAX_PCT = 15;
/** Smallest change per frame that counts as a move: the tray bar's edge line arrives with the first glide frame (1 px). */
const SLOP = { hull: 0.5, pos: 0.5, tray: 1.5, posR: 0.5, ov: 0.5 };
/**
 * r13-g5 (Auftrag runde13-gestaltung Paket G5 Anf. 1): BREITE = window width of SCENARIO=gleiten (default 1440). Below the
 * in-flow boundary (1328) the board's details are an overlay: then the overlay's glide is the series `ov` – the part of the
 * panel inside the window (0 … its width), the same number whether it slides in from the left or from the right – and the
 * targets stay clear of both possible overlay sides (left ≥ 430 as before, right of the card left of the panel's width).
 */
const WIDTH = Number(L.env('BREITE', '1440'));
const GLIDE_FF = WIDTH === L.FFS.desktop.viewport.width ? L.FFS.desktop : { ...L.FFS.desktop, key: `desktop-${WIDTH}x900`, viewport: { width: WIDTH, height: 900 } };
/** Below this width the board's details are an overlay (breakpoints INSPECTOR_INFLOW_MIN). */
const INFLOW_MIN = 1328;
/** Overlay width up to 1332 px (inspectorWidthFor: 24 %, at least 320) – the targets keep clear of a right overlay. */
const OVERLAY_W = Math.round(Math.max(320, WIDTH * 0.24));
/** The glide window ends this long after the last change (§6e). */
const GLIDE_TAIL_MS = 300;
const NAMES = ['BoardScreen', 'Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'Inspector', 'DetailsSide', 'Topbar', 'CalendarScreen', 'Calendar'];

async function openView(S, view, opts) {
  const { page } = S;
  if (!L.VIEW_PATH[view]) throw new Error(`VIEWS: unbekannte Ansicht ${view} (board, calendar, calendar-hours)`);
  // a fresh context on the dev server seeds the standard seed by itself (__DEV__); everything else loads via the address
  if (PROD || SEED !== L.SEED_STANDARD || opts.hud) await L.loadSeedProd(page, BASE, SEED, { hud: !!opts.hud });
  await L.gotoReady(page, BASE, L.VIEW_PATH[view]);
  if (view === 'calendar-hours') await L.showHours(page);
  return { items: await L.countItems(page) };
}

/** Per frame (rAF): hull width, first head's left edge (board) or first day column's width (calendar), mounted, tray bar. */
async function trackStart(page, calendar) {
  await page.evaluate((cal) => {
    const w = window;
    w.__glide = { on: true, frames: [] };
    const r1 = (n) => Math.round(n * 10) / 10;
    const tick = () => {
      if (!w.__glide.on) return;
      const sc = document.querySelector('[data-tabscene="active"]');
      const panel = sc && sc.querySelector('[data-panel="details"]');
      const hullEl = (sc && sc.querySelector('[data-side="details"]')) || (panel && panel.parentElement);
      let pos = -1;
      if (!cal) {
        const head = sc && sc.querySelector('[aria-label^="Spalte "]');
        pos = head ? r1(head.getBoundingClientRect().left) : -1;
      } else {
        const pages = sc ? sc.querySelectorAll('[data-calpage="current"]') : [];
        const cur = pages[pages.length - 1];
        pos = cur && cur.children[0] ? r1(cur.children[0].getBoundingClientRect().width) : -1;
      }
      const trayEl = cal && sc ? sc.querySelector('[data-calside]') : null;
      // r13-g5: right edge of the last column head (board) – with the details on the right the first head stands still, the
      // columns narrow towards the panel; and the overlay's part inside the window (either side)
      let posR = -1;
      if (!cal && sc) {
        const heads = sc.querySelectorAll('[aria-label^="Spalte "]');
        const last = heads[heads.length - 1];
        posR = last ? r1(last.getBoundingClientRect().right) : -1;
      }
      const ovEl = sc && sc.querySelector('[data-overlay="details"]');
      let ov = -1;
      if (ovEl) {
        const r = ovEl.getBoundingClientRect();
        ov = r1(Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)));
      }
      w.__glide.frames.push({
        t: performance.now(),
        hull: hullEl ? r1(hullEl.getBoundingClientRect().width) : -1,
        pos,
        posR,
        ov,
        mounted: !!panel,
        tray: trayEl ? r1(trayEl.getBoundingClientRect().width) : -1,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, calendar);
}

async function trackStop(page) {
  return page.evaluate(() => {
    window.__glide.on = false;
    return window.__glide.frames;
  });
}

/** Index of the first frame (from `from` on) whose `key` moved by more than its slop; −1 if none. */
function firstMove(frames, key, from = 1) {
  for (let k = Math.max(1, from); k < frames.length; k++) {
    const a = frames[k - 1][key];
    const b = frames[k][key];
    if (a >= 0 && b >= 0 && Math.abs(b - a) > SLOP[key]) return k;
  }
  return -1;
}

/** Glide of one series (`hull` or `tray`): first and largest step in % of the way, glide window, content mounted before. */
function analyse(frames, key) {
  const present = frames.filter((f) => f[key] >= 0);
  if (present.length < 3) return { fehlt: true };
  const from = present[0][key];
  const to = present[present.length - 1][key];
  const total = Math.abs(to - from);
  const i = firstMove(frames, key);
  if (i < 0 || total < 1) return { vonPx: from, nachPx: to, wegPx: L.round(total, 1), fehler: 'keine Bewegung' };
  let iLast = i;
  let largest = 0;
  for (let k = i; k < frames.length; k++) {
    const a = frames[k - 1][key];
    const b = frames[k][key];
    if (a < 0 || b < 0) continue;
    const d = Math.abs(b - a);
    if (d > SLOP[key]) {
      iLast = k;
      if (d > largest) largest = d;
    }
  }
  const step = Math.abs(frames[i][key] - frames[i - 1][key]);
  const t0 = frames[i - 1].t;
  const t1 = frames[iLast].t + GLIDE_TAIL_MS;
  const win = frames.filter((f) => f.t >= t0 && f.t <= t1);
  let missed = 0;
  let max = 0;
  for (let k = 1; k < win.length; k++) {
    const dt = win[k].t - win[k - 1].t;
    missed += Math.max(0, Math.round(dt / BUDGET) - 1);
    if (dt > max) max = dt;
  }
  const n = Math.max(0, win.length - 1);
  const lo = Math.min(from, to) + SLOP[key];
  const hi = Math.max(from, to) - SLOP[key];
  return {
    vonPx: from,
    nachPx: to,
    wegPx: L.round(total, 1),
    index: i,
    ersterSchrittPx: L.round(step, 1),
    ersterSchrittProzent: L.round((100 * step) / total, 1),
    groessterSchrittProzent: L.round((100 * largest) / total, 1),
    zwischenwerte: new Set(present.map((f) => f[key]).filter((v) => v > lo && v < hi)).size,
    gleitFrames: iLast - i + 1,
    gleitMs: L.round(frames[iLast].t - t0, 0),
    inhaltVorherMontiert: frames[i - 1].mounted,
    gleitfenster: { frames: n, missed, missedPct: n + missed > 0 ? L.round((100 * missed) / (n + missed), 1) : 0, maxFrameMs: L.round(max, 1) },
  };
}

/** Frames between the hull's first step and the first move of the heads / first day column (0 = same frame; null = none). */
function posLag(frames, iHull, key = 'pos') {
  if (iHull === undefined || iHull < 1) return null;
  const before = frames[iHull - 1][key];
  for (let k = iHull; k < frames.length; k++) if (frames[k][key] >= 0 && before >= 0 && Math.abs(frames[k][key] - before) > SLOP[key]) return k - iHull;
  return null;
}

/**
 * r13-g5: board cards clear of an overlay on either side (BREITE below 1328 px) – fully visible, hit at their centre, not under
 * a left or a right panel of OVERLAY_W (+ 16 px), so the click starts the same title edit before and after the panel changes side.
 */
async function clearOfOverlay(page) {
  return page.evaluate((w) => {
    const out = [];
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 120 || r.width < 100 || r.left < w + 16 || r.right > innerWidth - w - 16) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !el.contains(hit)) continue;
      out.push({ id: el.getAttribute('data-itemid'), title: (el.getAttribute('aria-label') || '').split(',')[0], x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left });
    }
    out.sort((a, b) => a.y - b.y || a.left - b.left);
    return out;
  }, OVERLAY_W);
}

/** One direction: hull, heads, tray bar (calendar), with the frame logger of lib.cjs around `trigger`. */
async function direction(S, calendar, cpu, label, trigger, landMs) {
  const { page } = S;
  await page.evaluate(() => window.__axisRenders && window.__axisRenders.start());
  if (WINDOW_RENDERS && !(await L.renderWindowStart(page, label))) throw new Error('RENDERS=fenster: window.__appRenderWindow fehlt – ist das Perf-HUD an?');
  await trackStart(page, calendar);
  const m = await L.measure(S, trigger, { cpu, landMs });
  const frames = await trackStop(page);
  const renders = await page.evaluate(() => (window.__axisRenders ? window.__axisRenders.read() : null));
  const rendersFenster = WINDOW_RENDERS ? await L.renderWindowStop(page) : null;
  const hull = analyse(frames, 'hull');
  const out = {
    verpasstProzent: m.missedPct,
    maxFrameMs: m.max,
    longTasks: m.longTasks,
    loafSupported: m.loafSupported,
    loafSummary: L.loafSummary(m.loaf),
    huelle: hull,
    kopfVerzugFrames: posLag(frames, hull.index),
    renders,
    rendersFenster,
    breiten: frames.map((f) => f.hull),
  };
  // r13-g5: the last head's right edge behind the hull (null = it did not move); the overlay below 1328 px (r13-g6: the
  // calendar's as well – its glide is the part inside the window, either side)
  if (!calendar) out.kopfRechtsVerzugFrames = posLag(frames, hull.index, 'posR');
  if (frames.some((f) => f.ov >= 0)) {
    out.overlay = analyse(frames, 'ov');
    out.overlayBreiten = frames.map((f) => f.ov);
  }
  if (calendar) {
    const tray = analyse(frames, 'tray');
    out.ablage = tray;
    out.ablageVerzugZurHuelleFrames = tray.index !== undefined && hull.index !== undefined ? tray.index - hull.index : null;
    out.ablageBreiten = frames.map((f) => f.tray);
  }
  return out;
}

async function glideScenario(browser, result) {
  for (const view of VIEWS)
    for (const cpu of CPUS) {
      const calendar = L.isCalendarView(view);
      const S = await L.newSession(browser, GLIDE_FF, { counter: true, counterNames: NAMES });
      const { page } = S;
      const { items } = await openView(S, view, { hud: WINDOW_RENDERS });
      await page.mouse.move(Math.min(700, WIDTH / 2), 500);
      await page.waitForTimeout(400);
      for (let run = -1; run < RUNS; run++) {
        // r13-g5: below 1328 px the overlay covers either edge – the board's target stays clear of both sides
        const list = WIDTH < INFLOW_MIN && !calendar ? await clearOfOverlay(page) : await L.targetsOf(page, view);
        if (list.length < 1) throw new Error(`${view}: kein Ziel im Bild`);
        const target = list[run < 0 ? 0 : run % Math.min(list.length, 3)];
        // r13-u2: the calendar's click shows the detail card; the panel opens on the key I
        if (calendar) {
          await L.clickAt(page, target);
          await page.waitForSelector('[data-tabscene="active"] [data-detailcard]', { timeout: 5000 });
          await page.waitForTimeout(400);
        }
        const open = await direction(S, calendar, cpu, 'open', calendar ? () => page.keyboard.press('i') : () => L.clickAt(page, target), 1100);
        await page.waitForSelector('[data-tabscene="active"] [data-panel="details"]', { timeout: 5000 });
        await page.waitForTimeout(300);
        const editingEndedFirst = await L.endTitleEditing(page);
        const close = await direction(S, calendar, cpu, 'close', () => page.keyboard.press('Escape'), 800);
        await page.waitForFunction(() => !document.querySelector('[data-tabscene="active"] [data-panel="details"]') && !document.querySelector('[data-tabscene="active"] [data-detailcard]'), null, { timeout: 5000 });
        await page.waitForTimeout(400);
        if (run >= 0) result.runs.push({ view, cpu, run, items, target: target.id, trigger: calendar ? 'Taste I (nach Klick: Detailkarte)' : 'Klick', open, close: { ...close, editingEndedFirst }, errors: S.errors.slice(0, 3) });
        const tag = run < 0 ? 'warm' : `#${run}`;
        const brief = (d) =>
          `${d.verpasstProzent} % (max ${d.maxFrameMs}) · Gleiten ${d.huelle.gleitfenster?.missedPct} % · 1. Schritt ${d.huelle.ersterSchrittProzent} % · größter ${d.huelle.groessterSchrittProzent} % · Inhalt vorher ${d.huelle.inhaltVorherMontiert} · Kopf-Verzug ${d.kopfVerzugFrames}` +
          (d.ablage ? ` · Ablage 1. Schritt ${d.ablage.ersterSchrittProzent ?? d.ablage.fehler ?? '–'} %, Verzug ${d.ablageVerzugZurHuelleFrames}` : '') +
          ('kopfRechtsVerzugFrames' in d ? ` · Kopf rechts ${d.kopfRechtsVerzugFrames}` : '') +
          (d.overlay ? ` · Overlay 1. Schritt ${d.overlay.ersterSchrittProzent ?? d.overlay.fehler ?? '–'} %, Gleiten ${d.overlay.gleitfenster?.missedPct} %` : '');
        L.log(`${view} ×${cpu} ${tag} auf: ${brief(open)}`);
        L.log(`${view} ×${cpu} ${tag} zu:  ${brief(close)}`);
        await page.mouse.move(700, 500);
        await page.waitForTimeout(300);
      }
      await S.context.close();
    }
  result.zusammenfassung = summarizeGlide(result.runs);
}

function summarizeDirection(rs, cpu) {
  const first = L.stat(rs.map((d) => d.huelle.ersterSchrittProzent ?? null));
  const lags = rs.map((d) => d.kopfVerzugFrames);
  const out = {
    verpasstProzent: L.stat(rs.map((d) => d.verpasstProzent)),
    gleitenVerpasstProzent: L.stat(rs.map((d) => d.huelle.gleitfenster?.missedPct ?? null)),
    ersterSchrittProzent: first,
    groessterSchrittProzent: L.stat(rs.map((d) => d.huelle.groessterSchrittProzent ?? null)),
    kopfVerzugFrames: lags,
    inhaltVorherMontiertAlle: rs.every((d) => d.huelle.inhaltVorherMontiert === true),
    longTasksJeLauf: rs.map((d) => d.longTasks.length),
    loafJeLauf: rs.map((d) => d.loafSummary.zahl),
    fehler: rs.filter((d) => d.huelle.fehler || d.huelle.fehlt).length,
    abnahme: {
      // ×1: first step ≤ 15 % in every run; other throttling levels are noted, not judged
      ersterSchrittHoechstens15: cpu === 1 && first ? first.max <= FIRST_STEP_MAX_PCT : null,
      koepfeImSelbenFrame: lags.every((l) => l === 0),
    },
  };
  // r13-g5: the last head's right edge (board) and the overlay's glide below 1328 px
  if (rs.some((d) => 'kopfRechtsVerzugFrames' in d)) out.kopfRechtsVerzugFrames = rs.map((d) => d.kopfRechtsVerzugFrames ?? null);
  if (rs.some((d) => d.overlay && !d.overlay.fehlt)) {
    const ovFirst = L.stat(rs.map((d) => d.overlay?.ersterSchrittProzent ?? null));
    out.overlayErsterSchrittProzent = ovFirst;
    out.overlayGroessterSchrittProzent = L.stat(rs.map((d) => d.overlay?.groessterSchrittProzent ?? null));
    out.overlayGleitenVerpasstProzent = L.stat(rs.map((d) => d.overlay?.gleitfenster?.missedPct ?? null));
    out.overlayGleitMs = L.stat(rs.map((d) => d.overlay?.gleitMs ?? null));
    out.overlayFehler = rs.filter((d) => d.overlay?.fehler || d.overlay?.fehlt).length;
    out.abnahme.overlayErsterSchrittHoechstens15 = cpu === 1 && ovFirst ? ovFirst.max <= FIRST_STEP_MAX_PCT : null;
  }
  if (rs.some((d) => d.ablage)) {
    out.ablageErsterSchrittProzent = L.stat(rs.map((d) => d.ablage?.ersterSchrittProzent ?? null));
    out.ablageVerzugZurHuelleFrames = rs.map((d) => d.ablageVerzugZurHuelleFrames);
    out.ablageZwischenwerte = L.stat(rs.map((d) => d.ablage?.zwischenwerte ?? null));
    // the tray bar belongs to the export acceptance like the hull (P15-TEST-B1, P15-MESS-B6): ×1 first step ≤ 15 % in every
    // run, and in every run it starts in the hull's frame. When the bar moves in no run (the hour grid: same width, „keine
    // Bewegung“) there is nothing to judge.
    const trayShown = rs.some((d) => d.ablage?.index !== undefined);
    out.abnahme.ablageErsterSchrittHoechstens15 = trayShown && cpu === 1 && out.ablageErsterSchrittProzent ? out.ablageErsterSchrittProzent.max <= FIRST_STEP_MAX_PCT : null;
    out.abnahme.ablageImSelbenFrameWieHuelle = trayShown ? out.ablageVerzugZurHuelleFrames.every((l) => l === 0) : null;
  }
  if (WINDOW_RENDERS) {
    const names = [...new Set(rs.flatMap((d) => Object.keys(d.rendersFenster || {})))].sort();
    out.rendersFenster = Object.fromEntries(names.map((n) => [n, L.stat(rs.map((d) => (d.rendersFenster || {})[n] ?? 0))?.median ?? 0]));
  }
  return out;
}

function summarizeGlide(runs) {
  const out = {};
  for (const key of [...new Set(runs.map((r) => `${r.view} ×${r.cpu}`))]) {
    const rs = runs.filter((r) => `${r.view} ×${r.cpu}` === key);
    out[key] = {
      laeufe: rs.length,
      elemente: rs[0].items,
      oeffnen: summarizeDirection(rs.map((r) => r.open), rs[0].cpu),
      schliessen: summarizeDirection(rs.map((r) => r.close), rs[0].cpu),
      fehler: rs.flatMap((r) => r.errors).slice(0, 5),
    };
  }
  return out;
}

/** Ids of the items that carry a document (Dexie 'boardy', table item_documents). */
async function itemsWithDocument(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => resolve([]);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const q = db.transaction('item_documents', 'readonly').objectStore('item_documents').getAll();
            q.onsuccess = () => {
              resolve([...new Set(q.result.map((r) => r.itemId).filter(Boolean))]);
              db.close();
            };
            q.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        };
      }),
  );
}

/** The cold document: one fresh context per run, a card with a document, frames until the skeleton is gone. */
async function documentScenario(browser, result) {
  for (let run = 0; run < RUNS; run++) {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { page } = S;
    const { items } = await openView(S, 'board', { hud: false });
    const ids = await itemsWithDocument(page);
    if (ids.length === 0) throw new Error('dokument: kein Element mit Dokument im Bestand');
    const sel = ids.map((id) => `[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`).join(', ');
    // bring a card with a document right of the future panel into view
    await page.evaluate((s) => {
      const els = [...document.querySelectorAll(s)];
      const el = els.find((e) => e.getBoundingClientRect().left > 440 && e.getBoundingClientRect().right < innerWidth - 10) || els[0];
      if (el) el.scrollIntoView({ block: 'center' });
    }, sel);
    await page.waitForTimeout(600);
    const target = (await L.boardTargets(page)).find((t) => ids.includes(t.id));
    if (!target) throw new Error('dokument: kein Kasterl mit Dokument rechts der Leiste im Bild');
    await page.evaluate(() => {
      const w = window;
      w.__doc = { on: true, frames: [], t0: performance.now(), down: -1 };
      addEventListener('pointerdown', () => (w.__doc.down = Math.round(performance.now() - w.__doc.t0)), { capture: true, once: true });
      const tick = () => {
        if (!w.__doc.on) return;
        const p = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        const hint = p && p.querySelector('[data-detailshint="1"]');
        const chosen = p ? [...p.querySelectorAll('[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"]')].map((e) => (e.textContent || '').trim()) : [];
        const text = p ? [...p.querySelectorAll('p, h1, h2, h3, li, pre, table')].filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height > 0).length : 0;
        w.__doc.frames.push({ t: Math.round(performance.now() - w.__doc.t0), hint: hint ? Math.round(hint.getBoundingClientRect().top) : -1, reading: chosen.includes('Lesen'), text, pending: !!(p && p.querySelector('[data-docpending="1"]')) });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await L.clickAt(page, target);
    await page.waitForFunction(() => !!document.querySelector('[data-tabscene="active"] [data-panel="details"]') && !document.querySelector('[data-tabscene="active"] [data-panel="details"] [data-docpending="1"]'), null, { timeout: 10000 });
    await page.waitForTimeout(300);
    const { frames, down } = await page.evaluate(() => {
      window.__doc.on = false;
      return { frames: window.__doc.frames.filter((f) => f.hint >= 0), down: window.__doc.down };
    });
    const firstPending = frames.find((f) => f.pending);
    const lastPending = [...frames].reverse().find((f) => f.pending);
    const firstText = frames.find((f) => f.text > 0);
    const entry = {
      run,
      items,
      target: target.id,
      leereLeseFrames: frames.filter((f) => f.reading && f.text === 0).length,
      lesenWaehrendGeruest: frames.filter((f) => f.reading && f.pending).length,
      hinweisLageaenderungen: frames.slice(1).filter((f, i) => Math.abs(f.hint - frames[i].hint) > 1).length,
      geruestMs: firstPending && lastPending ? lastPending.t - firstPending.t : null,
      // r12fs/fs9: from the pointerdown to the first frame with text in the read card (includes the opening glide)
      ersterTextMs: firstText && down >= 0 ? firstText.t - down : null,
      frames: frames.length,
      errors: S.errors.slice(0, 3),
    };
    result.runs.push(entry);
    L.log(`dokument #${run}: leere Lese-Frames ${entry.leereLeseFrames} · Lageänderungen ${entry.hinweisLageaenderungen} · Gerüst ${entry.geruestMs} ms · erster Text ${entry.ersterTextMs} ms`);
    await S.context.close();
  }
  await libraryDocumentRuns(browser, result);
  const rs = result.runs;
  const lib = result.bibliothek;
  result.zusammenfassung = {
    laeufe: rs.length,
    leereLeseFrames: rs.map((r) => r.leereLeseFrames),
    hinweisLageaenderungen: rs.map((r) => r.hinweisLageaenderungen),
    geruestMs: L.stat(rs.map((r) => r.geruestMs)),
    ersterTextMs: L.stat(rs.map((r) => r.ersterTextMs)),
    bibliothek: {
      leereKarteFrames: lib.map((r) => r.kalt.leereKarteFrames),
      leereKarteFramesWarm: lib.map((r) => r.warm.leereKarteFrames),
      ersterTextKaltMs: L.stat(lib.map((r) => r.kalt.ersterTextMs)),
      ersterTextWarmMs: L.stat(lib.map((r) => r.warm.ersterTextMs)),
    },
    abnahme: {
      nieLeer: rs.every((r) => r.leereLeseFrames === 0),
      hoechstensEineLageaenderung: rs.every((r) => r.hinweisLageaenderungen <= 1),
      bibliothekNieLeer: lib.every((r) => r.kalt.leereKarteFrames === 0 && r.warm.leereKarteFrames === 0),
    },
  };
}

/**
 * r12fs/fs9 (V292b): the library opens its documents in reading – per run a fresh context, „Editor & Dateien“ through the
 * view switch, then a click on „Jahresziele“ (lib-1, the parser cold) and on „Packliste Wandern“ (lib-4, warm). Per frame: the
 * read card (the first element with a 1-px top border below `[data-docstate="read"]` of the pane), whether it is visible
 * (no ancestor up to the pane with opacity 0 or visibility hidden), its height and the number of its text blocks. An empty
 * card = visible with no text block. ersterTextMs = pointerdown → first frame with text.
 */
async function libraryDocumentRuns(browser, result) {
  result.bibliothek = [];
  for (let run = 0; run < RUNS; run++) {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { page } = S;
    await openView(S, 'board', { hud: false });
    await page.locator('[data-tabscene="active"]').getByRole('button', { name: 'Editor & Dateien', exact: true }).click();
    await page.waitForSelector('[data-tabscene="active"] [data-library]', { timeout: 20000 });
    await page.waitForTimeout(600);
    const entry = { run, errors: [] };
    for (const [key, doc, word] of [
      ['kalt', 'lib-1', 'Zehn Kilometer'],
      ['warm', 'lib-4', 'Regenjacke'],
    ]) {
      const button = page.locator(`[data-tabscene="active"] [data-docrow="${doc}"]`).getByRole('button', { name: /^(Dokument|Notiz): / });
      await button.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const box = await button.boundingBox();
      if (!box || box.y + box.height > 900) throw new Error(`dokument: Zeile ${doc} nicht im Bild`);
      await page.evaluate(() => {
        const w = window;
        w.__lib = { on: true, frames: [], t0: performance.now(), down: -1 };
        addEventListener('pointerdown', () => (w.__lib.down = Math.round(performance.now() - w.__lib.t0)), { capture: true, once: true });
        const tick = () => {
          if (!w.__lib.on) return;
          const pane = document.querySelector('[data-tabscene="active"] [data-pane]');
          const read = pane && pane.querySelector('[data-docstate="read"]');
          const card = read ? [...read.querySelectorAll('div')].find((d) => getComputedStyle(d).borderTopWidth === '1px') : null;
          let visible = false;
          let height = 0;
          let text = 0;
          if (card) {
            visible = true;
            for (let el = card; el && el !== pane.parentElement; el = el.parentElement) {
              const cs = getComputedStyle(el);
              if (cs.opacity === '0' || cs.visibility === 'hidden' || cs.display === 'none') visible = false;
            }
            height = Math.round(card.getBoundingClientRect().height);
            text = [...card.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, pre, table')].filter((e) => e.getBoundingClientRect().height > 0).length;
          }
          w.__lib.frames.push({ t: Math.round(performance.now() - w.__lib.t0), pane: pane ? pane.getAttribute('data-pane') : '', card: !!card, visible, height, text });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await L.clickAt(page, { x: box.x + Math.min(60, box.width / 2), y: box.y + box.height / 2 });
      await page.waitForFunction((w) => !!document.querySelector('[data-tabscene="active"] [data-pane]')?.textContent?.includes(w), word, { timeout: 10000 });
      await page.waitForTimeout(300);
      const { frames, down } = await page.evaluate(() => {
        window.__lib.on = false;
        return { frames: window.__lib.frames, down: window.__lib.down };
      });
      const mine = frames.filter((f) => f.pane === doc);
      const firstText = mine.find((f) => f.card && f.visible && f.text > 0);
      entry[key] = {
        doc,
        leereKarteFrames: mine.filter((f) => f.card && f.visible && f.text === 0).length,
        leereKarteHoehen: [...new Set(mine.filter((f) => f.card && f.visible && f.text === 0).map((f) => f.height))],
        ersterTextMs: firstText && down >= 0 ? firstText.t - down : null,
        frames: mine.length,
      };
    }
    entry.errors = S.errors.slice(0, 3);
    result.bibliothek.push(entry);
    L.log(`dokument Bibliothek #${run}: kalt leer ${entry.kalt.leereKarteFrames} (${entry.kalt.leereKarteHoehen.join('/')} px) · erster Text ${entry.kalt.ersterTextMs} ms · warm leer ${entry.warm.leereKarteFrames} · erster Text ${entry.warm.ersterTextMs} ms`);
    await S.context.close();
  }
}

/**
 * In the page, before any script of the app: per frame (rAF) until a card stands in the viewport with a size. The rAF time
 * stamp is the begin of that frame, not its presentation: the frame still runs the app's own work and its paint (FS1-HELL-B1).
 * So it also notes performance.now() at the end of that callback and the begin of the next frame (the card frame has been
 * painted by then); the long animation frame that holds the card frame is matched afterwards. The first frame is noted with
 * performance.now() as well – its rAF stamp can lie before the document's time origin (it came out as ≤ 0, FS1-HELL-B1).
 */
function coldWatchInit() {
  const w = window;
  if (w.top !== w) return;
  w.__cold = { cardAt: null, cardCallbackEnd: null, nextFrameAt: null, cardId: null, firstFrameTs: null, firstFrameNow: null, frames: 0 };
  const raf = w.requestAnimationFrame.bind(w);
  const next = (t) => {
    w.__cold.nextFrameAt = t;
  };
  const tick = (t) => {
    const c = w.__cold;
    if (c.firstFrameNow === null) {
      c.firstFrameTs = t;
      c.firstFrameNow = performance.now();
    }
    c.frames++;
    for (const el of document.querySelectorAll('[data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) {
        c.cardAt = t;
        c.cardId = el.getAttribute('data-itemid');
        c.cardCallbackEnd = performance.now();
        raf(next);
        return;
      }
    }
    raf(tick);
  };
  raf(tick);
}

/** Cold start up to the first drawn card: one fresh context per run (see the head of this file). */
async function coldStartScenario(browser, result) {
  const COLD_MAX_MS = 30000;
  // r14-wn3: CPUS throttles the cold page (CDP) – the iPad's ×4 as in the other scenarios; one summary per step (jeCpu)
  for (const cpu of CPUS) await coldStartRuns(browser, result, cpu, COLD_MAX_MS);
  const summary = (runs) => {
    const ok = runs.filter((r) => r.messbar);
    return {
      laeufe: runs.length,
      messbar: ok.length,
      ergebnis: ok.length === 0 ? 'nicht messbar' : ok.length < runs.length ? 'teilweise messbar' : 'messbar',
      kasterlGezeichnetMs: L.stat(ok.map((r) => r.kasterlGezeichnetMs)),
      erstesKasterlMs: L.stat(ok.map((r) => r.erstesKasterlMs)),
      naechsterFrameMs: L.stat(ok.map((r) => r.naechsterFrameMs)),
      ersterFrameMs: L.stat(ok.map((r) => r.ersterFrameMs)),
      fcpMs: L.stat(ok.map((r) => r.fcpMs)),
      domContentLoadedMs: L.stat(ok.map((r) => r.domContentLoadedMs)),
      longTasksJeLauf: ok.map((r) => r.longTasks.length),
      laengsteLongTaskMs: L.stat(ok.map((r) => Math.max(0, ...r.longTasks.map((t) => t.durMs)))),
      // r13-si1: syllable patterns (only in exports that have them)
      trennmusterMs: L.stat(ok.map((r) => r.trennmusterMs).filter((v) => v != null)),
      trennmusterVorBild: ok.filter((r) => r.trennmusterVorBild === true).length,
      // r14-wn3: how many cold pages came through a service worker (serve-dist --mit-sw)
      swGesteuert: ok.filter((r) => r.swGesteuert === true).length,
    };
  };
  result.zusammenfassung = summary(result.runs.filter((r) => r.cpu === CPUS[0]));
  if (CPUS.length > 1) result.jeCpu = Object.fromEntries(CPUS.map((cpu) => [cpu, summary(result.runs.filter((r) => r.cpu === cpu))]));
}

async function coldStartRuns(browser, result, cpu, COLD_MAX_MS) {
  for (let run = 0; run < RUNS; run++) {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { context, page } = S;
    let entry;
    try {
      const { items } = await openView(S, 'board', { hud: false });
      // r14-wn3: a delivered export (serve-dist --mit-sw) registers its service worker – the cold start then is the worker's,
      // once it is active (bounded; without a worker nothing waits); swGesteuert below says which way the cold page came
      await page
        .evaluate(() => (navigator.serviceWorker ? Promise.race([navigator.serviceWorker.getRegistration().then((r) => r && navigator.serviceWorker.ready), new Promise((ok) => setTimeout(ok, 20000))]) : null))
        .catch(() => null);
      await page.close();
      await context.addInitScript(coldWatchInit);
      const cold = await context.newPage();
      const errors = [];
      cold.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
      const cdp = await context.newCDPSession(cold);
      await cdp.send('Network.clearBrowserCache');
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      await cold.goto(`${BASE}/`, { waitUntil: 'commit', timeout: 60000 });
      const drawn = await cold.waitForFunction(() => window.__cold && window.__cold.nextFrameAt !== null, null, { timeout: COLD_MAX_MS }).then(
        () => true,
        () => false,
      );
      await L.sleep(500); // paint timing entries arrive after the frame was presented
      const data = await cold.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');
        const c = window.__cold || {};
        // the long animation frame that holds the card frame (its end = rendering of that frame done), if the frame was long
        const loaf = c.cardCallbackEnd == null ? null : (window.__perfLoaf || []).find((e) => e.start <= c.cardCallbackEnd && c.cardCallbackEnd <= e.start + e.dur) ?? null;
        const loafEnd = loaf ? loaf.start + loaf.dur : null;
        const drawnAt = loafEnd ?? c.nextFrameAt ?? null;
        const until = drawnAt ?? performance.now();
        return {
          cold: c,
          loafEnd,
          loafSupported: window.__perfLoafSupported ?? null,
          drawnAt,
          responseEnd: nav ? nav.responseEnd : null,
          domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
          load: nav ? nav.loadEventEnd : null,
          fcp: fcp ? fcp.startTime : null,
          longTasks: (window.__perfLongTasks || []).filter((e) => e.start <= until).map((e) => ({ atMs: Math.round(e.start), durMs: Math.round(e.dur) })),
          // r13-si1: the syllable patterns (their own bundle `de-1996-….js`): when they were there – before the card frame, the first
          // height already holds the soft hyphens; after it, a title with an overlong word is laid out once more without springs
          patterns: (performance.getEntriesByType('resource').find((e) => /\/de-1996-[^/]*\.js/.test(e.name)) || {}).responseEnd ?? null,
          sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
        };
      });
      const r0 = (n) => (typeof n === 'number' && n > 0 ? L.round(n, 0) : null);
      entry = {
        run,
        cpu,
        items,
        messbar: drawn,
        grund: drawn ? null : `kein Kasterl im Bild nach ${COLD_MAX_MS / 1000} s`,
        // headline (FS1-HELL-B1): the card frame painted = end of its long animation frame, else the begin of the next frame
        kasterlGezeichnetMs: drawn ? r0(data.drawnAt) : null,
        kasterlGezeichnetQuelle: !drawn ? null : data.loafEnd != null ? 'long-animation-frame' : 'naechster-frame',
        erstesKasterlMs: drawn ? L.round(data.cold.cardAt, 0) : null, // begin of the frame (rAF stamp), as in the first Vorher file
        kasterlRueckrufEndeMs: drawn ? r0(data.cold.cardCallbackEnd) : null,
        naechsterFrameMs: drawn ? r0(data.cold.nextFrameAt) : null,
        kasterlLoafEndeMs: r0(data.loafEnd),
        loafUnterstuetzt: data.loafSupported,
        kasterl: data.cold.cardId ?? null,
        ersterFrameMs: r0(data.cold.firstFrameNow),
        ersterFrameStempelMs: typeof data.cold.firstFrameTs === 'number' ? L.round(data.cold.firstFrameTs, 1) : null,
        antwortEndeMs: r0(data.responseEnd),
        domContentLoadedMs: r0(data.domContentLoaded),
        loadMs: r0(data.load),
        fcpMs: r0(data.fcp),
        // r13-si1: syllable patterns loaded (response end of their bundle) and whether before the card frame
        trennmusterMs: r0(data.patterns),
        trennmusterVorBild: data.patterns == null || data.drawnAt == null ? null : data.patterns <= data.drawnAt,
        swGesteuert: data.sw,
        longTasks: data.longTasks,
        errors: [...S.errors, ...errors].slice(0, 3),
      };
    } catch (e) {
      entry = { run, cpu, messbar: false, grund: String(e).slice(0, 300), errors: S.errors.slice(0, 3) };
    }
    result.runs.push(entry);
    L.log(`kaltstart ×${cpu} #${run}${entry.swGesteuert ? ' (Service Worker)' : ''}: ${entry.messbar ? `Kasterl gezeichnet ${entry.kasterlGezeichnetMs} ms (${entry.kasterlGezeichnetQuelle}; Frame-Beginn ${entry.erstesKasterlMs}, nächster Frame ${entry.naechsterFrameMs}) · erster Frame ${entry.ersterFrameMs} ms · FCP ${entry.fcpMs} ms · DOMContentLoaded ${entry.domContentLoadedMs} ms · Long Tasks ${entry.longTasks.length}${entry.trennmusterMs != null ? ` · Trennmuster ${entry.trennmusterMs} ms (${entry.trennmusterVorBild ? 'vor' : 'nach'} dem Bild)` : ''}` : `nicht messbar (${entry.grund})`}`);
    await context.close();
  }
}

const METHODE = {
  gleiten:
    'Gleiten der Details-Hülle beim Öffnen (Klick auf ein Kasterl rechts der künftigen Leiste; im Kalender seit r13-u2 erst ein Klick auf einen Block außerhalb der Messung, er zeigt die Detailkarte, gemessen ab der Taste I) und Schließen (Esc; ein erstes Esc beendet vorher außerhalb der Messung die Titelbearbeitung): rAF-Logger wie PROTOKOLL §6c (Fenster ab pointerdown bzw. keydown bis 1100 bzw. 800 ms danach), je Frame Breite der Hülle, linke Kante des ersten Spaltenkopfs (Board) bzw. Breite der ersten Tagesspalte (Kalender), Details montiert, Breite der Ablage-Leiste (Kalender, Schritte bis 1,5 px zählen nicht: Kantenlinie). Erster Schritt = erster Frame mit Breitenänderung in % des Wegs (§6e); Gleitfenster = ein Frame vor dem ersten Schritt bis 300 ms nach der letzten Änderung; Kopf-Verzug in Frames (0 = selber Frame). Abnahme ×1: erster Schritt ≤ 15 %, Köpfe im selben Frame; ×4 notiert. Chrome headless, 1440 × 900, Maus, Uhr KW 41; CPU-Drosselung per CDP nur im Messfenster; je Ansicht und Stufe eine Sitzung, 1 Aufwärmlauf + RUNS Läufe.',
  dokument:
    'Kaltes Dokument (r12-p08 „Element mit Dokument“, r12c/p15-test Anf. 4): je Lauf ein frischer Browser-Kontext, Klick auf ein Kasterl mit Dokument; je Frame „Lesen“ gewählt, Zahl der Textblöcke der Lesekarte, Gerüst noch da, Oberkante der Hinweiszeile. Abnahme: kein leerer Lese-Frame, höchstens eine Lageänderung der Hinweiszeile. Seit r12fs/fs9 dazu „erster Text“ (pointerdown bis zum ersten Frame mit Text, mit dem Gleiten) und die Bibliothek: je Lauf ein frischer Kontext, „Editor & Dateien“ über den Reiter, Klick auf „Jahresziele“ (Parser kalt) und „Packliste Wandern“ (warm); je Frame Lesekarte sichtbar (kein Vorfahr mit opacity 0 oder visibility hidden), Höhe, Zahl der Textblöcke; leere Karte = sichtbar ohne Textblock. Chrome headless, 1440 × 900, Uhr KW 41, keine Drosselung.',
  kaltstart:
    'Kaltstart (r12fs/fs1-hell Anf. 0): je Lauf ein frischer Browser-Kontext; Testdaten über die Adresse (sonst kein Kasterl), danach HTTP-Cache geleert (CDP Network.clearBrowserCache) und eine neue Seite auf das Wochenboard. Gemessen ab Navigationsbeginn (performance.timeOrigin) bis zum ersten Frame (rAF), in dem ein Kasterl mit Größe im Bild steht. Kopfzahl „Kasterl gezeichnet“ (ab FS1-HELL-B1): Ende des Long Animation Frame, der diesen Frame enthält, sonst Beginn des nächsten Frames; daneben Frame-Beginn (rAF-Stempel, wie in der ersten Vorher-Datei), Ende des eigenen Rückrufs, erster Frame (performance.now()); dazu Antwortende, DOMContentLoaded, load, First Contentful Paint und Long Tasks bis dahin. Kein Kasterl nach 30 s: Lauf „nicht messbar“. Chrome headless, 1440 × 900, Uhr KW 41, keine Drosselung, kein HUD. r14-wn3: CPUS=1,4 drosselt die kalte Seite per CDP (Zusammenfassung je Stufe in jeCpu); an einem Export mit Service Worker (serve-dist --mit-sw) wartet der erste Aufruf, bis der Worker aktiv ist, und swGesteuert zählt die kalten Seiten, die über ihn kamen.',
};

(async () => {
  const browser = await L.launch();
  const result = {
    datum: L.today(),
    paket: PAKET,
    label: LABEL,
    szenario: SCENARIO,
    base: BASE,
    export: PROD,
    stand: await L.readStand(BASE),
    seed: SEED,
    viewport: SCENARIO === 'gleiten' ? GLIDE_FF.viewport : L.FFS.desktop.viewport,
    renderZaehlung: WINDOW_RENDERS ? 'Render-Fenster von renderProbe (Perf-HUD an) und React-DevTools-Hook' : 'React-DevTools-Hook (Namen nur am Dev-Server)',
    methode: METHODE[SCENARIO] || '',
    runs: [],
  };
  let failed = null;
  try {
    if (SCENARIO === 'gleiten') await glideScenario(browser, result);
    else if (SCENARIO === 'dokument') await documentScenario(browser, result);
    else if (SCENARIO === 'kaltstart') await coldStartScenario(browser, result);
    else throw new Error(`SCENARIO ${SCENARIO} unbekannt (gleiten, dokument, kaltstart)`);
  } catch (e) {
    failed = e;
    result.abbruch = String(e).slice(0, 500);
  } finally {
    await browser.close();
  }
  // an aborted run is no result: it goes to the workshop (.werkstatt/perf-tools/), tests/perf/ keeps only complete runs
  const file = L.writeResult(L.env('OUT', '') || (failed ? L.abortPath(PAKET, LABEL) : L.resultPath(PAKET, LABEL)), result);
  L.log(`Ergebnis: ${file}`);
  if (SCENARIO === 'gleiten') {
    for (const [k, v] of Object.entries(result.zusammenfassung ?? {})) {
      const d = (s) => `verpasst ${s.verpasstProzent?.median} % · Gleiten ${s.gleitenVerpasstProzent?.median} % · 1. Schritt ${s.ersterSchrittProzent?.min}–${s.ersterSchrittProzent?.max} % · Kopf-Verzug ${s.kopfVerzugFrames.join('/')}${s.ablageErsterSchrittProzent ? ` · Ablage ${s.ablageErsterSchrittProzent.min}–${s.ablageErsterSchrittProzent.max} %, Verzug ${s.ablageVerzugZurHuelleFrames.join('/')}` : ''}${s.kopfRechtsVerzugFrames ? ` · Kopf rechts ${s.kopfRechtsVerzugFrames.join('/')}` : ''}${s.overlayErsterSchrittProzent ? ` · Overlay 1. Schritt ${s.overlayErsterSchrittProzent.min}–${s.overlayErsterSchrittProzent.max} %, Gleiten ${s.overlayGleitenVerpasstProzent?.median} %` : ''}`;
      L.log(`${k} auf: ${d(v.oeffnen)}`);
      L.log(`${k} zu:  ${d(v.schliessen)}`);
    }
  } else if (result.zusammenfassung) L.log(JSON.stringify(result.zusammenfassung));
  if (failed) {
    console.error(failed);
    process.exit(1);
  }
})();
