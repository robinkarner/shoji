// Latency of the details from outside (r12c/p15-mess, Auftrag runde12-los-c Paket 15-mess Anf. 4c–e; the latency case of
// Los B P8+9 Anf. 7, N046). Taken over from the scratch script
// r12s/p08/latenz.cjs of Los B with the definitions of the Gemeinsame Regeln of Los C (LEISTUNG-5, LEISTUNG-16).
//
// SCENARIO=details (default): click on a card (board) or a block (calendar) right of the future side panel; per frame
// (rAF) from pointerup: selection shown on the card (aria-label „ausgewählt“ / data-selected), width of the details hull,
// details mounted ([data-panel="details"]), title readable in the details. Times in ms after pointerup up to the first
// frame with that property. „ganz offen“ = first frame with the final hull width that stays unchanged for the next three
// frames. Long tasks and long animation frames from pointerdown up to 1 s after „ganz offen“. Then a switch to another
// card while the panel is open (time until the new title stands in the details, does the hull close?), then Esc.
// Renders: the React DevTools hook (names only on the dev server). Targets (Los B P8+9 Anf. 7, export ×1): first visible
// reaction ≤ 50 ms, no long task > 50 ms, fully open ≤ 300 ms, switch ≤ 50 ms without closing.
// r13-kb2 (KB2-E3): „Leiste ab“ counts in frames as well – the tracker's rAF callbacks after pointerup up to and including the
// first one with a hull width > 0 (the same frame whose time is „Leiste ab“ in ms), per view median and range over the runs;
// target: median at most 3 frames (≈ 50 ms at 60 Hz). Output line and result file give both (ms and frames).
// RENDERS=fenster (details only): Perf-HUD on and the render window of renderProbe around opening, switching and closing –
// readable names on the export as well (Inspector, InspectorOverlay, DetailsSide, Board, Card, …). The HUD has its own
// per-frame callback, so latencies of such a run are not comparable with a run without HUD (P15M-H3): render counts and
// latency come from separate runs. Default RENDERS=hook: no HUD, the DevTools hook (names on the dev server only).
// SCENARIO=theme: Perf-HUD on, per view a quiet window and one around a light/dark click in the render window of
// renderProbe (window.__appRenderWindow) – the plausibility rule needs the counter case > 0 in the same run.
//
// R13-KB2-V1: the verdict „leisteAbHoechstens3Frames“ only over complete runs (as many as RUNS, none with an error or without
// „Leiste ab“), else null with the reason in „leisteAbUrteilFehlt“.
// R13-G22-B4: VIEWS=canvas – the pinboard (reached by the view switch from the board): a card left of the future overlay is chosen
// by a click, the details open on the key I (times from the keydown's mark), then a click on another card while they are open, Esc.
// R13-G19-B1: KATEGORIEN=1 – three categories per column and one on every second item (lib.cjs labelScene), written once the data
// stand; the result file names the number („kategorien“).
// r14-tp3 (Auftrag runde14-1.1-tagesplan TP3 Abnahme (e), R14-TP2-B2): VIEWS=dayplan – the day plan of today (/tagesplan): a card
// of its timeline left of the details (they open on the right beside the day, TP-E10) is clicked as the board's, the same frames and
// marks (the card's data-itemid with data-inline, „ausgewählt“ in its name, the details' hull); compare VIEWS=board,dayplan.
// Parameters (environment): BASE (http://localhost:8088 | :8091 export via npm run perf:dist), RUNS (5, plus one warm-up),
// CPUS (1 | 1,4), VIEWS (board,calendar; also calendar-hours, canvas, dayplan), SEED (address query; default the standard seed SEED_STANDARD
// of lib.cjs), KATEGORIEN (1 = categories in the scene), LABEL (part of the file name and of the result), PAKET (p15-mess), OUT
// (explicit result file; must not exist), RENDERS (hook | fenster, see above).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21); an aborted run goes to
// .werkstatt/perf-tools/ instead. Since Los B P10 a click also starts editing the card title: the first Esc ends the editing
// (outside the measurement), the measured Esc closes.
//   BASE=http://localhost:8091 CPUS=1 LABEL=export node tests/perf/tools/latenz.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const PROD = L.isExport(BASE);
const SCENARIO = L.env('SCENARIO', 'details');
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const VIEWS = L.envList('VIEWS', 'board,calendar');
const SEED = L.env('SEED', L.SEED_STANDARD);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p15-mess');
const RENDERS = L.env('RENDERS', 'hook');
/** R13-G19-B1: KATEGORIEN=1 – three categories per column, every second item with one (lib.cjs labelScene). */
const CATEGORIES = L.env('KATEGORIEN', '') === '1';
const WINDOW_RENDERS = RENDERS === 'fenster';
const BUDGET = L.BUDGET;
/** Long-task window after „ganz offen“ (Gemeinsame Regeln: the parts mounted after the glide count as well). */
const AFTER_OPEN_MS = 1000;
/** KB2-E3: „Leiste ab“ in the median at most this many frames (≈ 50 ms at 60 Hz). */
const LEISTE_AB_FRAMES = 3;
const NAMES = ['BoardScreen', 'Board', 'ColumnHeaderImpl', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'Inspector', 'TitleField', 'DocumentEditor', 'MarkdownReader', 'Topbar', 'DragLayer', 'DetailsSide', 'CalendarScreen', 'Calendar'];

/** Per-frame tracker: selection on the clicked target, hull width, details mounted, title text in the details. */
async function trackStart(page, id, title) {
  await page.evaluate(
    ({ id, title }) => {
      const w = window;
      w.__lat = { on: true, frames: [] };
      const tick = () => {
        if (!w.__lat.on) return;
        const sc = document.querySelector('[data-tabscene="active"]');
        const sel = CSS.escape(id);
        // R13-G22-B4: on the pinboard the card is `data-canvascard`, chosen = data-chosen „1“
        const card = sc && (sc.querySelector(`[data-itemid="${sel}"][data-inline="1"]`) || sc.querySelector(`[data-calpage="current"] [data-itemid="${sel}"][data-selected]`) || sc.querySelector(`[data-canvascard="${sel}"]`));
        const label = card ? card.getAttribute('aria-label') || '' : '';
        const selected = card ? /ausgewählt/.test(label) || card.getAttribute('data-selected') === 'true' || card.getAttribute('data-chosen') === '1' : false;
        // R13-G22-B4: the pinboard's details are an overlay without the item panel (a note's or document's details) – there the open
        // overlay counts as mounted
        const openOverlay = sc && sc.querySelector('[data-overlay="details"][data-overlaystate="open"]');
        const panel = (sc && sc.querySelector('[data-panel="details"]')) || openOverlay;
        const side = sc && sc.querySelector('[data-side="details"]');
        const hullEl = side || (panel && panel.parentElement);
        const hullW = hullEl ? hullEl.getBoundingClientRect().width : 0;
        // R13-G22-B4: an overlay (the pinboard's details) slides in by its transform – its part inside the window counts
        const ov = sc && sc.querySelector('[data-overlay="details"]');
        const or = ov ? ov.getBoundingClientRect() : null;
        const overlayShown = or ? Math.max(0, Math.min(or.width, or.left >= innerWidth / 2 ? innerWidth - or.left : or.right)) : 0;
        const hull = ov ? Math.max(side ? hullW : 0, overlayShown) : hullW;
        const titleIn = !!panel && (panel.textContent || '').includes(title);
        // r13-u2: the calendar's detail card – placed (visible) for this item; since r13-kd3 the title is edited in the block, the
        // card holds no title any more (R13-G22-B4: the card's time was null in every run) – the card names its item instead
        const cardEl = sc && sc.querySelector('[data-detailcard]');
        const cardShown = !!cardEl && cardEl.getAttribute('data-detailcard') === id && getComputedStyle(cardEl).visibility === 'visible';
        w.__lat.frames.push({ t: performance.now(), selected, hull: Math.round(hull * 10) / 10, mounted: !!panel, titleIn, card: cardShown });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { id, title },
  );
}

async function trackStop(page) {
  return page.evaluate(() => {
    window.__lat.on = false;
    return window.__lat.frames;
  });
}

/** First frame at the final width that keeps it for the next three frames (Gemeinsame Regeln, LEISTUNG-16). */
function fullyOpenIndex(frames, width) {
  for (let i = 0; i < frames.length; i++) {
    if (Math.abs(frames[i].hull - width) > 0.5) continue;
    const next = frames.slice(i + 1, i + 4);
    if (next.length === 3 && next.every((f) => Math.abs(f.hull - width) <= 0.5)) return i;
  }
  return -1;
}

/** A frame in which the details hull has a width (> 0; half a pixel against rounding): „Leiste ab“. */
const hullShown = (f) => f.hull > 0.5;

/**
 * Times (ms after `up`) of the first frame with: selection shown, details mounted, title readable, hull > 0, fully open; and
 * „Leiste ab“ in frames (KB2-E3): the frames after `up` up to and including the first with hull > 0 – 1 = the first frame after
 * pointerup already shows the hull.
 */
function latencies(frames, up, width) {
  const after = frames.filter((f) => f.t >= up);
  const first = (pred) => {
    const f = after.find(pred);
    return f ? L.round(f.t - up, 0) : null;
  };
  const iOpen = fullyOpenIndex(after, width);
  const iStart = after.findIndex(hullShown);
  return {
    selected: first((f) => f.selected),
    card: first((f) => f.card),
    mounted: first((f) => f.mounted),
    titleReadable: first((f) => f.titleIn),
    hullStart: first(hullShown),
    hullStartFrames: iStart >= 0 ? iStart + 1 : null,
    hullOpen: iOpen >= 0 ? L.round(after[iOpen].t - up, 0) : null,
    framesAfterUp: after.length,
  };
}

/** Missed frames inside [from, to] of the tracker frames (§6e glide window). */
function missedIn(frames, from, to) {
  const win = frames.filter((f) => f.t >= from && f.t <= to);
  let missed = 0;
  let max = 0;
  for (let i = 1; i < win.length; i++) {
    const dt = win[i].t - win[i - 1].t;
    missed += Math.max(0, Math.round(dt / BUDGET) - 1);
    if (dt > max) max = dt;
  }
  const n = Math.max(0, win.length - 1);
  return { frames: n, missed, missedPct: n + missed > 0 ? L.round((100 * missed) / (n + missed), 1) : 0, maxFrameMs: L.round(max, 1) };
}

/** r14-tp3: the day plan's address (the views of lib.cjs VIEW_PATH are the board's and the calendar's). */
const DAYPLAN_PATH = '/tagesplan';

async function openView(S, view, opts) {
  const { page } = S;
  if (!L.VIEW_PATH[view] && view !== 'canvas' && view !== 'dayplan') throw new Error(`VIEWS: unbekannte Ansicht ${view} (board, calendar, calendar-hours, canvas, dayplan)`);
  // a fresh context on the dev server seeds the standard seed by itself (__DEV__); everything else loads via the address
  if (PROD || SEED !== L.SEED_STANDARD || opts.hud) await L.loadSeedProd(page, BASE, SEED, { hud: !!opts.hud });
  // R13-G19-B1 (KATEGORIEN=1): the categories written once the data stand, then the view loads again with them
  let labelled = 0;
  if (CATEGORIES) {
    await L.gotoReady(page, BASE, '/');
    labelled = await L.labelScene(page);
  }
  // R13-G22-B4: the pinboard shows no „KW“ for waitReady – the board first, then the view switch
  await L.gotoReady(page, BASE, view === 'canvas' ? '/' : view === 'dayplan' ? DAYPLAN_PATH : L.VIEW_PATH[view]);
  if (view === 'dayplan') {
    await page.waitForSelector('[data-tabscene="active"] [data-dayrail]', { timeout: 60000 });
    await page.waitForTimeout(800);
  }
  if (view === 'canvas') {
    // R14-GF8-B1 (Sammelrunde Los 1.0.1): the views are tabs of the top bar (role tab, ViewTabs), outside the scene
    await page.locator('[data-viewswitch]').getByRole('tab', { name: 'Pinnwand', exact: true }).first().click();
    await page.waitForSelector('[data-tabscene="active"][data-view="canvas"] [data-canvascard]', { timeout: 60000 });
    await page.waitForTimeout(800);
  }
  if (view === 'calendar-hours') {
    await L.showHours(page);
    await revealHourBlocks(page);
  }
  if (CATEGORIES && !view.startsWith('calendar') && view !== 'canvas') {
    const shown = await page.evaluate(() => document.querySelectorAll('[data-tabscene="active"] [data-label]').length);
    if (shown < 10) throw new Error(`KATEGORIEN=1: nur ${shown} Kategorien im Bild`);
  }
  return { items: await L.countItems(page), labelled };
}

/**
 * R13-G22-B4: pinboard cards left of the future details (the overlay on the right, PANEL_SIDE_DEFAULTS pinnwand), whole in the
 * window below the bar and hit at their centre; the title is the card's name after its kind („Notiz: Einkauf“ → „Einkauf“).
 */
async function canvasTargets(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-canvascard]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 140 || r.bottom > innerHeight - 40 || r.width < 80 || r.left < 20 || r.right > innerWidth - 480) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 2));
      if (!hit || !el.contains(hit)) continue;
      const name = (el.getAttribute('aria-label') || '').replace(/^[^:]*:\s*/, '').split(',')[0];
      out.push({ id: el.getAttribute('data-canvascard'), title: name, x: r.left + r.width / 2, y: r.top + Math.min(20, r.height / 2), left: r.left });
    }
    out.sort((a, b) => a.y - b.y || a.left - b.left);
    return out;
  });
}

/**
 * r14-tp3: the day plan's cards (timeline and list without a clock time) left of the future details (on the right beside the day,
 * ≈ 420 px), whole in the window below the head and hit at their centre; the title is the first part of the card's name.
 */
async function dayplanTargets(page) {
  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-dayplan="live"] [data-itemid][data-inline="1"]')) {
      const r = el.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 40 || r.width < 100 || r.left < 20 || r.right > innerWidth - 440) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !el.contains(hit) || hit.closest('[data-checkfor]')) continue;
      out.push({ id: el.getAttribute('data-itemid'), title: (el.getAttribute('aria-label') || '').split(',')[0], x: r.left + Math.min(r.width / 2, 120), y: r.top + r.height / 2, left: r.left });
    }
    out.sort((a, b) => a.y - b.y || a.left - b.left);
    return out;
  });
}

/**
 * R13-G22-B4: one run on the pinboard. The card is chosen first by a click (outside the measurement); the details open on the key
 * I (the pinboard's way, canvasCommands; with the mouse also its menu „Details“) – the times count from that keydown's own time
 * stamp; then a click on another card while they are open (its pointerup), Esc.
 */
async function canvasRun(S, view, cpu, run, items, targetsInView, a, b) {
  const { page } = S;
  await L.clickAt(page, a);
  await page.waitForFunction((id) => document.querySelector(`[data-tabscene="active"] [data-canvascard="${CSS.escape(id)}"]`)?.getAttribute('data-chosen') === '1', a.id, { timeout: 5000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'open');
  await trackStart(page, a.id, a.title);
  const mOpen = await L.measure(S, () => page.keyboard.press('i'), { cpu, landMs: 1600 });
  const fOpen = await trackStop(page);
  const rOpen = await page.evaluate(() => window.__axisRenders.read());
  const wOpen = await windowStop(page);
  // the logger's mark of the keydown (as the pointerup of the other views: page time when the event is handled)
  const keyAt = mOpen.startMark === 'key' ? mOpen.startAt : null;
  const width = fOpen.length ? fOpen[fOpen.length - 1].hull : 0;
  const latOpen = keyAt !== null ? latencies(fOpen, keyAt, width) : { error: 'kein keydown' };
  const glide = keyAt !== null && latOpen.hullStart !== null && latOpen.hullOpen !== null ? missedIn(fOpen, keyAt + latOpen.hullStart - BUDGET, keyAt + latOpen.hullOpen + 300) : null;
  // long tasks from the keydown to 1 s after „ganz offen“ (relative to the keydown)
  const longTasks = mOpen.longTasks.filter((e) => latOpen.hullOpen === null || latOpen.hullOpen === undefined || e.atMs <= latOpen.hullOpen + AFTER_OPEN_MS);
  await page.waitForSelector('[data-tabscene="active"] [data-overlay="details"][data-overlaystate="open"]', { timeout: 5000 });
  await page.waitForTimeout(400);
  const list2 = await canvasTargets(page);
  const b2 = list2.find((c) => c.id === b.id) || list2.find((c) => c.id !== a.id) || b;
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'switch');
  await trackStart(page, b2.id, b2.title);
  const mSwitch = await L.measure(S, () => L.clickAt(page, b2), { cpu, landMs: 900 });
  const fSwitch = await trackStop(page);
  const rSwitch = await page.evaluate(() => window.__axisRenders.read());
  const wSwitch = await windowStop(page);
  const upSwitch = await lastUp(page);
  const latSwitch = upSwitch !== null ? latencies(fSwitch, upSwitch, width) : { error: 'kein pointerup' };
  const hullMin = fSwitch.length ? Math.min(...fSwitch.map((f) => f.hull)) : null;
  await page.waitForTimeout(300);
  const editing = await L.endTitleEditing(page);
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'close');
  const mClose = await L.measure(S, () => page.keyboard.press('Escape'), { cpu, landMs: 800 });
  const rClose = await page.evaluate(() => window.__axisRenders.read());
  const wClose = await windowStop(page);
  // closed: the overlay no longer open
  await page.waitForFunction(() => !document.querySelector('[data-tabscene="active"] [data-overlay="details"][data-overlaystate="open"]'), null, { timeout: 5000 });
  await page.waitForTimeout(400);
  return {
    view,
    cpu,
    run,
    items,
    targetsInView,
    target: a.id,
    open: { trigger: 'Taste I bei gewählter Karte (Zeiten ab keydown)', lat: latOpen, width, glide, missedPct: mOpen.missedPct, maxFrameMs: mOpen.max, longTasks, loafSupported: mOpen.loafSupported, loaf: mOpen.loaf, loafSummary: L.loafSummary(mOpen.loaf), renders: rOpen, rendersFenster: wOpen },
    switch: { to: b2.id, lat: latSwitch, hullMin, hullClosed: hullMin !== null && hullMin < width - 0.5, missedPct: mSwitch.missedPct, maxFrameMs: mSwitch.max, longTasks: mSwitch.longTasks, loafSummary: L.loafSummary(mSwitch.loaf), renders: rSwitch, rendersFenster: wSwitch },
    close: { editingEndedFirst: editing, missedPct: mClose.missedPct, maxFrameMs: mClose.max, longTasks: mClose.longTasks, loafSummary: L.loafSummary(mClose.loaf), renders: rClose, rendersFenster: wClose },
    errors: S.errors.slice(0, 3),
  };
}

/** Where the earliest timed block of the page should stand after revealHourBlocks (px from the window's top). */
const HOUR_BLOCKS_AT = 300;

/**
 * r13-kb2: the hour grid scrolled so that its earliest timed block stands near the top of the window. Since r13-kf2 the items of a
 * time range stand in the day row of the hour view, so at the grid's first hour (8:00) the standard seed's KW 41 held one block in
 * view and the run broke off („zu wenige Ziele im Bild“). Blocks inside the grid's vertical scroller only (the day row lies outside);
 * returns the scroll offset applied (0 when the grid has no timed block or needs none).
 */
async function revealHourBlocks(page) {
  const moved = await page.evaluate((at) => {
    const scrollerOf = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 10) return p;
      }
      return null;
    };
    let first = null;
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]')) {
      const sc = scrollerOf(el);
      if (!sc || sc.contains(el.closest('[data-tabscene="active"]'))) continue;
      const top = el.getBoundingClientRect().top + sc.scrollTop;
      if (!first || top < first.top) first = { sc, top };
    }
    if (!first) return 0;
    const before = first.sc.scrollTop;
    first.sc.scrollTop = Math.max(0, first.top - at);
    return Math.round(first.sc.scrollTop - before);
  }, HOUR_BLOCKS_AT);
  await page.waitForTimeout(500);
  L.log(`calendar-hours: Stundenraster um ${moved} px gerollt (erster Block mit Uhrzeit bei etwa ${HOUR_BLOCKS_AT} px)`);
  return moved;
}

/** Last pointerup in page time (the marks of the logger). */
async function lastUp(page) {
  return page.evaluate(() => {
    const m = window.__marks.filter((x) => x[0] === 'up');
    return m.length ? m[m.length - 1][1] : null;
  });
}

/**
 * r13-u2 (Auftrag runde13-oberflaeche U2 requirement 9, U-E7): in the calendar a click opens the detail card, the panel comes on
 * „Details“ in the card's head (until R13-G22-B4 on the key I, which since r13-kd3 lands in the card's focused title). One run:
 * click → card (selection and the card with the title, ms after pointerup; long tasks up to 1 s after the card stands), then
 * „Details“ → panel (the details' latency, ms after that pointerup), a switch with the panel open, Esc.
 */
async function calendarRun(S, view, cpu, run, items, targetsInView, a, b) {
  const { page } = S;
  // card on the click
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'card');
  await trackStart(page, a.id, a.title);
  const mCard = await L.measure(S, () => L.clickAt(page, a), { cpu, landMs: 1200 });
  const fCard = await trackStop(page);
  const rCard = await page.evaluate(() => window.__axisRenders.read());
  const wCard = await windowStop(page);
  const upCard = await lastUp(page);
  const latCard = upCard !== null ? latencies(fCard, upCard, 0) : { error: 'kein pointerup' };
  const cardEnd = mCard.upAtMs !== undefined && latCard.card !== null ? mCard.upAtMs + latCard.card + AFTER_OPEN_MS : Infinity;
  const cardLongTasks = mCard.longTasks.filter((e) => e.atMs <= cardEnd);
  await page.waitForSelector('[data-tabscene="active"] [data-detailcard]', { timeout: 5000 });
  await page.waitForTimeout(400);
  // the panel on „Details“ in the card's head (R13-G22-B4: since r13-kd3 the card's title field takes the focus when the card
  // opens, so the key I typed into the title and the panel never came – the run broke off here)
  const detailsButton = page.locator('[data-tabscene="active"] [data-detailcard]').getByRole('button', { name: 'Details', exact: true });
  const box = await detailsButton.boundingBox();
  if (!box) throw new Error('Kalender: „Details“ im Kopf der Karte nicht gefunden');
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'open');
  await trackStart(page, a.id, a.title);
  const mOpen = await L.measure(S, () => L.clickAt(page, at), { cpu, landMs: 1600 });
  const fOpen = await trackStop(page);
  const rOpen = await page.evaluate(() => window.__axisRenders.read());
  const wOpen = await windowStop(page);
  const upOpen = await lastUp(page);
  const width = fOpen.length ? fOpen[fOpen.length - 1].hull : 0;
  const latOpen = upOpen !== null ? latencies(fOpen, upOpen, width) : { error: 'kein pointerup' };
  const glide = upOpen !== null && latOpen.hullStart !== null && latOpen.hullOpen !== null ? missedIn(fOpen, upOpen + latOpen.hullStart - BUDGET, upOpen + latOpen.hullOpen + 300) : null;
  // long tasks from pointerdown on „Details“ to 1 s after „ganz offen“ (relative to pointerdown, as the board's run)
  const ltEnd = mOpen.upAtMs !== undefined && latOpen.hullOpen !== null ? mOpen.upAtMs + latOpen.hullOpen + AFTER_OPEN_MS : Infinity;
  const longTasks = mOpen.longTasks.filter((e) => e.atMs <= ltEnd);
  await page.waitForSelector('[data-tabscene="active"] [data-panel="details"]', { timeout: 5000 });
  await page.waitForTimeout(400);
  // switch with the panel open – r13-g6: at the target's place NOW (as the board's run does): with the panel on the right and the
  // tray bar gliding shut beside it (K06, band axis) the grid moved 248 px to the left, the place read before opening lay on free
  // time (the click cleared the selection and the panel closed – the old run measured no switch there)
  const list2 = await L.targetsOf(page, view);
  const b2 = list2.find((c) => c.id === b.id) || list2.find((c) => c.id !== a.id) || b;
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'switch');
  await trackStart(page, b2.id, b2.title);
  const mSwitch = await L.measure(S, () => L.clickAt(page, b2), { cpu, landMs: 900 });
  const fSwitch = await trackStop(page);
  const rSwitch = await page.evaluate(() => window.__axisRenders.read());
  const wSwitch = await windowStop(page);
  const upSwitch = await lastUp(page);
  const latSwitch = upSwitch !== null ? latencies(fSwitch, upSwitch, width) : { error: 'kein pointerup' };
  const hullMin = fSwitch.length ? Math.min(...fSwitch.map((f) => f.hull)) : null;
  await page.waitForTimeout(300);
  const editing = await L.endTitleEditing(page);
  await page.evaluate(() => window.__axisRenders.start());
  await windowStart(page, 'close');
  const mClose = await L.measure(S, () => page.keyboard.press('Escape'), { cpu, landMs: 800 });
  const rClose = await page.evaluate(() => window.__axisRenders.read());
  const wClose = await windowStop(page);
  await page.waitForFunction(() => !document.querySelector('[data-tabscene="active"] [data-panel="details"]') && !document.querySelector('[data-tabscene="active"] [data-detailcard]'), null, { timeout: 5000 });
  await page.waitForTimeout(400);
  return {
    view,
    cpu,
    run,
    items,
    targetsInView,
    target: a.id,
    card: { lat: latCard, missedPct: mCard.missedPct, maxFrameMs: mCard.max, longTasks: cardLongTasks, loafSummary: L.loafSummary(mCard.loaf), renders: rCard, rendersFenster: wCard },
    open: { trigger: '„Details“ der Karte', lat: latOpen, width, glide, missedPct: mOpen.missedPct, maxFrameMs: mOpen.max, longTasks, loafSupported: mOpen.loafSupported, loaf: mOpen.loaf, loafSummary: L.loafSummary(mOpen.loaf), renders: rOpen, rendersFenster: wOpen },
    switch: { to: b2.id, lat: latSwitch, hullMin, hullClosed: hullMin !== null && hullMin < width - 0.5, missedPct: mSwitch.missedPct, maxFrameMs: mSwitch.max, longTasks: mSwitch.longTasks, loafSummary: L.loafSummary(mSwitch.loaf), renders: rSwitch, rendersFenster: wSwitch },
    close: { editingEndedFirst: editing, missedPct: mClose.missedPct, maxFrameMs: mClose.max, longTasks: mClose.longTasks, loafSummary: L.loafSummary(mClose.loaf), renders: rClose, rendersFenster: wClose },
    errors: S.errors.slice(0, 3),
  };
}

async function detailsScenario(browser, result) {
  for (const view of VIEWS)
    for (const cpu of CPUS) {
      const S = await L.newSession(browser, L.FFS.desktop, { counter: true, counterNames: NAMES });
      const { page } = S;
      const { items, labelled } = await openView(S, view, { hud: WINDOW_RENDERS });
      if (CATEGORIES) result.kategorien = labelled;
      const canvas = view === 'canvas';
      const pick = (pg) => (canvas ? canvasTargets(pg) : view === 'dayplan' ? dayplanTargets(pg) : L.targetsOf(pg, view));
      const targetsInView = canvas
        ? await page.locator('[data-tabscene="active"] [data-canvascard]').count()
        : L.isCalendarView(view)
          ? await page.locator('[data-tabscene="active"] [data-calpage="current"] [data-itemid]').count()
          : await page.locator('[data-tabscene="active"] [data-itemid][data-inline="1"]').count();
      await page.mouse.move(canvas ? 1300 : 700, canvas ? 140 : 500);
      await page.waitForTimeout(400);
      for (let run = -1; run < RUNS; run++) {
        const list = await pick(page);
        if (list.length < 2) throw new Error(`${view}: zu wenige Ziele im Bild`);
        const a = list[0];
        const b = list.find((c) => c.id !== a.id && Math.abs(c.y - a.y) > 30) || list[1];
        if (canvas) {
          const entry = await canvasRun(S, view, cpu, run, items, targetsInView, a, b);
          if (run >= 0) result.runs.push(entry);
          const tag = run < 0 ? 'warm' : `#${run}`;
          L.log(`${view} ×${cpu} ${tag} Taste I: montiert ${entry.open.lat.mounted} · Titel ${entry.open.lat.titleReadable} · Leiste ab ${entry.open.lat.hullStart} ms (${entry.open.lat.hullStartFrames} Frames) · ganz offen ${entry.open.lat.hullOpen} ms (Breite ${entry.open.width}) · Gleiten ${entry.open.glide?.missedPct} % · Long Tasks ${JSON.stringify(entry.open.longTasks)}`);
          L.log(`   wechsel: Auswahl ${entry.switch.lat.selected} · Titel ${entry.switch.lat.titleReadable} ms · Hülle min ${entry.switch.hullMin} · Long Tasks ${JSON.stringify(entry.switch.longTasks)}`);
          await page.mouse.move(1300, 140);
          await page.waitForTimeout(300);
          continue;
        }
        if (L.isCalendarView(view)) {
          const entry = await calendarRun(S, view, cpu, run, items, targetsInView, a, b);
          if (run >= 0) result.runs.push(entry);
          const tag = run < 0 ? 'warm' : `#${run}`;
          L.log(`${view} ×${cpu} ${tag} Karte: Auswahl ${entry.card.lat.selected} · Karte ${entry.card.lat.card} ms · Long Tasks ${JSON.stringify(entry.card.longTasks)}`);
          L.log(`   „Details“: montiert ${entry.open.lat.mounted} · Titel ${entry.open.lat.titleReadable} · Leiste ab ${entry.open.lat.hullStart} ms (${entry.open.lat.hullStartFrames} Frames) · ganz offen ${entry.open.lat.hullOpen} ms (Breite ${entry.open.width}) · Gleiten ${entry.open.glide?.missedPct} % · Long Tasks ${JSON.stringify(entry.open.longTasks)}`);
          L.log(`   wechsel: Auswahl ${entry.switch.lat.selected} · Titel ${entry.switch.lat.titleReadable} ms · Hülle min ${entry.switch.hullMin} · Long Tasks ${JSON.stringify(entry.switch.longTasks)}`);
          await page.mouse.move(700, 500);
          await page.waitForTimeout(300);
          continue;
        }
        // open
        await page.evaluate(() => window.__axisRenders.start());
        await windowStart(page, 'open');
        await trackStart(page, a.id, a.title);
        const mOpen = await L.measure(S, () => L.clickAt(page, a), { cpu, landMs: 1600 });
        const fOpen = await trackStop(page);
        const rOpen = await page.evaluate(() => window.__axisRenders.read());
        const wOpen = await windowStop(page);
        const upOpen = await lastUp(page);
        const width = fOpen.length ? fOpen[fOpen.length - 1].hull : 0;
        const latOpen = upOpen !== null ? latencies(fOpen, upOpen, width) : { error: 'kein pointerup' };
        const glide = upOpen !== null && latOpen.hullStart !== null && latOpen.hullOpen !== null ? missedIn(fOpen, upOpen + latOpen.hullStart - BUDGET, upOpen + latOpen.hullOpen + 300) : null;
        // long tasks and long animation frames from pointerdown to 1 s after „ganz offen“ (relative to pointerdown)
        const ltEnd = mOpen.upAtMs !== undefined && latOpen.hullOpen !== null ? mOpen.upAtMs + latOpen.hullOpen + AFTER_OPEN_MS : Infinity;
        const longTasks = mOpen.longTasks.filter((e) => e.atMs <= ltEnd);
        const loaf = mOpen.loaf.filter((e) => e.atMs <= ltEnd);
        await page.waitForSelector('[data-tabscene="active"] [data-panel="details"]', { timeout: 5000 });
        await page.waitForTimeout(400);
        // switch to another target while the panel is open
        const list2 = await pick(page);
        const b2 = list2.find((c) => c.id === b.id) || list2.find((c) => c.id !== a.id) || b;
        await page.evaluate(() => window.__axisRenders.start());
        await windowStart(page, 'switch');
        await trackStart(page, b2.id, b2.title);
        const mSwitch = await L.measure(S, () => L.clickAt(page, b2), { cpu, landMs: 900 });
        const fSwitch = await trackStop(page);
        const rSwitch = await page.evaluate(() => window.__axisRenders.read());
        const wSwitch = await windowStop(page);
        const upSwitch = await lastUp(page);
        const latSwitch = upSwitch !== null ? latencies(fSwitch, upSwitch, width) : { error: 'kein pointerup' };
        const hullMin = fSwitch.length ? Math.min(...fSwitch.map((f) => f.hull)) : null;
        await page.waitForTimeout(300);
        // close: since Los B P10 a click also puts the cursor into the title of the card – the first Esc ends the editing
        // and keeps the selection, the second closes. The editing ends outside the measurement; measured is the closing Esc.
        const editing = await L.endTitleEditing(page);
        await page.evaluate(() => window.__axisRenders.start());
        await windowStart(page, 'close');
        const mClose = await L.measure(S, () => page.keyboard.press('Escape'), { cpu, landMs: 800 });
        const rClose = await page.evaluate(() => window.__axisRenders.read());
        const wClose = await windowStop(page);
        await page.waitForFunction(() => !document.querySelector('[data-tabscene="active"] [data-panel="details"]'), null, { timeout: 5000 });
        await page.waitForTimeout(400);
        const entry = {
          view,
          cpu,
          run,
          items,
          targetsInView,
          target: a.id,
          open: { lat: latOpen, width, glide, missedPct: mOpen.missedPct, maxFrameMs: mOpen.max, longTasks, loafSupported: mOpen.loafSupported, loaf, loafSummary: L.loafSummary(loaf), upAtMs: mOpen.upAtMs, renders: rOpen, rendersFenster: wOpen },
          switch: { to: b2.id, lat: latSwitch, hullMin, hullClosed: hullMin !== null && hullMin < width - 0.5, missedPct: mSwitch.missedPct, maxFrameMs: mSwitch.max, longTasks: mSwitch.longTasks, loafSummary: L.loafSummary(mSwitch.loaf), renders: rSwitch, rendersFenster: wSwitch },
          close: { editingEndedFirst: editing, missedPct: mClose.missedPct, maxFrameMs: mClose.max, longTasks: mClose.longTasks, loafSummary: L.loafSummary(mClose.loaf), renders: rClose, rendersFenster: wClose },
          errors: S.errors.slice(0, 3),
        };
        if (run >= 0) result.runs.push(entry);
        const tag = run < 0 ? 'warm' : `#${run}`;
        L.log(
          `${view} ×${cpu} ${tag} öffnen: Auswahl ${latOpen.selected} · montiert ${latOpen.mounted} · Titel ${latOpen.titleReadable} · Leiste ab ${latOpen.hullStart} ms (${latOpen.hullStartFrames} Frames) · ganz offen ${latOpen.hullOpen} ms (Breite ${width}) · Gleiten ${glide?.missedPct} % · Long Tasks ${JSON.stringify(longTasks)} · LoAF ${loaf.length}`,
        );
        L.log(`   wechsel: Auswahl ${latSwitch.selected} · Titel ${latSwitch.titleReadable} ms · Hülle min ${hullMin} · Long Tasks ${JSON.stringify(mSwitch.longTasks)}`);
        if (WINDOW_RENDERS) L.log(`   Renders (Fenster): öffnen ${JSON.stringify(wOpen)} · wechsel ${JSON.stringify(wSwitch)} · schließen ${JSON.stringify(wClose)}`);
        await page.mouse.move(700, 500);
        await page.waitForTimeout(300);
      }
      await S.context.close();
    }
  result.zusammenfassung = summarizeDetails(result.runs);
}

function summarizeDetails(runs) {
  const out = {};
  for (const key of [...new Set(runs.map((r) => `${r.view} ×${r.cpu}`))]) {
    const rs = runs.filter((r) => `${r.view} ×${r.cpu}` === key);
    const frameStat = L.stat(rs.map((r) => r.open.lat.hullStartFrames));
    // R13-KB2-V1: the verdict only over complete runs – as many as ordered, none with an error or without „Leiste ab“; else null
    const broken = rs.filter((r) => r.open.lat.error || r.open.lat.hullStartFrames === null || r.open.lat.hullStartFrames === undefined || (r.errors ?? []).length > 0).length;
    const incomplete = rs.length !== RUNS || broken > 0 ? `unvollständig: ${rs.length} von ${RUNS} Läufen, ${broken} mit Fehler oder ohne „Leiste ab“` : null;
    out[key] = {
      laeufe: rs.length,
      elemente: rs[0].items,
      zieleImBild: rs[0].targetsInView,
      // r13-u2: the calendar's card on the click, the panel on „Details“ in the card (its times from that pointerup)
      ...(rs[0].card
        ? {
            karteMsNachPointerup: { auswahl: L.stat(rs.map((r) => r.card.lat.selected)), karte: L.stat(rs.map((r) => r.card.lat.card)) },
            karteLongTasksJeLauf: rs.map((r) => r.card.longTasks.length),
            karteLongTaskMaxMs: Math.max(0, ...rs.flatMap((r) => r.card.longTasks.map((e) => e.durMs))),
            leisteAusloeser: '„Details“ im Kopf der Karte (Zeiten ab pointerup)',
          }
        : {}),
      oeffnenMsNachPointerup: {
        auswahl: L.stat(rs.map((r) => r.open.lat.selected)),
        montiert: L.stat(rs.map((r) => r.open.lat.mounted)),
        titelLesbar: L.stat(rs.map((r) => r.open.lat.titleReadable)),
        leisteAb: L.stat(rs.map((r) => r.open.lat.hullStart)),
        ganzOffen: L.stat(rs.map((r) => r.open.lat.hullOpen)),
      },
      // KB2-E3: „Leiste ab“ in frames (rAF callbacks after pointerup up to and including the first with hull > 0), target ≤ 3
      oeffnenFramesNachPointerup: { leisteAb: frameStat },
      leisteAbHoechstens3Frames: incomplete || !frameStat ? null : frameStat.median <= LEISTE_AB_FRAMES,
      ...(incomplete ? { leisteAbUrteilFehlt: incomplete } : {}),
      oeffnenBreite: L.stat(rs.map((r) => r.open.width)),
      oeffnenGleitenVerpasstProzent: L.stat(rs.map((r) => r.open.glide?.missedPct ?? null)),
      oeffnenLongTasksJeLauf: rs.map((r) => r.open.longTasks.length),
      oeffnenLongTaskMaxMs: Math.max(0, ...rs.flatMap((r) => r.open.longTasks.map((e) => e.durMs))),
      oeffnenLoafJeLauf: rs.map((r) => (r.open.loaf ?? []).length),
      wechselMsNachPointerup: { auswahl: L.stat(rs.map((r) => r.switch.lat.selected)), titelLesbar: L.stat(rs.map((r) => r.switch.lat.titleReadable)) },
      wechselLeisteSchliesstDabei: rs.some((r) => r.switch.hullClosed),
      wechselLongTasksJeLauf: rs.map((r) => r.switch.longTasks.length),
      schliessenVerpasstProzent: L.stat(rs.map((r) => r.close.missedPct)),
      ...(WINDOW_RENDERS ? { rendersFenster: renderWindowSummary(rs) } : {}),
      fehler: rs.flatMap((r) => r.errors).slice(0, 5),
    };
  }
  return out;
}

/** Opens the render window of renderProbe when RENDERS=fenster; a missing window is an error, never a silent 0. */
async function windowStart(page, label) {
  if (!WINDOW_RENDERS) return;
  if (!(await L.renderWindowStart(page, label))) throw new Error('RENDERS=fenster: window.__appRenderWindow fehlt – ist das Perf-HUD an?');
}

/** Renders per probe name since windowStart; null without RENDERS=fenster. */
async function windowStop(page) {
  return WINDOW_RENDERS ? L.renderWindowStop(page) : null;
}

/**
 * Median renders per probe name for opening, switching and closing (RENDERS=fenster), and the plausibility rule: opening
 * must count the details (Inspector > 0) in every run – the counter case of every 0 in the same window.
 */
function renderWindowSummary(rs) {
  const per = (part) => {
    const names = [...new Set(rs.flatMap((r) => Object.keys(r[part].rendersFenster || {})))].sort();
    return Object.fromEntries(names.map((n) => [n, L.stat(rs.map((r) => (r[part].rendersFenster || {})[n] ?? 0))?.median ?? 0]));
  };
  return { oeffnen: per('open'), wechsel: per('switch'), schliessen: per('close'), plausibel: rs.every((r) => (r.open.rendersFenster?.Inspector ?? 0) > 0) };
}

/** Light/dark click inside the render window, with a quiet window of the same length as counter case. */
async function themeScenario(browser, result) {
  const SETTLE_MS = 900;
  for (const view of VIEWS) {
    const S = await L.newSession(browser, L.FFS.desktop);
    const { page } = S;
    const { items } = await openView(S, view, { hud: true });
    for (let run = 0; run < RUNS; run++) {
      if (!(await L.renderWindowStart(page, 'quiet'))) throw new Error('window.__appRenderWindow fehlt – ist das Perf-HUD an?');
      await page.waitForTimeout(SETTLE_MS);
      const quiet = await L.renderWindowStop(page);
      const button = page.getByRole('button', { name: /^(Dunkle|Helle) Darstellung$/ });
      const before = await button.getAttribute('aria-label');
      if (!(await L.renderWindowStart(page, 'light-dark'))) throw new Error('window.__appRenderWindow ging zwischen den Fenstern verloren – Perf-HUD aus?');
      await button.click();
      await page.waitForFunction((b) => [...document.querySelectorAll('[role="button"]')].some((x) => /^(Dunkle|Helle) Darstellung$/.test(x.getAttribute('aria-label') || '') && x.getAttribute('aria-label') !== b), before, { timeout: 5000 });
      await page.waitForTimeout(SETTLE_MS);
      const lightDark = await L.renderWindowStop(page);
      result.runs.push({ view, run, items, quiet, lightDark, errors: S.errors.slice(0, 3) });
      L.log(`${view} #${run}: ruhig ${JSON.stringify(quiet)} · Hell/Dunkel ${JSON.stringify(lightDark)}`);
    }
    await S.context.close();
  }
  const own = { board: 'Board', calendar: 'Calendar', 'calendar-hours': 'Calendar', dayplan: 'DayPage' };
  result.zusammenfassung = Object.fromEntries(
    VIEWS.map((view) => {
      const rs = result.runs.filter((r) => r.view === view);
      const name = own[view];
      const counts = rs.map((r) => r.lightDark[name] ?? 0);
      const quiet = rs.map((r) => r.quiet[name] ?? 0);
      // plausibility rule: a 0 only counts next to a counter case > 0 in the same run
      return [view, { bauteil: name, hellDunkel: L.stat(counts), ruhig: L.stat(quiet), plausibel: counts.every((n) => n > 0) }];
    }),
  );
}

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
    viewport: L.FFS.desktop.viewport,
    methode:
      SCENARIO === 'theme'
        ? 'Render-Fenster von renderProbe (window.__appRenderWindow, Perf-HUD an): je Ansicht und Lauf ein ruhiges Fenster von 900 ms (Gegenfall) und eines um einen Klick auf Hell/Dunkel bis 900 ms danach; Renders je useRenderProbe-Name. Chrome headless, 1440 × 900, Uhr KW 41.'
        : `Latenz-Fall der Gemeinsamen Regeln von Los C (Los B P8+9 Anf. 7): Klick auf ein Kasterl (Board) bzw. einen Block (Kalender) rechts der künftigen Leiste; je Frame (rAF) ab pointerup Auswahl am Ziel, Breite der Details-Hülle, Details montiert, Titel in den Details; „ganz offen“ = erster Frame mit der Endbreite, die drei Frames unverändert bleibt; „Leiste ab“ auch in Frames (r13-kb2, KB2-E3): die rAF-Rückrufe nach pointerup bis einschließlich dem ersten mit Hüllenbreite > 0, Ziel Median ≤ 3; Long Tasks und Long Animation Frames von pointerdown bis 1 s nach „ganz offen“; Wechsel bei offener Leiste; Esc. Renders über den React-DevTools-Hook (Namen nur am Dev-Server)${WINDOW_RENDERS ? ' und das Render-Fenster von renderProbe (Perf-HUD an: Latenzen dieses Laufs nicht mit Läufen ohne HUD vergleichen)' : ''}. Chrome headless, 1440 × 900, Maus, Uhr KW 41; CPU-Drosselung per CDP nur im Messfenster; je Ansicht und Stufe eine Sitzung, 1 Aufwärmlauf + RUNS Läufe.`,
    runs: [],
  };
  let failed = null;
  try {
    if (SCENARIO === 'details') await detailsScenario(browser, result);
    else if (SCENARIO === 'theme') await themeScenario(browser, result);
    else throw new Error(`SCENARIO ${SCENARIO} unbekannt (details, theme)`);
  } catch (e) {
    failed = e;
    result.abbruch = String(e).slice(0, 500);
  } finally {
    await browser.close();
  }
  // an aborted run is no result: it goes to the workshop (.werkstatt/perf-tools/), tests/perf/ keeps only complete runs
  const file = L.writeResult(L.env('OUT', '') || (failed ? L.abortPath(PAKET, LABEL) : L.resultPath(PAKET, LABEL)), result);
  L.log(`Ergebnis: ${file}`);
  const span = (s) => s && `${s.median} (${s.min}–${s.max})`;
  for (const [k, v] of Object.entries(result.zusammenfassung ?? {}))
    L.log(
      k,
      JSON.stringify(
        v.oeffnenMsNachPointerup
          ? {
              o: Object.fromEntries(Object.entries(v.oeffnenMsNachPointerup).map(([n, s]) => [n, span(s)])),
              // KB2-E3: „Leiste ab“ in frames beside its ms in `o`
              leisteAbFrames: span(v.oeffnenFramesNachPointerup?.leisteAb),
              wechsel: v.wechselMsNachPointerup.titelLesbar?.median,
              lt: v.oeffnenLongTasksJeLauf,
            }
          : v,
      ),
    );
  if (failed) {
    console.error(failed);
    process.exit(1);
  }
})();
